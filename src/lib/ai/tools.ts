import "server-only";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { getCards, getProduct, search, type ProductCard } from "../catalog/service";
import { loadCoupons } from "../coupons/service";
import { LEVEL_LABEL } from "../coupons/level";
import { rankAlternatives } from "../intel/compare";
import { formatMoney } from "../money";
import type { Market } from "../sources/types";
import { RISK_LABEL } from "../trust/assess";

export type ToolContext = { market: Market; userId: string; includeUsed: boolean; seen: Map<string, ProductCard>; log: string[]; status: (s: string) => void };

function brief(c: ProductCard) {
  const m = (n: number | null) => (n == null ? null : formatMoney(n, c.currency));
  return {
    product_id: c.id, title: c.title, variant: c.variantLabel, brand: c.brand,
    current_price: m(c.price) ?? "no current price", sold_by: c.retailer, shipping: c.shipping == null ? "not published" : c.shipping === 0 ? "free" : m(c.shipping),
    condition: c.condition, stores_checked: c.stores, normal_price: c.usual ? { price: m(c.usual.price), basis: c.usual.kind === "regular" ? "several stores state it and at least one still charges it" : "middle of what stores ask today" } : "not known",
    seller: c.best ? { trust_score: c.best.seller.score, label: RISK_LABEL[c.best.seller.risk], ships_from_home_country: c.best.seller.origin === "domestic" ? true : c.best.seller.origin === "international" ? false : "unknown", confirmed_in_store_cart: !!c.best.cart } : null,
    saving_vs_normal: c.usual && c.price && c.usual.price > c.price ? m(c.usual.price - c.price) : null,
    rating: c.rating ? `${c.rating.value.toFixed(1)}/5 from ${c.rating.count} reviews` : "no ratings",
    ghost_score: c.score.status === "scored" ? { score: c.score.score, verdict: c.score.classification, confidence: c.score.confidence, often_drops_lower: c.score.wait, unknowns: c.score.missing } : { verdict: "unverified, not enough evidence", unknowns: c.score.missing },
    match_to_request: c.relation, specs_as_listed: c.specs.slice(0, 14), features_as_listed: c.features.slice(0, 5),
  };
}

export function assistantTools(ctx: ToolContext) {
  const give = (o: unknown) => { const s = JSON.stringify(o); ctx.log.push(s); return s; };
  const keep = (cards: ProductCard[]) => { const ok = cards.filter((c) => c.aiAllowed); ok.forEach((c) => ctx.seen.set(c.id, c)); return ok; };
  return [
    betaZodTool({
      name: "search_products",
      description: "Search live store prices. Returns products with current prices, ratings and deal verdicts. Use a concrete product phrase, not a full question.",
      inputSchema: z.object({
        query: z.string().min(2).max(120),
        max_price: z.number().positive().optional().describe("In the shopper's currency, whole dollars"),
        min_price: z.number().positive().optional(),
        sort: z.enum(["relevant", "total", "rated", "value"]).optional(),
      }),
      run: async (i) => {
        ctx.status(`Searching stores for "${i.query}"`);
        const r = await search({ q: i.query, market: ctx.market, sort: i.sort, includeUsed: ctx.includeUsed, filters: { max: i.max_price ? Math.round(i.max_price * 100) : undefined, min: i.min_price ? Math.round(i.min_price * 100) : undefined } });
        const cards = keep(r.cards).slice(0, 10);
        const down = r.asked.filter((a) => !a.ok).map((a) => a.message);
        return give({ results: cards.map(brief), source_problems: down, note: cards.length ? undefined : "Nothing matched. Try a broader phrase, or tell the shopper." });
      },
    }),
    betaZodTool({
      name: "get_product",
      description: "Full detail on one product already found: every store's price, price history summary, discount check and variants.",
      inputSchema: z.object({ product_id: z.string().uuid() }),
      run: async (i) => {
        ctx.status("Checking every store's price");
        const p = await getProduct(i.product_id, ctx.market, { includeUsed: ctx.includeUsed });
        if (!p || !p.aiAllowed) return give({ error: "Not available" });
        keep(await getCards([p.id], ctx.market));
        const m = (n: number | null) => (n == null ? null : formatMoney(n, p.currency));
        const names = new Map(p.variant.offers.map((o) => [o.retailer.id, o.retailer.name])), codes = (await loadCoupons([...names.keys()], ctx.market, { variantId: p.variant.id })).filter((c) => c.level !== 5);
        return give({
          store_offers: codes.length ? codes.slice(0, 12).map((c) => ({ store: names.get(c.retailerId), code: c.code, offer: c.title, status: LEVEL_LABEL[c.level], status_reason: c.note, worked_on_this_product: !!c.tested, limits: c.restrictions.map((r) => r.text), ends: c.endsAt })) : "None known. Do not suggest any code.",
          product_id: p.id, title: p.title, variant: p.variant.label, verdict: p.variant.verdict, score: p.variant.score,
          offers: p.variant.offers.filter((o) => o.freshness === "current").slice(0, 10).map((o) => ({ store: o.retailer.name, price: m(o.price), shipping: o.shipping == null ? "not published" : m(o.shipping), condition: o.condition, availability: o.availability, match: o.matchType, claimed_regular_price: m(o.listPrice), discount_check: o.claim?.reason ?? null, seller: RISK_LABEL[o.seller.risk], left_out_as_suspicious: !!o.suspicious })),
          history: p.variant.stats ? { days_observed: p.variant.stats.days, from: p.variant.stats.firstDay, low: m(p.variant.stats.low), high: m(p.variant.stats.high), average: m(p.variant.stats.average) } : "No price history. Do not describe past prices.",
          other_variants: p.variants.slice(0, 12).map((v) => ({ label: v.label, from: m(v.from) })), specs_as_listed: p.specs, features_as_listed: p.features, problem: p.refreshError,
        });
      },
    }),
    betaZodTool({
      name: "find_alternatives",
      description: "Cheaper products of the same kind as one already found, each with evidence for why it is comparable.",
      inputSchema: z.object({ product_id: z.string().uuid(), kind: z.string().min(3).max(80).describe("Generic description to search, e.g. 'wireless noise cancelling headphones'") }),
      run: async (i) => {
        ctx.status("Looking for cheaper alternatives");
        const [base] = await getCards([i.product_id], ctx.market);
        if (!base?.price) return give({ error: "That product has no current price to compare with." });
        const r = await search({ q: i.kind, market: ctx.market });
        const pool = keep(r.cards).filter((c) => c.price).map((c) => ({ ...c, price: c.price! }));
        const alts = rankAlternatives({ ...base, price: base.price }, pool, (n) => formatMoney(n, base.currency)).slice(0, 5);
        return give({ compared_with: brief(base), alternatives: alts.map((a) => ({ ...brief(a), why: a.reasons })) });
      },
    }),
    betaZodTool({
      name: "get_watchlist",
      description: "The shopper's own tracked products with their target prices.",
      inputSchema: z.object({}),
      run: async () => {
        ctx.status("Reading your watchlist");
        const rows = await db.select({ w: t.watchItems, pid: t.productVariants.productId }).from(t.watchItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.watchItems.variantId)).where(eq(t.watchItems.userId, ctx.userId)).orderBy(desc(t.watchItems.createdAt)).limit(20);
        const cards = keep(await getCards(rows.map((r) => r.pid), ctx.market, { variantIds: rows.map((r) => r.w.variantId) }));
        return give(cards.map((c) => { const w = rows.find((r) => r.pid === c.id)!.w; return { ...brief(c), target_price: w.targetPrice ? formatMoney(w.targetPrice, w.currency) : null, price_when_saved: w.savedPrice ? formatMoney(w.savedPrice, w.currency) : null }; }));
      },
    }),
  ].map((tool) => ({ ...tool, eager_input_streaming: true }));
}

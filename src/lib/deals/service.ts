import "server-only";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { mapLimit } from "../catalog/ingest";
import { getCards, refreshProducts, search, type Offer, type ProductCard } from "../catalog/service";
import { gatherOffers, loadCoupons, type CouponView } from "../coupons/service";
import { dealClass } from "../intel/score";
import { DEFAULT_REGION, regionOf, type Region } from "../pricing";
import { liveSources } from "../sources/registry";
import type { Market } from "../sources/types";
import { checkSellers, hasStoreEndpoint } from "../trust/service";
import { evidenceFor, judgeCard, rankDeal, type Miss } from "./gate";
import { quoteOffers } from "./quote";

export type Deal = { card: ProductCard; saving: number; percent: number; rank: number; foundAt: string | null; coupons: CouponView[] };
export type DealsResult = {
  deals: Deal[];
  /** Passed everything except the live cart check, because the store has none or didn't answer. */
  unconfirmed: Deal[];
  /** "Was" prices that don't hold up, and prices too low to be believed. Shown as warnings, never as deals. */
  warnings: { card: ProductCard; offer: Offer; text: string }[];
  /** Used and refurbished for clearly less than new. */
  used: { card: ProductCard; offer: Offer; percent: number }[];
  /** Only cheaper from another country, or from a store we can't place. Kept apart, because the listed price isn't the whole cost. */
  abroad: ProductCard[];
  /** Codes that worked in a store's cart for something we looked at. */
  coupons: { coupon: CouponView; card: ProductCard; shop: string }[];
  scanned: number; stores: number; misses: [Miss, number][]; problem: string | null;
};
const CHECKS = 16;

/** Listings of one product under different names would show the same deal twice. */
function distinct(cards: ProductCard[]): ProductCard[] {
  const seen = new Set<string>();
  return cards.filter((c) => { const k = `${c.best?.retailer.id}:${c.best?.price}:${(c.brand ?? "").toLowerCase()}`, u = c.best?.url.split("?")[0] ?? c.id; if (seen.has(k) || seen.has(u)) return false; seen.add(k); seen.add(u); return true; });
}

export async function findDeals(market: Market, queries: string[], opts: { limit?: number; region?: Region; quick?: boolean } = {}): Promise<DealsResult> {
  const region = opts.region ?? regionOf(market, DEFAULT_REGION[market]);
  const results = await mapLimit(queries, 4, (q) => search({ q, market }));
  const all = [...new Map(results.flatMap((r) => r.cards).map((c) => [c.id, c])).values()];
  const misses = new Map<Miss, number>(), miss = (w: Miss) => misses.set(w, (misses.get(w) ?? 0) + 1);
  const likely: ProductCard[] = [], abroad: ProductCard[] = [];
  for (const c of all) { const v = judgeCard(c, "listing"); if (v.ok) likely.push(c); else { miss(v.why); if (v.why === "abroad" || v.why === "origin") abroad.push({ ...c, relation: "exact" }); } }
  const picked = distinct(likely.sort((a, b) => rankDeal(b) - rankDeal(a))).slice(0, CHECKS);

  // The listing is a claim. The store's cart, its stock and who the seller is decide whether it stands.
  const offers = picked.map((c) => c.best!);
  await Promise.race([Promise.all([quoteOffers(offers, market, region), checkSellers(offers.map((o) => o.retailer.id))]), new Promise((r) => setTimeout(r, 15_000))]);
  const cards = picked.length ? await getCards(picked.map((c) => c.id), market, { variantIds: picked.map((c) => c.variantId), region: region.code }) : [];
  const deals: Deal[] = [], unconfirmed: Deal[] = [], coupons = await loadCoupons(cards.map((c) => c.best?.retailer.id).filter((x): x is string => !!x), market);
  const good = (c: CouponView) => !!c.code && (c.level === 2 || c.level === 3);
  for (const c of cards) {
    const v = judgeCard(c, "confirmed"), first = v.ok ? v : v.why === "unchecked" ? judgeCard(c, "listing") : null;
    if (!first?.ok) { miss(v.ok ? "price" : v.why); continue; }
    const card = { ...c, relation: "exact" as const }; // browsing, so there is no "exact item" to differ from
    (v.ok ? deals : unconfirmed).push({ card, saving: first.saving, percent: first.percent, rank: rankDeal(c), foundAt: null, coupons: coupons.filter((x) => x.retailerId === c.best!.retailer.id && good(x)) });
  }
  deals.sort((a, b) => b.rank - a.rank); unconfirmed.sort((a, b) => b.rank - a.rank);
  if (!opts.quick) await remember(market, [...deals.map((d) => ({ d, ok: true })), ...unconfirmed.map((d) => ({ d, ok: false }))]);
  const failed = results.flatMap((r) => r.asked).filter((a) => !a.ok);
  return {
    deals: deals.slice(0, opts.limit ?? 24), unconfirmed: unconfirmed.slice(0, 6), warnings: warningsIn(all), used: usedIn(all), abroad: distinct(abroad).slice(0, 8), coupons: await provenCodes(all, market),
    scanned: all.length, stores: new Set(all.flatMap((c) => c.offers.map((o) => o.retailer.id))).size, misses: [...misses].sort((a, b) => b[1] - a[1]),
    problem: all.length === 0 ? failed[0]?.message ?? (liveSources().length ? null : "No price source is connected yet.") : null,
  };
}

function warningsIn(cards: ProductCard[]): DealsResult["warnings"] {
  const out: (DealsResult["warnings"][number] & { size: number })[] = [];
  for (const card of cards) {
    const seen = card.offers.filter((o) => o.price != null && o.freshness === "current" && o.matchType === "exact" && (o.condition === "new" || o.condition === "unknown"));
    const claim = seen.filter((o) => o.claim?.verdict === "inflated" && o.claim.claimedPercent >= 15).sort((a, b) => b.claim!.claimedPercent - a.claim!.claimedPercent)[0];
    if (claim) out.push({ card, offer: claim, size: claim.claim!.claimedPercent, text: `Claims ${claim.claim!.claimedPercent}% off. ${claim.claim!.reason}` });
    else { const low = seen.find((o) => o.suspicious === "price"); if (low && card.marketMedian) out.push({ card, offer: low, size: Math.round((1 - low.price! / card.marketMedian) * 100), text: "Far below what most stores ask. It may be a mistake, a different item or a store to be careful with. We haven't confirmed which." }); }
  }
  return out.sort((a, b) => b.size - a.size).slice(0, 4);
}
function usedIn(cards: ProductCard[]): DealsResult["used"] {
  const out: DealsResult["used"] = [];
  for (const card of cards) {
    if (!card.best?.price || card.split || (card.best.condition !== "new" && card.best.condition !== "unknown")) continue;
    const o = card.offers.filter((x) => (x.condition === "refurbished" || x.condition === "used") && x.matchType === "exact" && x.freshness === "current" && x.price != null && x.availability !== "out_of_stock" && !x.suspicious && x.seller.origin === "domestic" && x.seller.risk !== "elevated" && x.seller.risk !== "counterfeit").sort((a, b) => a.total! - b.total!)[0];
    const percent = o ? Math.round((1 - o.total! / card.best.total!) * 100) : 0;
    if (o && percent >= 15) out.push({ card, offer: o, percent });
  }
  return out.sort((a, b) => b.percent - a.percent).slice(0, 8);
}
async function provenCodes(cards: ProductCard[], market: Market): Promise<DealsResult["coupons"]> {
  const sound = cards.filter((c) => c.best && c.best.seller.origin === "domestic" && !c.best.suspicious);
  const list = (await loadCoupons(sound.map((c) => c.best!.retailer.id), market)).filter((c) => c.code && c.level === 2);
  if (!list.length) return [];
  const tried = await db.select({ c: t.couponAttempts.couponId, v: t.couponAttempts.variantId }).from(t.couponAttempts).where(and(inArray(t.couponAttempts.couponId, list.map((c) => c.id)), eq(t.couponAttempts.result, "applied")));
  return list.flatMap((coupon) => { const card = sound.find((c) => tried.some((x) => x.c === coupon.id && x.v === c.variantId) && c.best!.retailer.id === coupon.retailerId); return card ? [{ coupon, card, shop: card.best!.retailer.name }] : []; }).slice(0, 8);
}

/** Keeps the judgement and each check. A deal that fails twice in a row is taken down. */
async function remember(market: Market, list: { d: Deal; ok: boolean }[]) {
  if (!list.length) return;
  const now = new Date();
  for (const { d, ok } of list) {
    const c = d.card, b = c.best!, v = { category: c.category, classification: dealClass(c.score), score: c.score.status === "scored" ? c.score.score : 0, trustScore: b.seller.score, evidence: evidenceFor(c), status: ok ? "live" as const : "unconfirmed" as const, ...(ok ? { failures: 0, verifiedAt: now } : {}) };
    const [row] = await db.insert(t.deals).values({ variantId: c.variantId, retailerId: b.retailer.id, market, ...v }).onConflictDoUpdate({ target: [t.deals.variantId, t.deals.retailerId, t.deals.market], set: v }).returning({ id: t.deals.id, at: t.deals.foundAt });
    d.foundAt = row.at.toISOString();
    // One record per check, not one per visitor.
    const at = b.cart?.at ?? b.verifiedAt, method = b.cart ? "store_cart" as const : "catalogue" as const;
    await db.insert(t.dealChecks).select(db.select({ id: sql`gen_random_uuid()`.as("id"), dealId: sql`${row.id}::uuid`.as("deal_id"), source: sql`${b.source}`.as("source"), method: sql`${method}`.as("method"), ok: sql`${ok}::boolean`.as("ok"), detail: sql`${ok ? "Price, stock and seller confirmed" : "The store's cart couldn't be checked"}`.as("detail"), createdAt: sql`${at}::timestamptz`.as("created_at") }).from(sql`(select 1) one`)
      .where(sql`not exists (select 1 from deal_checks k where k.deal_id = ${row.id} and k.created_at = ${at}::timestamptz)`));
  }
}

/** Looks again at deals we've shown, so one that has ended stops counting. */
export async function recheckDeals(limit = 40): Promise<{ checked: number; stillGood: number; ended: number }> {
  const due = await db.select().from(t.deals).where(and(inArray(t.deals.status, ["live", "unconfirmed"]), or(sql`${t.deals.verifiedAt} is null`, lt(t.deals.verifiedAt, sql`now() - interval '30 minutes'`)))).orderBy(sql`${t.deals.verifiedAt} asc nulls first`).limit(limit);
  let stillGood = 0, ended = 0;
  for (const [market, group] of Map.groupBy(due, (d) => d.market as Market)) {
    const vs = await db.select().from(t.productVariants).where(inArray(t.productVariants.id, group.map((g) => g.variantId)));
    const products = [...new Set(vs.map((v) => v.productId))], region = regionOf(market, null);
    if (await refreshProducts(products, market, vs.map((v) => v.id))) continue; // our own source is down, which says nothing about the deal
    const first = await getCards(products, market, { variantIds: vs.map((v) => v.id) }), offers = first.map((c) => c.best).filter((o): o is Offer => !!o);
    await Promise.all([quoteOffers(offers, market, region), checkSellers(offers.map((o) => o.retailer.id))]);
    const cards = await getCards(products, market, { variantIds: vs.map((v) => v.id) });
    for (const d of group) {
      const c = cards.find((x) => x.variantId === d.variantId), v = c && c.best?.retailer.id === d.retailerId ? judgeCard(c, "confirmed") : null, ok = !!v?.ok;
      const failures = ok ? 0 : d.failures + 1, detail = ok ? "Still good" : !c?.best ? "No longer sold at a current price" : c.best.retailer.id !== d.retailerId ? "Another store is cheaper now" : `No longer passes: ${v && !v.ok ? v.why : "gone"}`;
      await db.update(t.deals).set({ failures, ...(ok ? { status: "live", verifiedAt: new Date() } : failures >= 2 ? { status: "ended" } : {}) }).where(eq(t.deals.id, d.id));
      await db.insert(t.dealChecks).values({ dealId: d.id, source: c?.best?.source ?? "none", method: c?.best?.cart ? "store_cart" : "catalogue", ok, detail });
      if (ok) stillGood++; else if (failures >= 2) ended++;
    }
  }
  return { checked: due.length, stillGood, ended };
}

/** Asks the stores behind these products what offers they have, and tries any codes. Slow, so it runs after the page is sent. */
export async function hunt(cards: ProductCard[], market: Market, region: Region, max = 8): Promise<number> {
  const seen = new Set<string>(), list = cards.filter((c) => c.best && hasStoreEndpoint(c.best.source) && c.best.seller.origin === "domestic" && !c.best.suspicious && !seen.has(c.best.retailer.id) && seen.add(c.best.retailer.id)).slice(0, max);
  return gatherOffers(list.map((c) => ({ offer: c.best!, variantId: c.variantId })), market, region);
}

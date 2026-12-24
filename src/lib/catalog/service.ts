import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { formatMoney } from "../money";
import { ghostScore, explain, type GhostScore, type ScoreInput } from "../intel/score";
import { dailyLows, historyStats, type DayPoint, type HistoryStats } from "../intel/stats";
import { explainSplit, findRegular, setAside, verifyClaim, type ClaimCheck, type PriceGroups, type RegularPrice } from "../intel/verify";
import { guardedMaker, makerFloor } from "../trust/makers";
import { floorPrice } from "./floor";
import { median } from "../intel/math";
import { valueIndex } from "../intel/compare";
import { liveSources, policy, sourceById } from "../sources/registry";
import { freshness, type Freshness } from "../sources/policy";
import { DEFAULT_REGION } from "../pricing";
import { TRUST_RULES } from "../trust/assess";
import { viewSeller, type SellerView } from "../trust/service";
import { MARKETS, SourceError, type Condition, type Market, type SourceProduct } from "../sources/types";
import type { Topic } from "./departments";
import { completed, ingest, mapLimit, markComplete, type Shelf } from "./ingest";
import { fold, measured, modelTokens, namedBrand, normalizeGtin, relateToQuery, tokens, type Relation } from "./match";
import { parsePastedUrl, parseQuery, type ParsedQuery, type SortKey } from "./query";
import { unitPrice } from "./facts";
import { findTopic, phrase } from "./taxonomy";

/* ───────────── Shapes the UI uses ───────────── */
export type Offer = {
  id: string; source: string; retailer: { id: string; name: string; domain: string };
  title: string; url: string; imageUrl: string | null; condition: Condition; availability: string;
  price: number | null; listPrice: number | null; shipping: number | null; total: number | null; currency: string;
  deliveryNote: string | null; sellerRating: number | null; matchType: "exact" | "similar"; confidence: number;
  verifiedAt: string; freshness: Freshness; claim: ClaimCheck | null;
  /** Set aside, so it never wins or sets the market: "price" is far below most stores, "store" has done that before. */
  suspicious: "price" | "store" | null;
  seller: SellerView;
  /** The store's own cart confirmed this price in the last few minutes. `automatic` came off without a code. */
  cart: { at: string; automatic: number; automaticTitles: string[]; shippingTitle: string | null } | null;
};
/** What it normally costs. "regular" is proven by several stores, "typical" is the middle of what stores ask today. */
export type Usual = { price: number; kind: "regular" | "typical" };
export type ProductCard = {
  id: string; variantId: string; variantLabel: string; title: string; brand: string | null; category: string | null; categoryId: string | null; imageUrl: string | null;
  rating: { value: number; count: number } | null; price: number | null; shipping: number | null; listPrice: number | null; currency: string;
  stores: number; retailer: string | null; condition: Condition | null; verifiedAt: string | null; inStock: boolean;
  score: GhostScore; verdict: string; claim: ClaimCheck | null; marketMedian: number | null; split: boolean; value: number | null; /** No store we compared here is cheaper. One can be, if we know too little about it to suggest it. */ isLowest: boolean; /** Under half of what the other results for the same named product cost. */ farBelow?: boolean;
  relation: Relation; usedFrom: number | null; specs: { name: string; value: string }[]; features: string[]; aiAllowed: boolean;
  best: Offer | null; usual: Usual | null; regular: RegularPrice | null; lowestSeen: number | null; offers: Offer[];
  /** Price for 100 g, 100 ml or one, where the store states the amount. */
  unit: { price: number; per: string } | null;
};
export type VariantView = {
  id: string; label: string; options: { name: string; label: string }[]; offers: Offer[]; best: Offer | null; cheapest: Offer | null;
  score: GhostScore; verdict: string; history: DayPoint[]; stats: HistoryStats | null; marketMedian: number | null; split: PriceGroups | null;
  usual: Usual | null; regular: RegularPrice | null;
  /** A lower price we didn't pick, and why. */
  passedOver: { offer: Offer; why: "abroad" | "origin" | "seller" } | null;
};
export type ProductView = {
  id: string; title: string; brand: string | null; model: string | null; category: string | null; categoryId: string | null; description: string | null; imageUrl: string | null;
  specs: { name: string; value: string }[]; features: string[]; rating: { value: number; count: number } | null;
  variants: { id: string; label: string; options: { name: string; label: string }[]; from: number | null; stores: number }[]; variant: VariantView; currency: string;
  historyAllowed: boolean; refreshError: string | null; aiAllowed: boolean;
};

type Quote = typeof t.cartQuotes.$inferSelect;
type ListingRow = typeof t.listings.$inferSelect & { retailer: { id: string; name: string; domain: string }; productId: string; distrusted: boolean; seller: SellerView; quote: Quote | null };
type VariantRow = typeof t.productVariants.$inferSelect;

/* ───────────── Loading ───────────── */
async function loadListings(where: { productIds: string[]; /** Filled with products whose every price turned out not to be real. */ unreal?: Set<string> }, market: Market, region?: string): Promise<ListingRow[]> {
  if (!where.productIds.length) return [];
  const rows = await db.select({ l: t.listings, r: t.retailers, q: t.cartQuotes, productId: t.productVariants.productId, named: t.products.title, filed: t.products.categoryId,
    flags: sql<number>`(select count(*)::int from ${t.retailerFlags} f where f.retailer_id = ${t.retailers.id} and f.product_id <> ${t.productVariants.productId} and f.seen_at > now() - interval '90 days')`,
    reports: sql<number>`(select count(distinct d.reporter)::int from ${t.dealReports} d where d.retailer_id = ${t.retailers.id} and d.kind = 'suspicious_seller' and d.created_at > now() - interval '90 days')`,
    // Decided by a person after a report, so it survives the next refresh.
    wrong: sql<boolean>`exists (select 1 from ${t.dealReports} d where d.listing_id = ${t.listings.id} and d.kind = 'wrong_version' and d.status = 'confirmed')`,
    barred: sql<boolean>`exists (select 1 from ${t.dealReports} d where d.retailer_id = ${t.retailers.id} and d.kind = 'suspicious_seller' and d.status = 'confirmed')` })
    .from(t.listings).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId)).innerJoin(t.products, eq(t.products.id, t.productVariants.productId)).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId))
    .leftJoin(t.cartQuotes, and(eq(t.cartQuotes.listingId, t.listings.id), eq(t.cartQuotes.region, region ?? DEFAULT_REGION[market])))
    .where(and(inArray(t.productVariants.productId, where.productIds), eq(t.listings.market, market)));
  // eBay is one address for many sellers, so what one of them did says nothing about the rest.
  // Checked again here because a product's kind is often learned after its first prices were stored.
  const real = rows.filter((x) => x.l.price == null || x.l.price >= Math.max(floorPrice(x.filed), makerFloor(x.named, x.filed)));
  if (where.unreal) { const kept = new Set(real.map((x) => x.productId)); for (const x of rows) if (!kept.has(x.productId)) where.unreal.add(x.productId); }
  return real.map((x) => (x.l.source === "ebay" ? { ...x, flags: 0, reports: 0 } : x)).map((x) => ({
    ...x.l, ...(x.wrong ? { matchType: "similar" as const } : {}), retailer: { id: x.r.id, name: x.r.name, domain: x.r.domain }, productId: x.productId, distrusted: x.flags >= 2 || x.barred, quote: x.q,
    seller: viewSeller(x.r, { source: x.l.source, market, shipsFrom: x.l.shipsFrom, sellerRating: x.l.sellerRating, lowballed: x.flags, reports: x.reports }),
  }));
}

async function loadHistory(variantIds: string[], market: Market, days = 365): Promise<Map<string, DayPoint[]>> {
  const out = new Map<string, DayPoint[]>();
  if (!variantIds.length) return out;
  const since = new Date(Date.now() - days * 864e5);
  const rows = await db.select({
    v: t.priceObservations.variantId, day: sql<string>`to_char(${t.priceObservations.observedAt} at time zone 'UTC', 'YYYY-MM-DD')`,
    price: sql<number>`min(${t.priceObservations.price})::int`, top: sql<number>`max(${t.priceObservations.price})::int`, retailers: sql<number>`count(distinct ${t.priceObservations.retailerId})::int`,
  }).from(t.priceObservations)
    .where(and(inArray(t.priceObservations.variantId, variantIds), eq(t.priceObservations.market, market), eq(t.priceObservations.inStock, true), inArray(t.priceObservations.condition, ["new", "unknown"]), gte(t.priceObservations.observedAt, since)))
    .groupBy(sql`1`, sql`2`).orderBy(sql`2`);
  for (const r of rows) out.set(r.v, [...(out.get(r.v) ?? []), { day: r.day, price: r.price, retailers: r.retailers, top: r.top }]);
  return out;
}

/* ───────────── Judging one variant ───────────── */
const comparable = (c: Condition) => c === "new" || c === "unknown";
const buyable = (o: Offer) => o.price != null && o.freshness === "current" && o.matchType === "exact" && o.availability !== "out_of_stock";
const risky = (o: Offer) => o.seller.risk === "elevated" || o.seller.risk === "counterfeit";

/** A listing, corrected by the store's own cart where we've asked it in the last few minutes. */
function toOffer(l: ListingRow): Offer {
  const q = l.quote && freshness(l.source, l.quote.checkedAt, 1) === "current" && l.quote.checkedAt >= new Date(l.verifiedAt.getTime() - 60_000) && l.quote.status !== "unavailable" ? l.quote : null;
  const price = q?.status === "ok" && q.subtotal ? q.subtotal - (q.automatic ?? 0) : l.price, shipping = q?.status === "ok" && q.shipping != null ? q.shipping : l.shipping;
  return {
    id: l.id, source: l.source, retailer: l.retailer, title: l.title, url: l.url, imageUrl: l.imageUrl, condition: l.condition, availability: q?.status === "out_of_stock" ? "out_of_stock" : l.availability,
    price, listPrice: l.listPrice, shipping, total: price == null ? null : price + (shipping ?? 0), currency: l.currency,
    deliveryNote: l.deliveryNote, sellerRating: l.sellerRating, matchType: l.matchType, confidence: l.matchConfidence, verifiedAt: l.verifiedAt.toISOString(),
    freshness: freshness(l.source, l.verifiedAt, price), claim: null, suspicious: l.distrusted ? "store" : null, seller: l.seller,
    cart: q?.status === "ok" ? { at: q.checkedAt.toISOString(), automatic: q.automatic ?? 0, automaticTitles: q.automaticTitles, shippingTitle: q.shippingTitle } : null,
  };
}

function judge(rows: ListingRow[], history: DayPoint[], opts: { includeUsed?: boolean; preferred?: string[] } = {}) {
  const currency = rows[0]?.currency ?? "CAD";
  const money = (n: number) => formatMoney(n, currency);
  // One row per store and condition: the cheapest, fresh ones first.
  const byStore = new Map<string, Offer>();
  for (const l of rows) {
    const o = toOffer(l);
    // eBay is many sellers behind one domain, so its listings stay separate.
    const k = l.source === "ebay" ? l.id : `${l.retailerId}:${l.condition}:${l.matchType}`;
    const cur = byStore.get(k);
    const rank = (x: Offer) => (x.freshness === "current" ? 0 : 1e12) + (x.availability === "out_of_stock" ? 1e11 : 0) + (x.total ?? 1e10);
    if (!cur || rank(o) < rank(cur)) byStore.set(k, o);
  }
  const offers = [...byStore.values()];
  const home = (o: Offer) => o.seller.origin === "domestic";
  /** Once any local store sells it, local prices are what "normal" means. Converted prices from abroad would only invent savings. */
  const local = <T extends Offer>(l: T[]) => (l.some(home) ? l.filter(home) : l);
  const cheapestPer = (l: Offer[]) => [...l.reduce((m, o) => { const c = m.get(o.retailer.id); return !c || o.price! < c.price! ? m.set(o.retailer.id, o) : m; }, new Map<string, Offer>()).values()];

  const fair = cheapestPer(offers.filter((o) => buyable(o) && comparable(o.condition) && !o.suspicious && !risky(o)));
  const regular = findRegular(local(fair).map((o) => ({ price: o.price!, listPrice: o.listPrice })));
  const past = historyStats(history, null);
  // A price it has really sold at before needs no caution.
  const known = past && past.days >= 7 && past.low <= Math.min(...fair.map((o) => o.price!));
  const groups = known ? { low: new Set<string>(), split: null } : setAside(fair.map((o) => ({ id: o.retailer.id, price: o.price!, home: home(o), onSale: !!regular && home(o) && !!o.listPrice && Math.abs(o.listPrice - regular.price) <= regular.price * 0.03 })));
  for (const o of offers) if (buyable(o) && comparable(o.condition) && !o.suspicious && groups.low.has(o.retailer.id)) o.suspicious = "price";
  const split = groups.split;

  const pool = offers.filter((o) => buyable(o) && !o.suspicious && (comparable(o.condition) || opts.includeUsed));
  const lowest = (l: Offer[]) => l.reduce<Offer | null>((a, b) => (!a || b.total! < a.total! ? b : a), null);
  const cheapest = lowest(offers.filter((o) => buyable(o) && !o.suspicious));
  // "Best" is the cheapest sound option: exact match, in stock, new, a seller without warning signs, and from this country if anyone here sells it.
  const sound = pool.filter((o) => comparable(o.condition) && !risky(o) && (o.sellerRating == null || o.sellerRating >= 95) && o.availability !== "backorder");
  const reliable = (o: Offer) => o.seller.score >= TRUST_RULES.recommend;
  const best = lowest(sound.filter((o) => home(o) && reliable(o))) ?? lowest(sound.filter(home)) ?? lowest(sound.filter((o) => o.seller.origin !== "international" && reliable(o))) ?? lowest(sound.filter((o) => o.seller.origin !== "international")) ?? lowest(sound) ?? lowest(pool);
  const under = best && comparable(best.condition) ? lowest(sound.filter((o) => o.total! < best.total! * 0.98)) : null;
  const passedOver = under ? { offer: under, why: under.seller.origin === "international" ? "abroad" as const : best!.seller.origin === "domestic" && under.seller.origin === "unknown" ? "origin" as const : "seller" as const } : null;

  const peers = local(pool.filter((o) => comparable(o.condition) && !risky(o)));
  // Mixing "with shipping" and "without" would flatter whoever hides it, so use landed prices only if all are known.
  const allShip = peers.every((o) => o.shipping != null);
  const basis = (o: Offer) => (allShip ? o.total! : o.price!);
  const storeLow = new Map<string, number>();
  for (const o of peers) storeLow.set(o.retailer.id, Math.min(storeLow.get(o.retailer.id) ?? Infinity, basis(o)));

  for (const o of offers) if (o.price != null && o.freshness === "current")
    o.claim = verifyClaim({ price: o.price, listPrice: o.listPrice, history: historyStats(history, o.price), otherPrices: peers.filter((p) => p.retailer.id !== o.retailer.id).map((p) => p.price!), regular, money });

  const stats = historyStats(history, best?.price ?? null);
  let score: GhostScore = { status: "insufficient", missing: ["No current price for this exact product"] };
  let verdict = "We don't have a current price for this exact product right now.";
  if (split && best) {
    score = { status: "insufficient", missing: ["Which of two very different prices is the real one"] };
    verdict = explainSplit(split, money);
  } else if (best) {
    const input: ScoreInput = {
      price: basis(best), itemPrice: best.price!, shippingKnown: best.shipping != null,
      otherOffers: comparable(best.condition) ? [...storeLow].filter(([id]) => id !== best.retailer.id).map(([, v]) => v) : [],
      regular: comparable(best.condition) ? regular : null, history: comparable(best.condition) ? stats : null, claim: best.claim,
      trust: best.seller.checked ? best.seller.score : null, inStock: best.availability !== "out_of_stock", condition: best.condition,
    };
    score = ghostScore(input);
    verdict = explain(score, input, money);
  }
  offers.sort((a, b) =>
    Number(b.id === best?.id) - Number(a.id === best?.id) || Number(buyable(b)) - Number(buyable(a)) || Number(!!a.suspicious || risky(a)) - Number(!!b.suspicious || risky(b)) ||
    Number(b.matchType === "exact") - Number(a.matchType === "exact") || Number(comparable(b.condition)) - Number(comparable(a.condition)) || Number(home(b)) - Number(home(a)) || (a.total ?? 9e15) - (b.total ?? 9e15));
  const marketMedian = !split && storeLow.size >= 3 ? median([...storeLow.values()]) : null;
  // When most stores have already come down, the saving that counts is against what they ask today, not the old price.
  const comeDown = regular && marketMedian && marketMedian < regular.price * 0.9 && best && marketMedian > best.price! * 1.02;
  const usual: Usual | null = !best || split ? null : regular && !comeDown && regular.price > best.price! * 1.02 ? { price: regular.price, kind: "regular" } : marketMedian && marketMedian > best.price! * 1.02 ? { price: marketMedian, kind: "typical" } : null;
  return { offers, best, cheapest, score, verdict, stats, split, marketMedian, regular, usual, passedOver, stores: storeLow.size, isLowest: !!best && [...storeLow.values()].every((n) => n >= basis(best)), currency };
}

/* ───────────── Refreshing ───────────── */
/**
 * Re-asks each source about products whose prices have aged out. Pass the variants someone is
 * looking at, because a source may list stores for one colour or size at a time.
 * Returns a user-facing problem, if any.
 */
export async function refreshProducts(productIds: string[], market: Market, variantIds: string[] = []): Promise<string | null> {
  if (!productIds.length) return null;
  const [src, newest, wanted] = await Promise.all([
    db.select().from(t.productSources).where(inArray(t.productSources.productId, productIds)),
    db.select({ source: t.listings.source, productId: t.productVariants.productId, variantId: t.listings.variantId, at: sql<string>`max(${t.listings.verifiedAt})` })
      .from(t.listings).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId))
      .where(and(inArray(t.productVariants.productId, productIds), eq(t.listings.market, market))).groupBy(t.listings.source, t.productVariants.productId, t.listings.variantId),
    variantIds.length ? db.select().from(t.productVariants).where(inArray(t.productVariants.id, variantIds)) : [],
  ]);
  const expired = (source: string, last: number) => Date.now() - last > policy(source).priceTtlMinutes * 60_000;
  const lastSeen = (s: (typeof src)[number], variantId?: string) =>
    Math.max(0, ...newest.filter((n) => n.source === s.source && n.productId === s.productId && (!variantId || n.variantId === variantId)).map((n) => new Date(n.at).getTime()));

  const byId = new Map<string, string[]>();
  const asks: { source: string; ext: string; key: string; variant?: VariantRow; last: number }[] = [];
  for (const s of src) {
    if (!sourceById(s.source)?.detail) {
      if (expired(s.source, lastSeen(s))) byId.set(s.source, [...(byId.get(s.source) ?? []), s.externalId]);
      continue;
    }
    // A joined listing describes its options in its own words, or not at all, so it is asked for as a whole.
    const mine = s.variantId ? [] : wanted.filter((v) => v.productId === s.productId && v.options.length);
    if (!mine.length) asks.push({ source: s.source, ext: s.externalId, key: "", last: lastSeen(s) });
    for (const v of mine) asks.push({ source: s.source, ext: s.externalId, key: v.key, variant: v, last: lastSeen(s, v.id) });
  }
  // With no particular option asked for, any option already checked will do.
  const done = await completed(asks, market);
  const due = asks.filter((a) => !done.has(`${a.source}:${a.ext}:${a.key}`) || (a.last > 0 && expired(a.source, a.last)));

  let problem: string | null = null;
  await Promise.all([
    ...[...byId].map(async ([id, ext]) => {
      const source = sourceById(id);
      if (!source?.lookup) return;
      try { await ingest(id, market, await source.lookup(ext, market)); }
      catch (e) { problem = describe(e); }
    }),
    mapLimit(due, 5, async (a) => {
      try {
        const p = await sourceById(a.source)!.detail!(a.ext, market, a.variant?.options);
        if (p) await ingest(a.source, market, [p]);
        await markComplete(db, a.source, a.ext, market, [a.key]);
      } catch (e) { problem = describe(e); }
    }),
  ]);
  return problem;
}
export function describe(e: unknown): string {
  if (e instanceof SourceError) return e.kind === "rate_limited" ? "Our price source is busy. Try again in a minute." : e.kind === "auth" ? "Our price source refused the connection. We need to fix this on our side." : "Our price source isn't responding right now.";
  console.error("[catalog]", e);
  return "Something went wrong while checking prices.";
}

/* ───────────── Product page ───────────── */
export async function getProduct(id: string, market: Market, opts: { variantId?: string; includeUsed?: boolean; refresh?: boolean; region?: string } = {}): Promise<ProductView | null> {
  const [p] = await db.select().from(t.products).where(eq(t.products.id, id));
  if (!p) return null;
  const refreshError = opts.refresh === false ? null : await refreshProducts([id], market, opts.variantId ? [opts.variantId] : []);
  const [fresh] = refreshError ? [p] : await db.select().from(t.products).where(eq(t.products.id, id));
  const variants = await db.select().from(t.productVariants).where(eq(t.productVariants.productId, id));
  const rows = await loadListings({ productIds: [id] }, market, opts.region);
  const by = Map.groupBy(rows, (r) => r.variantId);
  const live = variants.map((v) => {
    const j = judge(by.get(v.id) ?? [], [], opts);
    return { v, stores: j.stores, from: j.best?.price ?? null };
  });
  const chosen = live.find((x) => x.v.id === opts.variantId) ?? [...live].sort((a, b) => b.stores - a.stores || (a.from ?? 9e15) - (b.from ?? 9e15))[0];
  if (!chosen) return null;
  const history = (await loadHistory([chosen.v.id], market)).get(chosen.v.id) ?? [];
  const j = judge(by.get(chosen.v.id) ?? [], history, opts);
  const sources = await db.select({ s: t.productSources.source }).from(t.productSources).where(eq(t.productSources.productId, id));
  return {
    id, title: fresh.title, brand: fresh.brand, model: fresh.model, category: fresh.category, categoryId: fresh.categoryId, description: fresh.description, imageUrl: (chosen.v.options.length && j.best?.imageUrl) || fresh.imageUrl, specs: fresh.specs, features: fresh.features,
    rating: fresh.ratingValue && fresh.ratingCount ? { value: fresh.ratingValue, count: fresh.ratingCount } : null,
    variants: live.filter((x) => x.stores > 0 || x.v.id === chosen.v.id || (x.v.options.length > 0 && sources.some((s) => sourceById(s.s)?.detail))).map((x) => ({ id: x.v.id, label: x.v.label, options: x.v.options, from: x.from, stores: x.stores })).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
    variant: { id: chosen.v.id, label: chosen.v.label, options: chosen.v.options, offers: j.offers, best: j.best, cheapest: j.cheapest, score: j.score, verdict: j.verdict, history, stats: j.stats, marketMedian: j.marketMedian, split: j.split, usual: j.usual, regular: j.regular, passedOver: j.passedOver },
    currency: MARKETS[market].currency, historyAllowed: sources.some((s) => policy(s.s).history), refreshError, aiAllowed: sources.every((s) => policy(s.s).ai),
  };
}

/* ───────────── Cards ───────────── */
export async function getCards(productIds: string[], market: Market, opts: { query?: string; prefer?: string; includeUsed?: boolean; condition?: Condition; variantIds?: string[]; region?: string } = {}): Promise<ProductCard[]> {
  if (!productIds.length) return [];
  const unreal = new Set<string>();
  const [found, vs, ls] = await Promise.all([
    db.select().from(t.products).where(inArray(t.products.id, productIds)),
    db.select().from(t.productVariants).where(inArray(t.productVariants.productId, productIds)),
    loadListings({ productIds, unreal }, market, opts.region),
  ]);
  // Nothing is left to show for these. Someone who saved one still gets its card, without a price.
  const ps = opts.variantIds ? found : found.filter((p) => !unreal.has(p.id));
  const byVariant = Map.groupBy(ls, (l) => l.variantId);
  const byProduct = Map.groupBy(vs, (v) => v.productId);
  const want = new Set(tokens(`${opts.query ?? ""} ${opts.prefer ?? ""}`));
  const picks: { p: (typeof ps)[number]; v: VariantRow }[] = [];
  for (const p of ps) {
    const options = byProduct.get(p.id) ?? [];
    // Someone can watch two colours of one product, so asked-for variants each get a card.
    const forced = opts.variantIds ? options.filter((v) => opts.variantIds!.includes(v.id)) : [];
    if (forced.length) { for (const v of forced) picks.push({ p, v }); continue; }
    const scored = options.map((v) => {
      const rows = (byVariant.get(v.id) ?? []).filter((r) => r.price != null && r.availability !== "out_of_stock" && freshness(r.source, r.verifiedAt, r.price) === "current" && (!opts.condition || r.condition === opts.condition));
      const said = tokens(v.label).filter((x) => want.has(x)).length;
      return { v, said, stores: new Set(rows.map((r) => r.retailerId)).size, from: Math.min(Infinity, ...rows.map((r) => r.price!)) };
    }).sort((a, b) => b.said - a.said || b.stores - a.stores || a.from - b.from);
    if (scored[0]) picks.push({ p, v: scored[0].v });
  }
  const hist = await loadHistory(picks.map((x) => x.v.id), market);
  const order = new Map(productIds.map((id, i) => [id, i]));
  const cards = picks.map(({ p, v }): ProductCard => {
    let rows = byVariant.get(v.id) ?? [];
    if (opts.condition) rows = rows.filter((r) => r.condition === opts.condition);
    const j = judge(rows, hist.get(v.id) ?? [], { includeUsed: opts.includeUsed || (!!opts.condition && opts.condition !== "new") });
    return {
      id: p.id, variantId: v.id, variantLabel: v.label, title: p.title, brand: p.brand, category: p.category, categoryId: p.categoryId, imageUrl: (v.options.length && j.best?.imageUrl) || p.imageUrl,
      rating: p.ratingValue && p.ratingCount ? { value: p.ratingValue, count: p.ratingCount } : null,
      price: j.best?.price ?? null, shipping: j.best?.shipping ?? null, listPrice: j.best?.listPrice ?? null, currency: MARKETS[market].currency,
      stores: j.stores, retailer: j.best?.retailer.name ?? null, condition: j.best?.condition ?? null, verifiedAt: j.best?.verifiedAt ?? null, inStock: !!j.best,
      score: j.score, verdict: j.verdict, claim: j.best?.claim ?? null, isLowest: j.isLowest, marketMedian: j.marketMedian, split: !!j.split, value: null,
      relation: opts.query ? relateToQuery(opts.query, `${p.title} ${p.brand ?? ""} ${v.label === "Standard" ? "" : v.label}`).relation : "exact", usedFrom: j.best ? null : j.cheapest?.price ?? null, specs: p.specs, features: p.features,
      aiAllowed: rows.every((r) => policy(r.source).ai), best: j.best, usual: j.usual, regular: j.regular, lowestSeen: j.stats && j.stats.days >= 14 ? j.stats.low : null, offers: j.offers,
      unit: j.best?.price ? unitPrice({ title: p.title, variantLabel: v.label, category: p.category, categoryId: p.categoryId }, j.best.price) : null,
    };
  });
  const mid = median(cards.filter((c) => c.price && c.relation !== "accessory").map((c) => c.price!));
  for (const c of cards) c.value = valueIndex(c, mid);
  return cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/* ───────────── Search ───────────── */
export type Filters = { min?: number; max?: number; brand?: string[]; store?: string[]; condition?: Condition; rating?: number; stock?: boolean; category?: string };
export type SearchResult = {
  parsed: ParsedQuery; mode: "text" | "url" | "barcode" | "image"; cards: ProductCard[]; accessories: number; facets: { brands: [string, number][]; stores: [string, number][] };
  asked: { source: string; ok: boolean; message?: string }[]; notice?: string; sort: SortKey;
  /** The kind of product the words named, if we could narrow the search to it. */
  topic: Topic | null;
};
type Cached = { asked: SearchResult["asked"]; direct?: boolean };

export async function search(input: { q: string; market: Market; sort?: SortKey; filters?: Filters; image?: { mediaType: string; base64: string }; includeUsed?: boolean; topic?: Topic; attributes?: ParsedQuery["attributes"]; pages?: number; expand?: number; background?: boolean }): Promise<SearchResult> {
  const { market, filters = {} } = input;
  const url = input.image ? null : parsePastedUrl(input.q);
  const gtin = input.image || url ? null : normalizeGtin(input.q);
  const mode: SearchResult["mode"] = input.image ? "image" : url ? "url" : gtin ? "barcode" : "text";
  const parsed = parseQuery(url ? url.hint || input.q : input.q);
  const min = filters.min ?? parsed.minPrice, max = filters.max ?? parsed.maxPrice;
  const condition = filters.condition ?? parsed.condition;
  const sort = input.sort ?? parsed.sort ?? "relevant";
  // A model number already says exactly what someone wants, and stores do misfile things, so those searches stay open.
  const guess = input.topic || mode !== "text" || modelTokens(parsed.terms).length ? null : findTopic(parsed.head ?? parsed.terms), maker = namedBrand(parsed.terms);
  // "Sur-Ron battery" isn't filed with AA batteries, and "Sur-Ron Light Bee X" names a product rather than a shelf.
  const elsewhere = guess && ((maker || parsed.fits) && parsed.category && guess.dept !== parsed.category || maker && without(parsed.terms, guess).split(" ").filter((w) => !fold(maker).replace(/ /g, "").includes(w) && !COLOUR_WORD.test(w)).length >= 2);
  const topic = input.topic ?? (elsewhere ? null : guess);
  const attributes = input.attributes ?? parsed.attributes, prefer = attributes?.filter((a) => a.name !== "Target gender").flatMap((a) => a.values).join(" ");
  const size = attributes?.find((a) => a.name === "Size")?.values;

  const key = createHash("sha256").update(JSON.stringify([mode, url?.url, gtin, parsed.terms.toLowerCase(), min, max, market, input.image?.base64.length ? createHash("sha256").update(input.image.base64).digest("hex") : null, topic?.id, attributes, condition, input.pages, input.expand, input.background])).digest("hex");
  const [hit] = await db.select().from(t.searchCache).where(and(eq(t.searchCache.key, key), gte(t.searchCache.expiresAt, new Date())));
  let ids: string[], asked: SearchResult["asked"], notice: string | undefined, direct = false; // direct: a source recognised the link itself
  if (hit) { ids = hit.productIds; asked = (hit.meta as unknown as Cached).asked; direct = !!(hit.meta as unknown as Cached).direct; }
  else {
    const live = liveSources();
    asked = [];
    const run = async (fn: (s: (typeof live)[number]) => Promise<SourceProduct[]> | undefined, shelf?: Shelf) => {
      const results = await Promise.all(live.map(async (s) => {
        const job = fn(s);
        if (!job) return [];
        try { const r = await job; asked.push({ source: s.label, ok: true }); return await ingest(s.id, market, r, shelf); }
        catch (e) { asked.push({ source: s.label, ok: false, message: describe(e) }); return []; }
      }));
      return results.flat();
    };
    ids = [];
    if (mode === "url") { ids = await run((s) => s.byUrl?.(url!.url, market)); direct = ids.length > 0; }
    if (mode === "barcode") {
      ids = await localByGtin(gtin!);
      if (ids.length) await refreshProducts(ids, market);
      ids = [...ids, ...(await run((s) => s.byGtin?.(gtin!, market)))];
    }
    if (mode === "text" || mode === "image" || (mode === "url" && !ids.length && url!.hint))
    {
      const ask = { query: input.topic && !parsed.terms ? input.topic.query : parsed.terms, market, minPrice: min, maxPrice: max, image: input.image, limit: 30, pages: input.pages, expand: input.expand, background: input.background, condition };
      ids = await run((s) => s.search?.({ ...ask, category: topic?.id, attributes }), topic ? { department: topic.dept, categoryId: topic.id } : undefined);
      // Too narrow, or stores filed them elsewhere. Someone browsing a category asked for that category, so that stays as it is.
      if (!input.topic && (topic?.id || attributes) && ids.length < 4 && asked.some((a) => a.ok)) ids.push(...(await run((s) => s.search?.(ask))));
    }
    if (mode !== "image" && !direct && parsed.terms) ids.push(...(await localFeedMatches(parsed.terms, market)));
    ids = [...new Set(ids)];
    const ok = asked.some((a) => a.ok);
    if (ok) await db.insert(t.searchCache).values({ key, productIds: ids, meta: { asked, direct }, expiresAt: new Date(Date.now() + 9 * 60_000) })
      .onConflictDoUpdate({ target: t.searchCache.key, set: { productIds: ids, meta: { asked, direct }, expiresAt: new Date(Date.now() + 9 * 60_000) } });
  }
  if (mode === "url" && !direct) notice = url!.hint ? `We read the product name from your ${url!.host} link. Check that the match below is the same item.` : `We couldn't read a product name from that ${url!.host} link. Try typing the product's name.`;

  // Once a search is narrowed to sneakers, "Nike" is what's left to match: a title needn't say "sneakers".
  const said = topic?.id ? without(parsed.terms, topic, prefer) : parsed.terms;
  const linked = direct ? await variantOfLink(url!.url, ids, market) : undefined;
  let all = await getCards(ids, market, { variantIds: linked ? [linked] : undefined, query: input.topic ? undefined : mode === "text" || (mode === "url" && !direct && url!.hint) ? said || undefined : undefined, prefer, includeUsed: input.includeUsed, condition });
  // Asked about nonsense, a catalogue still returns bestsellers. If nothing shares a word with the search, nothing was found.
  const typed = mode === "text" && !input.topic && !!said;
  const unrelated = typed && all.length > 0 && all.every((c) => relateToQuery(said, `${c.title} ${c.brand ?? ""} ${c.variantLabel}`).coverage === 0);
  const named = !input.topic && !!said && (modelTokens(said).length > 0 || /\b\d+\b/.test(said) || !!namedBrand(said));
  if (typed && named) {
    const hits = all.filter((c) => relateToQuery(said, `${c.title} ${c.brand ?? ""} ${c.variantLabel}`).coverage > (maker && tokens(said).length >= 3 ? 0.45 : 0)); // "X battery" alone doesn't make a phone battery a Sur-Ron one
    // Few parts name the machine they go in. Then the kind of part is still worth showing, and the page says fit isn't confirmed.
    if (hits.length || !parsed.fits) all = hits;
  }
  const guarded = mode === "text" && !input.topic ? guardedMaker(parsed.terms) : null;
  if (guarded) all = all.filter((c) => fold(`${c.title} ${c.brand ?? ""}`).includes(fold(guarded)));
  if (mode === "text" && !input.topic) {
    const by = Map.groupBy(all, (c) => measured(parsed.terms, `${c.title} ${c.variantLabel}`));
    all = [...(by.get("match") ?? []), ...(by.get("unstated") ?? [])];
  }
  let cards = unrelated && !topic?.id ? [] : all.filter((c) => c.price != null || c.usedFrom != null || !filters.stock);
  // A size someone asked for has to be the size on the card, or the price isn't for them.
  if (size) cards = cards.filter((c) => size.some((v) => tokens(c.variantLabel).includes(v.toLowerCase())));
  if (topic?.id) cards = cards.map((c) => (c.relation === "accessory" ? { ...c, relation: "exact" as const } : c));
  const wantsAccessory = cards.length > 0 && cards.every((c) => c.relation === "accessory");
  const accessories = wantsAccessory ? 0 : cards.filter((c) => c.relation === "accessory").length;
  if (!wantsAccessory) cards = cards.filter((c) => c.relation !== "accessory");
  // A named model should not be buried under lookalikes that share one word.
  if (!direct && modelTokens(parsed.terms).length) cards = cards.filter((c) => c.relation === "exact" || tokens(parsed.terms).some((w) => /\d/.test(w) && c.title.toLowerCase().includes(w)) || relateToQuery(parsed.terms, c.title).coverage >= 0.5);

  const storesOf = await storeNames(cards.map((c) => c.variantId), market);
  const count = (l: string[]) => [...l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const facets = { brands: count(cards.map((c) => c.brand).filter((b): b is string => !!b)), stores: count(cards.flatMap((c) => storesOf.get(c.variantId) ?? [])) };

  cards = cards.filter((c) =>
    (min == null || (c.price ?? -1) >= min) && (max == null || (c.price != null && c.price <= max)) &&
    (!condition || c.condition === condition) && (!filters.brand?.length || (c.brand && filters.brand.includes(c.brand))) &&
    (!filters.store?.length || (storesOf.get(c.variantId) ?? []).some((s) => filters.store!.includes(s))) &&
    (!filters.rating || (c.rating && c.rating.value >= filters.rating)) && (!filters.category || c.category === filters.category));
  // "Similar, not the exact item" only means something when an exact item was named.
  if (!named) cards = cards.map((c) => (c.relation === "similar" ? { ...c, relation: "exact" as const } : c));
  // Copies of a popular product sit far under the real ones. Price proves nothing, so we say what we see and don't lead with it.
  const twins = cards.filter((c) => c.relation === "exact" && c.price != null && (c.condition === "new" || c.condition === "unknown"));
  if (mode === "text" && !input.topic && maker && (tokens(said).length >= 3 || modelTokens(said).length) && twins.length >= 4) {
    const mid = median(twins.map((c) => c.price!));
    cards = cards.map((c) => (twins.includes(c) && c.price! < mid * 0.5 ? { ...c, farBelow: true } : c));
  }
  cards = sortCards(cards, sort);
  return { parsed: { ...parsed, minPrice: min, maxPrice: max, condition: condition === "unknown" ? undefined : condition }, mode, cards, accessories, facets, asked, notice, sort, topic };
}

const COLOUR_WORD = /^(black|white|red|blue|navy|green|grey|gray|pink|purple|brown|beige|yellow|orange|silver|gold)$/;
/** What someone typed, minus the kind of product and the options we already filtered by. */
function without(terms: string, topic: Topic, options = ""): string {
  const drop = new Set(`${phrase(topic.label)} ${phrase(topic.query)} ${phrase(options)}`.split(" "));
  return tokens(terms).filter((w) => !drop.has(phrase(w)) && !/^(men|women|mens|womens|ladies|size|gaming)$/.test(w)).join(" ");
}

/** The colour or size a pasted link was for. */
async function variantOfLink(link: string, productIds: string[], market: Market): Promise<string | undefined> {
  const u = new URL(link), pick = u.searchParams.get("variant"), page = (x: URL) => x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "");
  const rows = await db.select({ variantId: t.listings.variantId, url: t.listings.url }).from(t.listings).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId))
    .where(and(inArray(t.productVariants.productId, productIds), eq(t.listings.market, market)));
  const same = rows.filter((r) => { const x = new URL(r.url); return page(x) === page(u) && (!pick || x.searchParams.get("variant") === pick); });
  return same[0]?.variantId;
}

export function sortCards(cards: ProductCard[], sort: SortKey): ProductCard[] {
  const rel = (c: ProductCard) => (c.relation === "exact" ? 0 : 1);
  const total = (c: ProductCard) => (c.price == null ? Infinity : c.price + (c.shipping ?? 0));
  const bayes = (c: ProductCard) => (c.rating ? (c.rating.value * c.rating.count + 3.9 * 25) / (c.rating.count + 25) : -1);
  const disc = (c: ProductCard) => (c.claim?.verdict === "supported" ? c.claim.realPercent ?? 0 : c.score.status === "scored" && c.marketMedian && c.price ? Math.max(0, ((c.marketMedian - c.price) / c.marketMedian) * 100) : -1);
  // Nobody should be led first to an order from abroad, with duty on top, or to a price that needs explaining.
  const behind = (c: ProductCard) => Number(!!c.farBelow) * 2 + Number(c.best?.seller.origin === "international");
  const by: Record<SortKey, (a: ProductCard, b: ProductCard) => number> = {
    relevant: (a, b) => rel(a) - rel(b) || Number(b.price != null) - Number(a.price != null) || behind(a) - behind(b),
    total: (a, b) => rel(a) - rel(b) || behind(a) - behind(b) || total(a) - total(b), rated: (a, b) => bayes(b) - bayes(a),
    value: (a, b) => behind(a) - behind(b) || (b.value ?? -1) - (a.value ?? -1), discount: (a, b) => disc(b) - disc(a), stores: (a, b) => b.stores - a.stores || (b.rating?.count ?? 0) - (a.rating?.count ?? 0),
  };
  return [...cards].sort(by[sort]);
}

async function storeNames(variantIds: string[], market: Market) {
  const m = new Map<string, string[]>();
  if (!variantIds.length) return m;
  const rows = await db.selectDistinct({ v: t.listings.variantId, n: t.retailers.name }).from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId))
    .where(and(inArray(t.listings.variantId, variantIds), eq(t.listings.market, market), sql`${t.listings.price} is not null`));
  for (const r of rows) m.set(r.v, [...(m.get(r.v) ?? []), r.n]);
  return m;
}
async function localByGtin(gtin: string) {
  const r = await db.select({ id: t.productVariants.productId }).from(t.productIdentifiers).innerJoin(t.productVariants, eq(t.productVariants.id, t.productIdentifiers.variantId))
    .where(and(eq(t.productIdentifiers.type, "gtin"), eq(t.productIdentifiers.value, gtin)));
  return [...new Set(r.map((x) => x.id))];
}
/** Feed products live in our own database, so they are found with full-text search. */
async function localFeedMatches(terms: string, market: Market) {
  const q = tokens(terms).map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean).slice(0, 8);
  if (!q.length) return [];
  const rows = await db.selectDistinct({ id: t.products.id }).from(t.products).innerJoin(t.productVariants, eq(t.productVariants.productId, t.products.id))
    .innerJoin(t.listings, eq(t.listings.variantId, t.productVariants.id))
    .where(and(like(t.listings.source, "feed:%"), eq(t.listings.market, market), sql`to_tsvector('simple', ${t.products.title} || ' ' || coalesce(${t.products.brand}, '') || ' ' || coalesce(${t.products.model}, '')) @@ to_tsquery('simple', ${q.map((w) => `${w}:*`).join(" & ")})`)).limit(20);
  return rows.map((r) => r.id);
}

export async function trendingProductIds(limit = 8): Promise<string[]> {
  const rows = await db.select({ id: t.productViews.productId, n: sql<number>`count(*)::int` }).from(t.productViews)
    .where(gte(t.productViews.viewedAt, new Date(Date.now() - 7 * 864e5))).groupBy(t.productViews.productId).having(sql`count(*) >= 3`).orderBy(desc(sql`count(*)`)).limit(limit);
  return rows.map((r) => r.id);
}
/**
 * What the most stores sell right now, from what searches and scans have turned up. It says how widely something is sold,
 * which we know, and not how many people bought it, which we don't.
 */
export async function widelySold(market: Market, dept?: string, limit = 8): Promise<string[]> {
  const n = sql<number>`count(distinct ${t.listings.retailerId})::int`;
  const rows = await db.select({ id: t.products.id, brand: t.products.brand, n }).from(t.products).innerJoin(t.productVariants, eq(t.productVariants.productId, t.products.id)).innerJoin(t.listings, eq(t.listings.variantId, t.productVariants.id))
    .where(and(eq(t.listings.market, market), eq(t.listings.condition, "new"), gte(t.listings.verifiedAt, new Date(Date.now() - 3 * 864e5)), dept ? eq(t.products.category, dept) : undefined))
    .groupBy(t.products.id, t.products.brand).having(sql`count(distinct ${t.listings.retailerId}) >= 4`).orderBy(desc(n), t.products.id).limit(limit * 6);
  // Three colours of one maker's best seller would fill the row, so each maker gets two places.
  const by = new Map<string, number>();
  return rows.filter((r) => { const k = r.brand?.toLowerCase() ?? r.id, c = by.get(k) ?? 0; by.set(k, c + 1); return c < 2; }).slice(0, limit).map((r) => r.id);
}
export { dailyLows };

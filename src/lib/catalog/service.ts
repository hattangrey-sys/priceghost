import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { formatMoney } from "../money";
import { ghostScore, explain, type GhostScore, type ScoreInput } from "../intel/score";
import { dailyLows, historyStats, type DayPoint, type HistoryStats } from "../intel/stats";
import { verifyClaim, type ClaimCheck } from "../intel/verify";
import { median } from "../intel/math";
import { valueIndex } from "../intel/compare";
import { liveSources, policy, sourceById } from "../sources/registry";
import { freshness, type Freshness } from "../sources/policy";
import { MARKETS, SourceError, type Condition, type Market, type SourceProduct } from "../sources/types";
import { ingest, mapLimit } from "./ingest";
import { modelTokens, normalizeGtin, relateToQuery, tokens, type Relation } from "./match";
import { parsePastedUrl, parseQuery, type ParsedQuery, type SortKey } from "./query";

/* ───────────── Shapes the UI uses ───────────── */
export type Offer = {
  id: string; source: string; retailer: { id: string; name: string; domain: string };
  title: string; url: string; imageUrl: string | null; condition: Condition; availability: string;
  price: number | null; listPrice: number | null; shipping: number | null; total: number | null; currency: string;
  deliveryNote: string | null; sellerRating: number | null; matchType: "exact" | "similar"; confidence: number;
  verifiedAt: string; freshness: Freshness; claim: ClaimCheck | null;
};
export type ProductCard = {
  id: string; variantId: string; variantLabel: string; title: string; brand: string | null; category: string | null; imageUrl: string | null;
  rating: { value: number; count: number } | null; price: number | null; shipping: number | null; listPrice: number | null; currency: string;
  stores: number; retailer: string | null; condition: Condition | null; verifiedAt: string | null; inStock: boolean;
  score: GhostScore; verdict: string; claim: ClaimCheck | null; marketMedian: number | null; value: number | null;
  relation: Relation; specs: { name: string; value: string }[]; aiAllowed: boolean;
};
export type VariantView = {
  id: string; label: string; options: { name: string; label: string }[]; offers: Offer[]; best: Offer | null; cheapest: Offer | null;
  score: GhostScore; verdict: string; history: DayPoint[]; stats: HistoryStats | null; marketMedian: number | null;
};
export type ProductView = {
  id: string; title: string; brand: string | null; model: string | null; category: string | null; description: string | null; imageUrl: string | null;
  specs: { name: string; value: string }[]; features: string[]; rating: { value: number; count: number } | null;
  variants: { id: string; label: string; from: number | null; stores: number }[]; variant: VariantView; currency: string;
  historyAllowed: boolean; refreshError: string | null; aiAllowed: boolean;
};

type ListingRow = typeof t.listings.$inferSelect & { retailer: { id: string; name: string; domain: string }; productId: string };
type VariantRow = typeof t.productVariants.$inferSelect;

/* ───────────── Loading ───────────── */
async function loadListings(where: { productIds: string[] }, market: Market): Promise<ListingRow[]> {
  if (!where.productIds.length) return [];
  const rows = await db.select({ l: t.listings, r: { id: t.retailers.id, name: t.retailers.name, domain: t.retailers.domain }, productId: t.productVariants.productId })
    .from(t.listings).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId)).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId))
    .where(and(inArray(t.productVariants.productId, where.productIds), eq(t.listings.market, market)));
  return rows.map((x) => ({ ...x.l, retailer: x.r, productId: x.productId }));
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

function judge(rows: ListingRow[], history: DayPoint[], opts: { includeUsed?: boolean; preferred?: string[] } = {}) {
  const currency = rows[0]?.currency ?? "CAD";
  const money = (n: number) => formatMoney(n, currency);
  // One row per store and condition: the cheapest, fresh ones first.
  const byStore = new Map<string, Offer>();
  for (const l of rows) {
    const o: Offer = {
      id: l.id, source: l.source, retailer: l.retailer, title: l.title, url: l.url, imageUrl: l.imageUrl, condition: l.condition, availability: l.availability,
      price: l.price, listPrice: l.listPrice, shipping: l.shipping, total: l.price == null ? null : l.price + (l.shipping ?? 0), currency: l.currency,
      deliveryNote: l.deliveryNote, sellerRating: l.sellerRating, matchType: l.matchType, confidence: l.matchConfidence, verifiedAt: l.verifiedAt.toISOString(),
      freshness: freshness(l.source, l.verifiedAt, l.price), claim: null,
    };
    // eBay is many sellers behind one domain, so its listings stay separate.
    const k = l.source === "ebay" ? l.id : `${l.retailerId}:${l.condition}:${l.matchType}`;
    const cur = byStore.get(k);
    const rank = (x: Offer) => (x.freshness === "current" ? 0 : 1e12) + (x.availability === "out_of_stock" ? 1e11 : 0) + (x.total ?? 1e10);
    if (!cur || rank(o) < rank(cur)) byStore.set(k, o);
  }
  const offers = [...byStore.values()];
  const pool = offers.filter((o) => buyable(o) && (comparable(o.condition) || opts.includeUsed));
  const lowest = (l: Offer[]) => l.reduce<Offer | null>((a, b) => (!a || b.total! < a.total! ? b : a), null);
  const cheapest = lowest(offers.filter(buyable));
  // "Best" means cheapest among sound options: exact match, in stock, new, not a poorly rated seller.
  const sound = pool.filter((o) => comparable(o.condition) && (o.sellerRating == null || o.sellerRating >= 95) && o.availability !== "backorder");
  const best = lowest(sound) ?? lowest(pool);

  const peers = pool.filter((o) => comparable(o.condition));
  // Mixing "with shipping" and "without" would flatter whoever hides it, so use landed prices only if all are known.
  const allShip = peers.every((o) => o.shipping != null);
  const basis = (o: Offer) => (allShip ? o.total! : o.price!);
  const storeLow = new Map<string, number>();
  for (const o of peers) storeLow.set(o.retailer.id, Math.min(storeLow.get(o.retailer.id) ?? Infinity, basis(o)));

  for (const o of offers) if (o.price != null && o.freshness === "current")
    o.claim = verifyClaim({ price: o.price, listPrice: o.listPrice, history: historyStats(history, o.price), otherPrices: peers.filter((p) => p.retailer.id !== o.retailer.id).map((p) => p.price!), money });

  const stats = historyStats(history, best?.price ?? null);
  let score: GhostScore = { status: "insufficient", missing: ["No current price for this exact product"] };
  let verdict = "We don't have a current price for this exact product right now.";
  if (best) {
    const input: ScoreInput = {
      price: basis(best), itemPrice: best.price!, shippingKnown: best.shipping != null,
      otherOffers: comparable(best.condition) ? [...storeLow].filter(([id]) => id !== best.retailer.id).map(([, v]) => v) : [],
      history: comparable(best.condition) ? stats : null, claim: best.claim, inStock: best.availability !== "out_of_stock", condition: best.condition,
    };
    score = ghostScore(input);
    verdict = explain(score, input, money);
  }
  offers.sort((a, b) =>
    Number(b.id === best?.id) - Number(a.id === best?.id) || Number(buyable(b)) - Number(buyable(a)) ||
    Number(b.matchType === "exact") - Number(a.matchType === "exact") || Number(comparable(b.condition)) - Number(comparable(a.condition)) || (a.total ?? 9e15) - (b.total ?? 9e15));
  return { offers, best, cheapest, score, verdict, stats, marketMedian: storeLow.size >= 2 ? median([...storeLow.values()]) : null, stores: new Set(pool.map((o) => o.retailer.id)).size, currency };
}

/* ───────────── Refreshing ───────────── */
/** Re-asks each source about products whose prices have aged out. Returns a user-facing problem, if any. */
export async function refreshProducts(productIds: string[], market: Market, force = false): Promise<string | null> {
  if (!productIds.length) return null;
  const src = await db.select().from(t.productSources).where(inArray(t.productSources.productId, productIds));
  const newest = await db.select({ source: t.listings.source, productId: t.productVariants.productId, at: sql<string>`max(${t.listings.verifiedAt})` })
    .from(t.listings).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId))
    .where(and(inArray(t.productVariants.productId, productIds), eq(t.listings.market, market))).groupBy(t.listings.source, t.productVariants.productId);
  const last = new Map(newest.map((n) => [`${n.source}:${n.productId}`, new Date(n.at).getTime()]));
  const due = new Map<string, string[]>();
  for (const s of src) {
    const age = Date.now() - (last.get(`${s.source}:${s.productId}`) ?? 0);
    if (force || age > policy(s.source).priceTtlMinutes * 60_000) due.set(s.source, [...(due.get(s.source) ?? []), s.externalId]);
  }
  let problem: string | null = null;
  await Promise.all([...due].map(async ([id, ext]) => {
    const source = sourceById(id);
    if (!source?.lookup) return;
    try { await ingest(id, market, await source.lookup(ext, market)); }
    catch (e) { problem = describe(e); }
  }));
  return problem;
}
export function describe(e: unknown): string {
  if (e instanceof SourceError) return e.kind === "rate_limited" ? "Our price source is busy. Try again in a minute." : e.kind === "auth" ? "Our price source refused the connection. We need to fix this on our side." : "Our price source isn't responding right now.";
  console.error("[catalog]", e);
  return "Something went wrong while checking prices.";
}

/* ───────────── Product page ───────────── */
export async function getProduct(id: string, market: Market, opts: { variantId?: string; includeUsed?: boolean; refresh?: boolean } = {}): Promise<ProductView | null> {
  const [p] = await db.select().from(t.products).where(eq(t.products.id, id));
  if (!p) return null;
  const refreshError = opts.refresh === false ? null : await refreshProducts([id], market);
  const [fresh] = refreshError ? [p] : await db.select().from(t.products).where(eq(t.products.id, id));
  const variants = await db.select().from(t.productVariants).where(eq(t.productVariants.productId, id));
  const rows = await loadListings({ productIds: [id] }, market);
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
    id, title: fresh.title, brand: fresh.brand, model: fresh.model, category: fresh.category, description: fresh.description, imageUrl: fresh.imageUrl, specs: fresh.specs, features: fresh.features,
    rating: fresh.ratingValue && fresh.ratingCount ? { value: fresh.ratingValue, count: fresh.ratingCount } : null,
    variants: live.filter((x) => x.stores > 0 || x.v.id === chosen.v.id).map((x) => ({ id: x.v.id, label: x.v.label, from: x.from, stores: x.stores })).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
    variant: { id: chosen.v.id, label: chosen.v.label, options: chosen.v.options, offers: j.offers, best: j.best, cheapest: j.cheapest, score: j.score, verdict: j.verdict, history, stats: j.stats, marketMedian: j.marketMedian },
    currency: MARKETS[market].currency, historyAllowed: sources.some((s) => policy(s.s).history), refreshError, aiAllowed: sources.every((s) => policy(s.s).ai),
  };
}

/* ───────────── Cards ───────────── */
export async function getCards(productIds: string[], market: Market, opts: { query?: string; includeUsed?: boolean; condition?: Condition; variantIds?: string[] } = {}): Promise<ProductCard[]> {
  if (!productIds.length) return [];
  const [ps, vs, ls] = await Promise.all([
    db.select().from(t.products).where(inArray(t.products.id, productIds)),
    db.select().from(t.productVariants).where(inArray(t.productVariants.productId, productIds)),
    loadListings({ productIds }, market),
  ]);
  const byVariant = Map.groupBy(ls, (l) => l.variantId);
  const byProduct = Map.groupBy(vs, (v) => v.productId);
  const want = new Set(opts.query ? tokens(opts.query) : []);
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
      id: p.id, variantId: v.id, variantLabel: v.label, title: p.title, brand: p.brand, category: p.category, imageUrl: p.imageUrl,
      rating: p.ratingValue && p.ratingCount ? { value: p.ratingValue, count: p.ratingCount } : null,
      price: j.best?.price ?? null, shipping: j.best?.shipping ?? null, listPrice: j.best?.listPrice ?? null, currency: MARKETS[market].currency,
      stores: j.stores, retailer: j.best?.retailer.name ?? null, condition: j.best?.condition ?? null, verifiedAt: j.best?.verifiedAt ?? null, inStock: !!j.best,
      score: j.score, verdict: j.verdict, claim: j.best?.claim ?? null, marketMedian: j.marketMedian, value: null,
      relation: opts.query ? relateToQuery(opts.query, `${p.title} ${p.brand ?? ""} ${v.label === "Standard" ? "" : v.label}`).relation : "exact", specs: p.specs,
      aiAllowed: rows.every((r) => policy(r.source).ai),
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
};
type Cached = { asked: SearchResult["asked"]; direct?: boolean };

export async function search(input: { q: string; market: Market; sort?: SortKey; filters?: Filters; image?: { mediaType: string; base64: string }; includeUsed?: boolean }): Promise<SearchResult> {
  const { market, filters = {} } = input;
  const url = input.image ? null : parsePastedUrl(input.q);
  const gtin = input.image || url ? null : normalizeGtin(input.q);
  const mode: SearchResult["mode"] = input.image ? "image" : url ? "url" : gtin ? "barcode" : "text";
  const parsed = parseQuery(url ? url.hint || input.q : input.q);
  const min = filters.min ?? parsed.minPrice, max = filters.max ?? parsed.maxPrice;
  const condition = filters.condition ?? parsed.condition;
  const sort = input.sort ?? parsed.sort ?? "relevant";

  const key = createHash("sha256").update(JSON.stringify([mode, url?.url, gtin, parsed.terms.toLowerCase(), min, max, market, input.image?.base64.length ? createHash("sha256").update(input.image.base64).digest("hex") : null])).digest("hex");
  const [hit] = await db.select().from(t.searchCache).where(and(eq(t.searchCache.key, key), gte(t.searchCache.expiresAt, new Date())));
  let ids: string[], asked: SearchResult["asked"], notice: string | undefined, direct = false; // direct: a source recognised the link itself
  if (hit) { ids = hit.productIds; asked = (hit.meta as unknown as Cached).asked; direct = !!(hit.meta as unknown as Cached).direct; }
  else {
    const live = liveSources();
    asked = [];
    const run = async (fn: (s: (typeof live)[number]) => Promise<SourceProduct[]> | undefined) => {
      const results = await Promise.all(live.map(async (s) => {
        const job = fn(s);
        if (!job) return [];
        try { const r = await job; asked.push({ source: s.label, ok: true }); return await ingest(s.id, market, r); }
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
      ids = await run((s) => s.search?.({ query: mode === "image" ? parsed.terms : parsed.terms, market, minPrice: min, maxPrice: max, image: input.image, limit: 30 }));
    if (mode !== "image" && !direct && parsed.terms) ids.push(...(await localFeedMatches(parsed.terms, market)));
    ids = [...new Set(ids)];
    const ok = asked.some((a) => a.ok);
    if (ok) await db.insert(t.searchCache).values({ key, productIds: ids, meta: { asked, direct }, expiresAt: new Date(Date.now() + 9 * 60_000) })
      .onConflictDoUpdate({ target: t.searchCache.key, set: { productIds: ids, meta: { asked, direct }, expiresAt: new Date(Date.now() + 9 * 60_000) } });
  }
  if (mode === "url" && !direct) notice = url!.hint ? `We read the product name from your ${url!.host} link. Check that the match below is the same item.` : `We couldn't read a product name from that ${url!.host} link. Try typing the product's name.`;

  const all = await getCards(ids, market, { query: mode === "text" || (mode === "url" && !direct && url!.hint) ? parsed.terms : undefined, includeUsed: input.includeUsed, condition });
  let cards = all.filter((c) => c.price != null || !filters.stock);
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
  return { parsed: { ...parsed, minPrice: min, maxPrice: max, condition: condition === "unknown" ? undefined : condition }, mode, cards: sortCards(cards, sort), accessories, facets, asked, notice, sort };
}

export function sortCards(cards: ProductCard[], sort: SortKey): ProductCard[] {
  const rel = (c: ProductCard) => (c.relation === "exact" ? 0 : 1);
  const total = (c: ProductCard) => (c.price == null ? Infinity : c.price + (c.shipping ?? 0));
  const bayes = (c: ProductCard) => (c.rating ? (c.rating.value * c.rating.count + 3.9 * 25) / (c.rating.count + 25) : -1);
  const disc = (c: ProductCard) => (c.claim?.verdict === "supported" ? c.claim.realPercent ?? 0 : c.score.status === "scored" && c.marketMedian && c.price ? Math.max(0, ((c.marketMedian - c.price) / c.marketMedian) * 100) : -1);
  const by: Record<SortKey, (a: ProductCard, b: ProductCard) => number> = {
    relevant: (a, b) => rel(a) - rel(b) || Number(b.price != null) - Number(a.price != null),
    total: (a, b) => rel(a) - rel(b) || total(a) - total(b), rated: (a, b) => bayes(b) - bayes(a),
    value: (a, b) => (b.value ?? -1) - (a.value ?? -1), discount: (a, b) => disc(b) - disc(a),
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

/* ───────────── Deals ───────────── */
export type DealsResult = { cards: ProductCard[]; scanned: number; stores: number; problem: string | null };
export async function findDeals(market: Market, queries: string[], limit = 24): Promise<DealsResult> {
  const results = await mapLimit(queries, 4, (q) => search({ q, market }));
  const all = [...new Map(results.flatMap((r) => r.cards).map((c) => [c.id, c])).values()];
  const cards = all.filter((c) => c.score.status === "scored" && c.score.score >= 60 && c.claim?.verdict !== "inflated" && c.price)
    .sort((a, b) => (b.score.status === "scored" ? b.score.score : 0) - (a.score.status === "scored" ? a.score.score : 0)).slice(0, limit)
    .map((c) => ({ ...c, relation: "exact" as const })); // browsing, so there is no "exact item" to differ from
  const failed = results.flatMap((r) => r.asked).filter((a) => !a.ok);
  return { cards, scanned: all.length, stores: new Set(all.map((c) => c.retailer).filter(Boolean)).size, problem: all.length === 0 ? failed[0]?.message ?? (liveSources().length ? null : "No price source is connected yet.") : null };
}

export async function trendingProductIds(limit = 8): Promise<string[]> {
  const rows = await db.select({ id: t.productViews.productId, n: sql<number>`count(*)::int` }).from(t.productViews)
    .where(gte(t.productViews.viewedAt, new Date(Date.now() - 7 * 864e5))).groupBy(t.productViews.productId).having(sql`count(*) >= 3`).orderBy(desc(sql`count(*)`)).limit(limit);
  return rows.map((r) => r.id);
}
export { dailyLows };

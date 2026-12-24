import "server-only";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { DEPARTMENTS, departmentBySlug, TOPICS, topicKey, within, type Topic } from "../catalog/departments";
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
  scanned: number; stores: number; misses: [Miss, number][]; /** Brands several stores here sell. */ makers: string[]; problem: string | null;
};
const CHECKS = 16;

/** Listings of one product under different names would show the same deal twice. */
function distinct(cards: ProductCard[]): ProductCard[] {
  const seen = new Set<string>();
  return cards.filter((c) => { const k = `${c.best?.retailer.id}:${c.best?.price}:${(c.brand ?? "").toLowerCase()}`, u = c.best?.url.split("?")[0] ?? c.id; if (seen.has(k) || seen.has(u)) return false; seen.add(k); seen.add(u); return true; });
}

/** Compares everything one kind of product turns up, and works out which are really cheap. */
export async function findDeals(market: Market, queries: (string | Topic)[], opts: { limit?: number; region?: Region; quick?: boolean; background?: boolean; expand?: number } = {}): Promise<DealsResult> {
  const more = { pages: 2, expand: opts.expand ?? 40, background: opts.background };
  const results = await mapLimit(queries, 4, (q) => (typeof q === "string" ? search({ q, market }) : search({ q: q.query, topic: q, market, ...more })));
  const failed = results.flatMap((r) => r.asked).filter((a) => !a.ok);
  const all = [...new Map(results.flatMap((r) => r.cards).map((c) => [c.id, c])).values()];
  return assess(market, all, { ...opts, problem: all.length === 0 ? failed[0]?.message ?? (liveSources().length ? null : "No price source is connected yet.") : null });
}

async function assess(market: Market, all: ProductCard[], opts: { limit?: number; region?: Region; quick?: boolean; problem?: string | null } = {}): Promise<DealsResult> {
  const region = opts.region ?? regionOf(market, DEFAULT_REGION[market]);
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
  return {
    deals: deals.slice(0, opts.limit ?? 24), unconfirmed: unconfirmed.slice(0, 6), warnings: warningsIn(all), used: usedIn(all), abroad: distinct(abroad).slice(0, 8), coupons: await provenCodes(all, market),
    scanned: all.length, stores: new Set(all.flatMap((c) => c.offers.map((o) => o.retailer.id))).size, misses: [...misses].sort((a, b) => b[1] - a[1]),
    makers: [...new Set(all.filter((c) => c.brand && c.stores >= 3).sort((a, b) => b.stores - a.stores).map((c) => c.brand!))],
    problem: opts.problem ?? null,
  };
}

/* ───────────── Looking through every department, a bit at a time ───────────── */
/**
 * Searches one topic for deals and writes down what's worth a second look. Every price is asked for again before it's shown,
 * so this only decides where to look.
 */
export async function scanTopic(market: Market, topic: Topic, opts: { region?: Region; background?: boolean; expand?: number } = {}): Promise<DealsResult> {
  const key = topicKey(topic), [last] = await db.select().from(t.scans).where(and(eq(t.scans.topic, key), eq(t.scans.market, market)));
  // Each round also looks at one maker that earlier rounds found widely sold, so the search keeps widening by itself.
  const maker = last?.brands.length ? last.brands[(last.rounds - 1) % last.brands.length] : null;
  const d = await findDeals(market, [topic, ...(maker ? [{ ...topic, query: `${maker} ${topic.query}` }] : [])], opts);
  if (d.problem) return d;
  const rows = new Map<string, typeof t.finds.$inferInsert>();
  const put = (c: ProductCard, kind: "deal" | "used" | "abroad" | "warning", rank: number) => { if (!rows.has(c.variantId)) rows.set(c.variantId, { variantId: c.variantId, market, kind, department: topic.dept, topic: key, rank: Math.round(rank), seenAt: new Date() }); };
  for (const x of [...d.deals, ...d.unconfirmed]) put(x.card, "deal", x.rank);
  for (const x of d.used) put(x.card, "used", x.percent);
  for (const x of d.warnings) put(x.card, "warning", 50);
  for (const x of d.abroad) put(x, "abroad", x.score.status === "scored" ? x.score.score : 0);
  if (rows.size) await db.insert(t.finds).values([...rows.values()]).onConflictDoUpdate({ target: [t.finds.variantId, t.finds.market], set: { kind: sql`excluded.kind`, rank: sql`excluded.rank`, seenAt: sql`excluded.seen_at` } });
  const v = { department: topic.dept, products: d.scanned, stores: d.stores, found: d.deals.length + d.unconfirmed.length, misses: Object.fromEntries(d.misses), brands: [...new Set([...(last?.brands ?? []), ...d.makers])].slice(0, 24), rounds: (last?.rounds ?? 0) + 1, scannedAt: new Date() };
  await db.insert(t.scans).values({ topic: key, market, ...v }).onConflictDoUpdate({ target: [t.scans.topic, t.scans.market], set: v });
  return d;
}

/** Every department's first topic, then every second one, so an early round already covers everything. */
const ROUND = Array.from({ length: Math.max(...DEPARTMENTS.map((d) => d.topics.length)) }, (_, i) => DEPARTMENTS.map((d) => d.topics[i])).flat().filter((x): x is Topic => !!x);
/** What to look at next: topics never looked at, then the longest ago, with ones that had deals coming round sooner. */
export async function dueTopics(market: Market, n: number, dept?: string): Promise<Topic[]> {
  const seen = new Map((await db.select().from(t.scans).where(eq(t.scans.market, market))).map((r) => [r.topic, r]));
  const wait = (x: Topic) => { const r = seen.get(topicKey(x)); return r ? (Date.now() - r.scannedAt.getTime()) * (1 + Math.min(3, r.found)) : Infinity; };
  return ROUND.filter((x) => (!dept || x.dept === dept) && wait(x) > 3600e3).map((x, i) => ({ x, i, w: wait(x) })).sort((a, b) => (a.w === b.w ? a.i - b.i : b.w - a.w)).slice(0, n).map((r) => r.x);
}
export async function scanNext(market: Market, opts: { max?: number; ms?: number; dept?: string; region?: Region } = {}): Promise<Record<string, number>> {
  const until = Date.now() + (opts.ms ?? 45_000), out: Record<string, number> = {};
  const due = await dueTopics(market, opts.max ?? 6, opts.dept);
  let stop = false;
  // Two at a time leaves the catalogue room to answer people who are searching.
  const work = async () => { for (let topic = due.shift(); topic && !stop && Date.now() < until; topic = due.shift()) {
    const d = await scanTopic(market, topic, { region: opts.region, background: true }).catch((e) => { console.error("[scan]", topicKey(topic), e); return null; });
    if (!d || d.problem) { stop = true; break; } // our source is busy or down, so leave it alone for now
    out[topicKey(topic)] = d.deals.length + d.unconfirmed.length;
  } };
  await Promise.all([work(), work()]);
  return out;
}

export type Shown = DealsResult & { topics: number; allTopics: number; oldest: string | null };
/** What the Deals pages show: everything the scans picked out for these departments, priced and checked again now. */
export async function loadDeals(market: Market, depts: string[], opts: { limit?: number; region?: Region } = {}): Promise<Shown> {
  const inDept = depts.length ? depts : DEPARTMENTS.map((d) => d.slug);
  const scanned = () => db.select().from(t.scans).where(and(eq(t.scans.market, market), inArray(t.scans.department, inDept), sql`${t.scans.scannedAt} > now() - interval '3 days'`));
  let done = await scanned(), problem: string | null = null;
  // Nobody has looked here yet, so look now rather than show an empty page.
  if (!done.length) {
    const first = depts.length === 1 ? departmentBySlug(depts[0])!.topics.slice(0, 2) : ROUND.filter((x) => inDept.includes(x.dept)).slice(0, 3);
    problem = (await mapLimit(first, 4, (x) => scanTopic(market, x, { region: opts.region, background: true, expand: 15 }))).find((r) => r.problem)?.problem ?? null;
    done = await scanned();
  }
  const pick = (kind: "deal" | "used" | "abroad" | "warning", n: number) => db.select({ v: t.finds.variantId, p: t.productVariants.productId }).from(t.finds).innerJoin(t.productVariants, eq(t.productVariants.id, t.finds.variantId))
    .where(and(eq(t.finds.market, market), eq(t.finds.kind, kind), inArray(t.finds.department, inDept), sql`${t.finds.seenAt} > now() - interval '3 days'`)).orderBy(sql`${t.finds.rank} desc, ${t.finds.seenAt} desc`).limit(n);
  const rows = (await Promise.all([pick("deal", 20), pick("used", 5), pick("abroad", 4), pick("warning", 4)])).flat();
  const products = [...new Set(rows.map((r) => r.p))], variantIds = rows.map((r) => r.v);
  const stale = await refreshProducts(products, market, variantIds);
  const cards = await getCards(products, market, { variantIds, region: opts.region?.code });
  const d = await assess(market, cards, { ...opts, problem: cards.length ? null : problem ?? (liveSources().length ? null : "No price source is connected yet.") });
  // Anything that has gone back to its usual price gives up its place.
  const still = new Set([...d.deals, ...d.unconfirmed].map((x) => x.card.variantId)), gone = cards.filter((c) => c.price != null && !still.has(c.variantId)).map((c) => c.variantId);
  if (gone.length) await db.delete(t.finds).where(and(eq(t.finds.market, market), eq(t.finds.kind, "deal"), inArray(t.finds.variantId, gone)));
  const misses = new Map<Miss, number>();
  for (const s of done) for (const [k, n] of Object.entries(s.misses)) misses.set(k as Miss, (misses.get(k as Miss) ?? 0) + n);
  return { ...d, problem: d.problem ?? (stale && !d.deals.length && !d.unconfirmed.length && cards.every((c) => !c.price) && cards.length ? stale : null),
    scanned: done.reduce((n, s) => n + s.products, 0), stores: Math.max(d.stores, ...done.map((s) => s.stores)), misses: [...misses].sort((a, b) => b[1] - a[1]),
    topics: done.length, allTopics: TOPICS.filter((x) => inDept.includes(x.dept)).length, oldest: done.length ? new Date(Math.min(...done.map((s) => s.scannedAt.getTime()))).toISOString() : null };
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
/** Things nobody should be nudged to buy used: skincare, food, medicine, underwear, nappies, bottles, and car seats, whose history can't be seen. */
const NEVER_USED = ["hb", "fb", "aa-1-6", "aa-1-18", "bt-1", "bt-3", "bt-6-1", "bt-9", "bt-10", "bt-11"], NEVER_USED_WORDS = /\b(car seat|si[eè]ge d'auto|cream|cr[eè]me|serum|sunscreen|cleanser|lotion|shampoo|makeup|lipstick|mascara|vitamins?|supplements?|protein|underwear|boxers?|bras?|socks?|helmet|casque)\b/i;
export const fineUsed = (c: Pick<ProductCard, "title" | "category" | "categoryId">) => !["beauty", "grocery"].includes(c.category ?? "") && !(c.categoryId && NEVER_USED.some((x) => within(c.categoryId!, x))) && !NEVER_USED_WORDS.test(c.title);
function usedIn(cards: ProductCard[]): DealsResult["used"] {
  const out: DealsResult["used"] = [];
  for (const card of cards) {
    // One store's price isn't yet the price of a new one.
    if (!fineUsed(card) || card.stores < 2 || !card.best?.price || card.split || (card.best.condition !== "new" && card.best.condition !== "unknown")) continue;
    const o = card.offers.filter((x) => (x.condition === "refurbished" || x.condition === "used") && x.matchType === "exact" && x.freshness === "current" && x.price != null && x.availability !== "out_of_stock" && !x.suspicious && x.seller.origin === "domestic" && x.seller.risk !== "elevated" && x.seller.risk !== "counterfeit").sort((a, b) => a.total! - b.total!)[0];
    const percent = o ? Math.round((1 - o.total! / card.best.total!) * 100) : 0;
    if (o && percent >= 15 && percent <= 70) out.push({ card, offer: o, percent });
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
export async function recheckDeals(limit = 40, ms = 60_000): Promise<{ checked: number; stillGood: number; ended: number }> {
  const due = await db.select().from(t.deals).where(and(inArray(t.deals.status, ["live", "unconfirmed"]), or(sql`${t.deals.verifiedAt} is null`, lt(t.deals.verifiedAt, sql`now() - interval '30 minutes'`)))).orderBy(sql`${t.deals.verifiedAt} asc nulls first`).limit(limit);
  const until = Date.now() + ms;
  let checked = 0, stillGood = 0, ended = 0;
  // In small groups, so one refused request holds up a few deals and not all of them.
  const groups = [...Map.groupBy(due, (d) => d.market as Market)].flatMap(([m, all]) => Array.from({ length: Math.ceil(all.length / 6) }, (_, i) => [m, all.slice(i * 6, i * 6 + 6)] as const));
  for (const [market, group] of groups) {
    if (Date.now() > until) break;
    const vs = await db.select().from(t.productVariants).where(inArray(t.productVariants.id, group.map((g) => g.variantId)));
    const products = [...new Set(vs.map((v) => v.productId))], region = regionOf(market, null);
    if (await refreshProducts(products, market, vs.map((v) => v.id))) continue; // our own source is down, which says nothing about the deal
    const first = await getCards(products, market, { variantIds: vs.map((v) => v.id) }), offers = first.map((c) => c.best).filter((o): o is Offer => !!o);
    await Promise.all([quoteOffers(offers, market, region), checkSellers(offers.map((o) => o.retailer.id))]);
    const cards = await getCards(products, market, { variantIds: vs.map((v) => v.id) });
    checked += group.length;
    for (const d of group) {
      const c = cards.find((x) => x.variantId === d.variantId), v = c && c.best?.retailer.id === d.retailerId ? judgeCard(c, "confirmed") : null, ok = !!v?.ok;
      // One we never could confirm, whose store still won't answer, is where it was. That isn't a deal ending.
      if (d.status === "unconfirmed" && v && !v.ok && v.why === "unchecked") { await db.update(t.deals).set({ verifiedAt: new Date() }).where(eq(t.deals.id, d.id)); continue; }
      const failures = ok ? 0 : d.failures + 1, detail = ok ? "Still good" : !c?.best ? "No longer sold at a current price" : c.best.retailer.id !== d.retailerId ? "Another store is cheaper now" : `No longer passes: ${v && !v.ok ? v.why : "gone"}`;
      await db.update(t.deals).set({ failures, ...(ok ? { status: "live", verifiedAt: new Date() } : failures >= 2 ? { status: "ended" } : {}) }).where(eq(t.deals.id, d.id));
      await db.insert(t.dealChecks).values({ dealId: d.id, source: c?.best?.source ?? "none", method: c?.best?.cart ? "store_cart" : "catalogue", ok, detail });
      if (ok) stillGood++; else if (failures >= 2) ended++;
    }
  }
  return { checked, stillGood, ended };
}

/** Asks the stores behind these products what offers they have, and tries any codes. Slow, so it runs after the page is sent. */
export async function hunt(cards: ProductCard[], market: Market, region: Region, max = 8): Promise<number> {
  const seen = new Set<string>(), list = cards.filter((c) => c.best && hasStoreEndpoint(c.best.source) && c.best.seller.origin === "domestic" && !c.best.suspicious && !seen.has(c.best.retailer.id) && seen.add(c.best.retailer.id)).slice(0, max);
  return gatherOffers(list.map((c) => ({ offer: c.best!, variantId: c.variantId })), market, region);
}

/** Brands the scans found several stores selling, with the kind of product to look under. */
export async function makersIn(market: Market, dept: string, limit = 14): Promise<{ brand: string; words: string }[]> {
  const rows = await db.select({ topic: t.scans.topic, brands: t.scans.brands }).from(t.scans).where(and(eq(t.scans.market, market), eq(t.scans.department, dept)));
  const words = new Map(TOPICS.map((x) => [topicKey(x), x.query])), out = new Map<string, string>();
  for (let i = 0; i < 24; i++) for (const r of rows) if (r.brands[i] && !out.has(r.brands[i]) && words.has(r.topic)) out.set(r.brands[i], words.get(r.topic)!);
  return [...out].slice(0, limit).map(([brand, w]) => ({ brand, words: w }));
}

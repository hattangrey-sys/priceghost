import "server-only";
import { and, desc, eq, gt, inArray, lt, notInArray, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { mapLimit } from "../catalog/ingest";
import type { Offer } from "../catalog/service";
import { askCart, type Shop } from "../deals/quote";
import type { Region } from "../pricing";
import { askStore, readCode, type CartAnswer } from "../sources/store";
import type { Market } from "../sources/types";
import { hasStoreEndpoint, restStore, storeResting } from "../trust/service";
import { levelOf, TEST_FRESH_HOURS, type LevelResult } from "./level";
import { NETWORKS } from "./networks";
import { eligible, type Order, type Usable } from "./optimize";
import { parseStoreAnswer, type ParsedOffer, type Restriction } from "./parse";

export const SOURCES: Record<string, { label: string; kind: "store" | "network" | "cart" | "community"; official: boolean }> = {
  store: { label: "The store's own assistant", kind: "store", official: true },
  cart: { label: "Seen in the store's cart", kind: "cart", official: true },
  impact: { label: "The store, through Impact", kind: "network", official: true },
  awin: { label: "The store, through Awin", kind: "network", official: true },
  community: { label: "Shared by a shopper", kind: "community", official: false },
};
const DISCOVER_HOURS = 12, CODES_PER_STORE = 4;
/** Asked in one go, so each store gets one question every 12 hours at most. */
const QUESTION = "List every current discount code, promotion, free shipping offer, newsletter or first-order discount, student discount and loyalty offer for online shoppers. For each one give the exact code if there is one, the minimum order, what is excluded, who can use it, and when it ends. If there are none, say so.";

async function note(id: string, ok: boolean, detail: string) {
  const row = { id, ...SOURCES[id], lastRunAt: new Date(), lastOk: ok, lastDetail: detail.slice(0, 300) };
  await db.insert(t.couponSources).values(row).onConflictDoUpdate({ target: t.couponSources.id, set: row });
}
const ensureSource = (id: string) => db.insert(t.couponSources).values({ id, ...SOURCES[id] }).onConflictDoNothing();

/** Saves what a source lists now. Offers it no longer lists are withdrawn, not deleted, so their record stays. */
export async function saveOffers(source: string, retailerId: string, market: Market, offers: ParsedOffer[], opts: { withdraw?: boolean; by?: string } = {}): Promise<string[]> {
  await ensureSource(source);
  const now = new Date(), ids: string[] = [];
  await db.transaction(async (tx) => {
    for (const o of offers) {
      const v = { kind: o.kind, code: o.code, title: o.title.slice(0, 200), sourceText: o.sourceText, sourceUrl: o.url ?? null, valueType: o.valueType, value: o.value, startsAt: o.startsAt, endsAt: o.endsAt, seenAt: now, status: o.endsAt && o.endsAt <= now ? "expired" as const : o.startsAt && o.startsAt > now ? "upcoming" as const : "active" as const };
      const [row] = await tx.insert(t.coupons).values({ retailerId, sourceId: source, externalId: o.externalId, market, submittedBy: opts.by, ...v })
        .onConflictDoUpdate({ target: [t.coupons.sourceId, t.coupons.retailerId, t.coupons.externalId, t.coupons.market], set: v }).returning({ id: t.coupons.id });
      ids.push(row.id);
      await tx.delete(t.couponRestrictions).where(eq(t.couponRestrictions.couponId, row.id));
      if (o.restrictions.length) await tx.insert(t.couponRestrictions).values(o.restrictions.map((r) => ({ couponId: row.id, kind: r.kind, text: r.text, amount: r.amount ?? null, values: r.values ?? [] })));
    }
    if (opts.withdraw) await tx.update(t.coupons).set({ status: "withdrawn" })
      .where(and(eq(t.coupons.sourceId, source), eq(t.coupons.retailerId, retailerId), eq(t.coupons.market, market), ids.length ? notInArray(t.coupons.id, ids) : undefined));
  });
  return ids;
}

/** Asks a store what offers it has, unless we did in the past 12 hours. True when something may have changed. */
export async function discoverAt(shop: Shop & { offersCheckedAt: Date | null }, market: Market, opts: { force?: boolean } = {}): Promise<boolean> {
  if (!opts.force && shop.offersCheckedAt && Date.now() - shop.offersCheckedAt.getTime() < DISCOVER_HOURS * 3600e3) return false;
  if (storeResting(shop)) return false;
  // Claimed first, so two visitors at once don't ask twice.
  const [won] = await db.update(t.retailers).set({ offersCheckedAt: new Date() })
    .where(and(eq(t.retailers.id, shop.id), shop.offersCheckedAt ? eq(t.retailers.offersCheckedAt, shop.offersCheckedAt) : sql`${t.retailers.offersCheckedAt} is null`)).returning({ id: t.retailers.id });
  if (!won && !opts.force) return false;
  try {
    const answer = await askStore(shop.host ?? shop.domain, QUESTION, market), offers = answer ? parseStoreAnswer(answer) : [];
    await saveOffers("store", shop.id, market, offers, { withdraw: answer != null });
    await note("store", true, `${shop.domain}: ${offers.length} offers`);
    return true;
  } catch (e) {
    await restStore(shop.id, e);
    await db.update(t.retailers).set({ offersCheckedAt: shop.offersCheckedAt }).where(eq(t.retailers.id, shop.id));
    await note("store", false, `${shop.domain}: ${(e as Error).message}`);
    return false;
  }
}

/** Loads every connected affiliate network's coupon feed. */
export async function importNetworks(market: Market): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const n of NETWORKS) {
    if (!n.ready()) { out[n.id] = "not connected"; continue; }
    try {
      const offers = await n.fetch(market), started = new Date();
      for (const [domain, list] of Map.groupBy(offers, (o) => o.domain)) {
        await db.insert(t.retailers).values({ domain, name: list[0].shop }).onConflictDoNothing();
        const [r] = await db.select({ id: t.retailers.id }).from(t.retailers).where(eq(t.retailers.domain, domain));
        await saveOffers(n.id, r.id, market, list, { withdraw: true });
      }
      await db.update(t.coupons).set({ status: "withdrawn" }).where(and(eq(t.coupons.sourceId, n.id), eq(t.coupons.market, market), lt(t.coupons.seenAt, started)));
      out[n.id] = `${offers.length} offers`; await note(n.id, true, out[n.id]);
    } catch (e) { out[n.id] = (e as Error).message; await note(n.id, false, out[n.id]); }
  }
  return out;
}

/* ───────────── Reading ───────────── */
export type CouponView = Usable & LevelResult & {
  retailerId: string; source: string; sourceLabel: string; sourceText: string; endsAt: string | null; seenAt: string; lastTestedAt: string | null;
  worked: number; failed: number; together: string[];
};
export async function loadCoupons(retailerIds: string[], market: Market, opts: { variantId?: string } = {}): Promise<CouponView[]> {
  if (!retailerIds.length) return [];
  const rows = await db.select({ c: t.coupons, s: t.couponSources }).from(t.coupons).innerJoin(t.couponSources, eq(t.couponSources.id, t.coupons.sourceId))
    .where(and(inArray(t.coupons.retailerId, [...new Set(retailerIds)]), eq(t.coupons.market, market), inArray(t.coupons.status, ["active", "upcoming", "expired", "failed"])));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.c.id);
  const [restr, attempts, reports] = await Promise.all([
    db.select().from(t.couponRestrictions).where(inArray(t.couponRestrictions.couponId, ids)),
    db.select().from(t.couponAttempts).where(and(inArray(t.couponAttempts.couponId, ids), gt(t.couponAttempts.createdAt, sql`now() - interval '60 days'`))).orderBy(desc(t.couponAttempts.createdAt)),
    db.select().from(t.couponReports).where(and(inArray(t.couponReports.couponId, ids), gt(t.couponReports.createdAt, sql`now() - interval '30 days'`))),
  ]);
  const fresh = Date.now() - TEST_FRESH_HOURS * 3600e3;
  return rows.map(({ c, s }) => {
    const all = attempts.filter((a) => a.couponId === c.id), alone = all.filter((a) => !a.withIds.length);
    // The person who shared a code can't also vouch for it.
    const votes = reports.filter((r) => r.couponId === c.id && r.reporter !== `u:${c.submittedBy}`);
    const l = levelOf({ official: s.official, endsAt: c.endsAt, attempts: alone.map((a) => ({ result: a.result, at: a.createdAt, message: a.storeMessage })), reports: votes.map((r) => ({ worked: r.worked, at: r.createdAt, reporter: r.reporter })) });
    // What it did to this product. A code can work in general and still not apply here.
    const here = opts.variantId ? alone.find((a) => a.variantId === opts.variantId && a.result !== "unavailable" && a.createdAt.getTime() > fresh) : undefined;
    return {
      id: c.id, retailerId: c.retailerId, kind: c.kind, code: c.code, title: c.title, valueType: c.valueType, value: c.value, startsAt: c.startsAt,
      restrictions: restr.filter((r) => r.couponId === c.id).map((r): Restriction => ({ kind: r.kind, text: r.text, amount: r.amount ?? undefined, values: r.values })),
      ...l, tested: here?.result === "applied" ? { share: here.share ?? 0 } : null, refusedHere: here && here.result !== "applied" ? here.storeMessage ?? l.note : null,
      source: s.id, sourceLabel: SOURCES[s.id]?.label ?? s.label, sourceText: c.sourceText, endsAt: c.endsAt?.toISOString() ?? null, seenAt: c.seenAt.toISOString(), lastTestedAt: c.lastTestedAt?.toISOString() ?? null,
      worked: votes.filter((r) => r.worked).length, failed: votes.filter((r) => !r.worked).length,
      together: all.filter((a) => a.withIds.length && a.result === "applied" && a.createdAt.getTime() > fresh && a.variantId === opts.variantId).flatMap((a) => a.withIds),
    };
  });
}

/* ───────────── Testing ───────────── */
async function saveAttempt(couponId: string, variantId: string | null, a: CartAnswer, code: string, withIds: string[] = []) {
  const r = readCode(a, code);
  await db.insert(t.couponAttempts).values({ couponId, variantId, method: "store_cart", result: r.result, storeCode: r.storeCode, storeMessage: r.message, share: r.discount != null && a.subtotal ? Math.round((r.discount / a.subtotal) * 10_000) : null, withIds });
  if (!withIds.length && r.result !== "unavailable") {
    const status = r.result === "expired" ? "expired" as const : r.result === "invalid" ? "failed" as const : "active" as const;
    await db.update(t.coupons).set({ lastTestedAt: new Date(), status }).where(eq(t.coupons.id, couponId));
  }
  return r;
}

/**
 * Tries the codes a store or its network published, one at a time, in a real cart for this product, and then together.
 * We never make codes up, never sign in, and never go past the cart.
 */
export async function testCodes(shop: Shop, listingId: string, coupons: CouponView[], order: Order, market: Market, region: Region, opts: { force?: boolean } = {}): Promise<number> {
  const [l] = await db.select().from(t.listings).where(eq(t.listings.id, listingId));
  if (!l || !hasStoreEndpoint(l.source)) return 0;
  const last = await db.select({ id: t.couponAttempts.couponId, at: sql<Date>`max(${t.couponAttempts.createdAt})` }).from(t.couponAttempts)
    .where(and(inArray(t.couponAttempts.couponId, coupons.length ? coupons.map((c) => c.id) : ["00000000-0000-0000-0000-000000000000"]), eq(t.couponAttempts.variantId, l.variantId))).groupBy(t.couponAttempts.couponId);
  const due = coupons.filter((c) => {
    if (!c.code) return false;
    const at = last.find((x) => x.id === c.id)?.at;
    if (opts.force) return true;
    if (at && Date.now() - new Date(at).getTime() < 24 * 3600e3) return false;
    // A dead code gets another chance once a week, in case the store brings it back.
    if (c.level === 5 && c.lastTestedAt && Date.now() - Date.parse(c.lastTestedAt) < 7 * 864e5) return false;
    return eligible({ ...c, level: c.level === 5 && c.endsAt == null ? 4 : c.level, tested: null }, order).applies !== "no";
  }).slice(0, CODES_PER_STORE);
  const good: CouponView[] = [];
  let tried = 0;
  for (const c of due) {
    const a = await askCart(shop, l, market, region, [c.code!]);
    if (!a) break; // the store stopped answering
    tried++;
    if ((await saveAttempt(c.id, l.variantId, a, c.code!)).result === "applied") good.push(c);
  }
  if (good.length >= 2) {
    const a = await askCart(shop, l, market, region, good.map((c) => c.code!));
    const kept = a?.inStock ? good.filter((c) => readCode(a, c.code!).result === "applied") : [];
    if (a) for (const c of good) await saveAttempt(c.id, l.variantId, a, c.code!, (kept.includes(c) ? kept : good).filter((x) => x.id !== c.id).map((x) => x.id));
  }
  return tried;
}

/** Everything about offers at these stores for one product: ask, read, test. Slow the first time, instant after. */
export async function gatherOffers(list: { offer: Offer; variantId: string }[], market: Market, region: Region): Promise<number> {
  const shops = await db.select().from(t.retailers).where(inArray(t.retailers.id, list.length ? list.map((x) => x.offer.retailer.id) : ["00000000-0000-0000-0000-000000000000"]));
  let work = 0;
  await mapLimit(list, 5, async ({ offer: o, variantId }) => {
    const shop = shops.find((s) => s.id === o.retailer.id);
    if (!shop || o.price == null) return;
    if (hasStoreEndpoint(o.source) && (await discoverAt(shop, market))) work++;
    const coupons = await loadCoupons([shop.id], market, { variantId });
    work += await testCodes(shop, o.id, coupons, orderFor(o, market, region), market, region);
  });
  return work;
}
export const orderFor = (o: Offer, market: Market, region: Region): Order => ({
  price: o.price ?? 0, onSale: (!!o.listPrice && o.price != null && o.listPrice > o.price) || !!o.cart?.automatic, automatic: !!o.cart?.automatic, shipping: o.shipping, region: region.code, country: market, title: o.title,
});

/** A code someone shares goes in as "unverified" whatever they say about it. */
export async function shareCode(input: { retailerId: string; market: Market; code: string; about: string; endsAt: Date | null; by: string }): Promise<string> {
  const read = parseStoreAnswer(`Code ${input.code}: ${input.about}`)[0];
  const [id] = await saveOffers("community", input.retailerId, input.market, [{
    externalId: `code:${input.code}`, code: input.code, title: read?.valueType && read.valueType !== "unknown" ? read.title : `Code ${input.code}`, sourceText: input.about, kind: read?.kind ?? "percentage",
    valueType: read?.valueType ?? "unknown", value: read?.value ?? null, startsAt: null, endsAt: input.endsAt ?? read?.endsAt ?? null, restrictions: read?.restrictions ?? [],
  }], { by: input.by });
  return id;
}

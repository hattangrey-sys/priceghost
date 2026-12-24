import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { ingest } from "./catalog/ingest";
import { getCards, refreshProducts } from "./catalog/service";
import { importNetworks } from "./coupons/service";
import { workReports } from "./deals/reports";
import { loadDeals, hunt, recheckDeals, scanNext } from "./deals/service";
import { sendMail } from "./email";
import { env } from "./env";
import { track } from "./events";
import { formatMoney } from "./money";
import { DEFAULT_REGION, regionOf } from "./pricing";
import { PLANS, planFromSubscription } from "./plans";
import { sendPush } from "./push";
import { rateLimit } from "./ratelimit";
import { feedProducts, openFeed } from "./sources/feed";
import { feedConfigs, isFixtureMode, policy } from "./sources/registry";
import type { Market } from "./sources/types";
import { evaluateWatch } from "./watch";

async function record<T extends Record<string, unknown>>(job: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const detail = await fn();
    await db.insert(t.jobRuns).values({ job, ok: true, detail, durationMs: Date.now() - start });
    return detail;
  } catch (e) {
    await db.insert(t.jobRuns).values({ job, ok: false, detail: { error: (e as Error).message }, durationMs: Date.now() - start });
    throw e;
  }
}

export function unsubscribeToken(userId: string) {
  return createHmac("sha256", env.authSecret || "dev").update(`unsub:${userId}`).digest("hex").slice(0, 32);
}
export function checkUnsubscribe(userId: string, token: string) {
  const a = Buffer.from(unsubscribeToken(userId)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * A check counts as due a little early. Free hosting starts a daily job at any minute of its hour, so two runs can be
 * 23 hours apart, and waiting for a full 24 would skip every other day.
 */
const CHECK_EARLY = 0.9;

/** Checks tracked prices that are due and tells people about real drops. */
export const checkWatches = (opts: { limit?: number; force?: boolean } = {}) => record("check-watches", async () => {
  const rows = await db.select({ w: t.watchItems, productId: t.productVariants.productId, title: t.products.title, label: t.productVariants.label, p: t.profiles, s: t.subscriptions, email: t.user.email, verified: t.user.emailVerified })
    .from(t.watchItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.watchItems.variantId)).innerJoin(t.products, eq(t.products.id, t.productVariants.productId))
    .innerJoin(t.profiles, eq(t.profiles.userId, t.watchItems.userId)).innerJoin(t.user, eq(t.user.id, t.watchItems.userId)).leftJoin(t.subscriptions, eq(t.subscriptions.userId, t.watchItems.userId))
    .where(opts.force ? undefined : or(isNull(t.watchItems.lastCheckedAt), lt(t.watchItems.lastCheckedAt, sql`now() - interval '5 hours'`)))
    .orderBy(sql`${t.watchItems.lastCheckedAt} asc nulls first`).limit(opts.limit ?? 400);
  const due = rows.filter((r) => opts.force || !r.w.lastCheckedAt || Date.now() - r.w.lastCheckedAt.getTime() >= PLANS[planFromSubscription(r.s ?? undefined)].checkHours * 3600e3 * CHECK_EARLY);
  let checked = 0, alerts = 0, unavailable = 0, failed = 0;

  for (const [market, group] of Map.groupBy(due, (r) => r.w.market as Market)) {
    const productIds = [...new Set(group.map((g) => g.productId))];
    for (let i = 0; i < productIds.length; i += 50) {
      const chunk = productIds.slice(i, i + 50);
      const inChunk = group.filter((g) => chunk.includes(g.productId));
      // On a source failure we leave lastCheckedAt alone so the next run retries.
      if (await refreshProducts(chunk, market, inChunk.map((g) => g.w.variantId))) { failed += inChunk.length; continue; }
      for (const g of inChunk) {
        const [card] = await getCards([g.productId], market, { variantIds: [g.w.variantId], includeUsed: g.p.includeUsed });
        const price = card?.variantId === g.w.variantId ? card.price : null;
        checked++;
        if (price == null) {
          unavailable++;
          await db.update(t.watchItems).set({ lastCheckedAt: new Date(), lastCheckStatus: "unavailable" }).where(eq(t.watchItems.id, g.w.id));
          continue;
        }
        const d = evaluateWatch(g.w, price);
        const set = { lastCheckedAt: new Date(), lastCheckStatus: "ok", ...(d.notify ? { lastNotifiedPrice: price } : d.reset ? { lastNotifiedPrice: null } : {}) };
        // Compare-and-set, so two overlapping runs cannot both send the same alert.
        const [won] = await db.update(t.watchItems).set(set)
          .where(and(eq(t.watchItems.id, g.w.id), g.w.lastNotifiedPrice == null ? isNull(t.watchItems.lastNotifiedPrice) : eq(t.watchItems.lastNotifiedPrice, g.w.lastNotifiedPrice)))
          .returning({ id: t.watchItems.id });
        if (!won || !d.notify) continue;
        alerts++;
        await deliver(g, price, d.kind, card!.retailer ?? "a store", card!.split || (card!.score.status === "scored" && card!.score.tooLow));
      }
    }
  }
  return { due: due.length, checked, alerts, unavailable, failed };
});

async function deliver(g: { w: typeof t.watchItems.$inferSelect; productId: string; title: string; label: string; p: typeof t.profiles.$inferSelect; email: string; verified: boolean }, price: number, kind: "target" | "drop", store: string, unusual: boolean) {
  const money = (n: number) => formatMoney(n, g.w.currency);
  const name = g.label === "Standard" ? g.title : `${g.title} (${g.label})`;
  const from = g.w.savedPrice && g.w.savedPrice > price ? g.w.savedPrice : null;
  const title = kind === "target" ? `Your price is here: ${money(price)}` : `Price drop: now ${money(price)}`;
  const body = `${name} is ${money(price)} at ${store}${from ? `, down from ${money(from)} when you saved it` : ""}.${unusual ? " That's far less than other stores ask, so check the seller before you buy." : ""}`;
  const [n] = await db.insert(t.notifications).values({ userId: g.w.userId, kind: `price_${kind}`, title, body, href: `/p/${g.productId}?v=${g.w.variantId}&from=alert`, data: { from: from ?? undefined, to: price, currency: g.w.currency } }).returning({ id: t.notifications.id });
  track("alert_sent", { kind });
  const href = `${env.appUrl}/p/${g.productId}?v=${g.w.variantId}&from=alert`;
  if (g.p.emailAlerts && g.verified && await sendMail({ to: g.email, subject: title, heading: title, body: [body, "Prices can change quickly, so confirm it at the store before you pay."], button: { label: "See the price", href }, footer: "You're getting this because you track this product.", unsubscribe: `${env.appUrl}/api/unsubscribe?u=${g.w.userId}&t=${unsubscribeToken(g.w.userId)}` }))
    await db.update(t.notifications).set({ emailedAt: new Date() }).where(eq(t.notifications.id, n.id));
  if (g.p.pushAlerts) await sendPush(g.w.userId, { title, body, href: `/p/${g.productId}?v=${g.w.variantId}&from=alert` });
}

/** Loads every configured affiliate feed. */
export const importFeeds = () => record("import-feeds", async () => {
  const out: Record<string, unknown> = {};
  for (const cfg of feedConfigs()) {
    let n = 0, batch = [];
    try {
      for await (const p of feedProducts(cfg, await openFeed(cfg))) {
        batch.push(p);
        if (batch.length >= 200) { await ingest(`feed:${cfg.id}`, cfg.market, batch); n += batch.length; batch = []; }
      }
      if (batch.length) { await ingest(`feed:${cfg.id}`, cfg.market, batch); n += batch.length; }
      out[cfg.id] = n;
    } catch (e) { out[cfg.id] = `failed after ${n}: ${(e as Error).message}`; }
  }
  return out;
});

/**
 * Drops data we no longer have the right to hold. Prices lapse first, then the
 * listing. Products someone saved keep their name so the watchlist stays readable.
 */
export const purge = () => record("purge", async () => {
  // What a cart said is a price too, so it goes at the same time.
  const old = sql`now() - interval '10 minutes'`;
  await db.delete(t.cartQuotes).where(lt(t.cartQuotes.checkedAt, old));
  await db.delete(t.finalPrices).where(lt(t.finalPrices.createdAt, old));
  const sources = (await db.selectDistinct({ s: t.listings.source }).from(t.listings)).map((r) => r.s);
  let prices = 0, removed = 0;
  for (const s of sources) {
    const p = policy(s);
    prices += (await db.update(t.listings).set({ price: null, listPrice: null, shipping: null, availability: "unknown" })
      .where(and(eq(t.listings.source, s), sql`${t.listings.price} is not null`, lt(t.listings.verifiedAt, new Date(Date.now() - p.priceTtlMinutes * 60e3)))).returning({ id: t.listings.id })).length;
    removed += (await db.delete(t.listings).where(and(eq(t.listings.source, s), lt(t.listings.verifiedAt, new Date(Date.now() - p.metaTtlHours * 3600e3)))).returning({ id: t.listings.id })).length;
  }
  const keep = sql`(exists (select 1 from watch_items w join product_variants v on v.id = w.variant_id where v.product_id = products.id)
    or exists (select 1 from ghost_list_items g join product_variants v on v.id = g.variant_id where v.product_id = products.id)
    or exists (select 1 from shopper_reports r join product_variants v on v.id = r.variant_id where v.product_id = products.id)
    or exists (select 1 from price_observations o join product_variants v on v.id = o.variant_id where v.product_id = products.id))`;
  const noListings = sql`not exists (select 1 from listings l join product_variants v on v.id = l.variant_id where v.product_id = products.id)`;
  const products = (await db.delete(t.products).where(and(noListings, sql`not ${keep}`, lt(t.products.updatedAt, sql`now() - interval '1 day'`))).returning({ id: t.products.id })).length;
  await db.update(t.products).set({ description: null, imageUrl: null, specs: [], features: [], ratingValue: null, ratingCount: null }).where(and(noListings, keep));
  await db.delete(t.searchCache).where(lt(t.searchCache.expiresAt, new Date()));
  await db.delete(t.retailerFlags).where(lt(t.retailerFlags.seenAt, sql`now() - interval '90 days'`));
  await db.update(t.coupons).set({ status: "expired" }).where(and(inArray(t.coupons.status, ["active", "upcoming"]), lt(t.coupons.endsAt, new Date())));
  await db.update(t.coupons).set({ status: "active" }).where(and(eq(t.coupons.status, "upcoming"), lt(t.coupons.startsAt, new Date())));
  await db.delete(t.couponAttempts).where(lt(t.couponAttempts.createdAt, sql`now() - interval '90 days'`));
  await db.delete(t.couponReports).where(lt(t.couponReports.createdAt, sql`now() - interval '90 days'`));
  await db.delete(t.dealChecks).where(lt(t.dealChecks.createdAt, sql`now() - interval '90 days'`));
  await db.delete(t.dealReports).where(lt(t.dealReports.createdAt, sql`now() - interval '180 days'`));
  await db.delete(t.finds).where(lt(t.finds.seenAt, sql`now() - interval '3 days'`));
  await db.delete(t.rateLimits).where(lt(t.rateLimits.resetAt, new Date()));
  await db.delete(t.searchHistory).where(lt(t.searchHistory.createdAt, sql`now() - interval '180 days'`));
  await db.delete(t.events).where(lt(t.events.createdAt, sql`now() - interval '400 days'`));
  await db.delete(t.notifications).where(lt(t.notifications.createdAt, sql`now() - interval '180 days'`));
  await db.delete(t.jobRuns).where(lt(t.jobRuns.createdAt, sql`now() - interval '60 days'`));
  return { pricesExpired: prices, listingsRemoved: removed, productsRemoved: products };
});

/** Loads affiliate coupon feeds, looks again at deals and codes we've shown, works through reports, then looks for new deals. */
export const checkDeals = (opts: { ms?: number; dept?: string } = {}) => record("check-deals", async () => {
  const networks = await importNetworks("CA"), reports = await workReports(), rechecked = await recheckDeals();
  const region = regionOf("CA", DEFAULT_REGION.CA), found = await scanNext("CA", { max: 80, ms: opts.ms ?? 120_000, dept: opts.dept, region });
  const top = await loadDeals("CA", [], { region }), codes = await hunt([...top.deals, ...top.unconfirmed].map((d) => d.card), "CA", region, 6);
  return { networks, reports, rechecked, found, codes };
});

/**
 * Clears expired prices at most once an hour, set off by visits. Sources limit how long we keep a price, and free
 * hosting only runs the scheduled clean-up daily. Expired prices are never shown either way.
 */
export async function purgeIfDue(): Promise<boolean> {
  try {
    if (!(await rateLimit("purge", 1, 3600)).ok) return false;
    await purge();
    return true;
  } catch (e) { console.error("[cron:purge]", e); return false; }
}

/**
 * Work set off by visits. Render's free plan has no scheduled jobs and sleeps when nobody is there, so watched prices are
 * looked at when someone visits. Hosts with a scheduler leave that to it.
 */
export async function housekeeping(): Promise<void> {
  await purgeIfDue();
  try { if (process.env.RENDER && (await rateLimit("check-watches", 1, 3600)).ok) await checkWatches(); }
  catch (e) { console.error("[cron:check-watches]", e); }
  try { if (process.env.RENDER && (await rateLimit("recheck", 1, 3600)).ok) { await workReports(5); await recheckDeals(12); } }
  catch (e) { console.error("[recheck]", e); }
  // One topic per visit, at most every half minute, walks through every department in a day or two of ordinary use.
  try { if (!isFixtureMode() && (await rateLimit("scan", 1, 30)).ok) await scanNext("CA", { max: 1 }); }
  catch (e) { console.error("[scan]", e); }
}

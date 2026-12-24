import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import type { ReportKind } from "@/db/schema";
import { getProduct, refreshProducts } from "../catalog/service";
import { loadCoupons, orderFor, testCodes } from "../coupons/service";
import { formatMoney } from "../money";
import { DEFAULT_REGION, regionOf } from "../pricing";
import type { Market } from "../sources/types";
import { checkSellers } from "../trust/service";
import { quoteOffers } from "./quote";

type Outcome = { status: "confirmed" | "not_confirmed" | "needs_review"; outcome: string };
/**
 * Looks into a report by checking again at the source. A report never proves anything by itself: it moves the check to
 * the front of the queue, and only what we find changes what the page says.
 */
export async function investigate(id: string): Promise<Outcome | null> {
  const [r] = await db.select().from(t.dealReports).where(eq(t.dealReports.id, id));
  if (!r || r.status !== "open") return null;
  const done = async (o: Outcome) => { await db.update(t.dealReports).set({ ...o, checkedAt: new Date() }).where(eq(t.dealReports.id, id)); return o; };
  const market = r.market as Market, region = regionOf(market, DEFAULT_REGION[market]);
  const [l] = r.listingId ? await db.select().from(t.listings).where(eq(t.listings.id, r.listingId)) : [];
  const variantId = r.variantId ?? l?.variantId, [v] = variantId ? await db.select().from(t.productVariants).where(eq(t.productVariants.id, variantId)) : [];
  const find = async () => (v ? (await getProduct(v.productId, market, { variantId: v.id }))?.variant.offers.find((o) => (l ? o.id === l.id : o.retailer.id === r.retailerId)) : undefined);

  if (r.kind === "coupon_expired" || r.kind === "coupon_failed") {
    const o = await find(), shop = r.retailerId ? (await db.select().from(t.retailers).where(eq(t.retailers.id, r.retailerId)))[0] : undefined;
    const c = r.couponId && r.retailerId ? (await loadCoupons([r.retailerId], market, { variantId: v?.id })).find((x) => x.id === r.couponId) : undefined;
    if (!c || !shop) return done({ status: "needs_review", outcome: "The offer is no longer listed" });
    const tried = o && c.code ? await testCodes(shop, o.id, [c], { ...orderFor(o, market, region) }, market, region, { force: true }) : 0;
    if (!tried) return done({ status: "needs_review", outcome: "We couldn't try it in the store's cart, so reports decide its status for now" });
    const after = (await loadCoupons([r.retailerId!], market, { variantId: v?.id })).find((x) => x.id === r.couponId);
    return done(after?.level === 5 || after?.refusedHere ? { status: "confirmed", outcome: `We tried it and the store refused it: ${after.refusedHere ?? after.note}` } : { status: "not_confirmed", outcome: "We tried it again and it worked" });
  }
  if (r.kind === "suspicious_seller") {
    if (r.retailerId) await checkSellers([r.retailerId], { force: true });
    return done({ status: "needs_review", outcome: "We looked up the seller again. A person has to judge this one" });
  }
  if (r.kind === "wrong_version") return done({ status: "needs_review", outcome: "A person has to compare the listing with the product" });
  if (!v || !l) return done({ status: "needs_review", outcome: "The listing is gone" });

  const was = { price: l.price, shipping: l.shipping };
  await refreshProducts([v.productId], market, [v.id]);
  const seen = await find();
  if (seen) await quoteOffers([seen], market, region, { force: true });
  const now = await find(), money = (n: number) => formatMoney(n, l.currency);
  if (r.kind === "unavailable") return done(!now || now.availability === "out_of_stock" ? { status: "confirmed", outcome: "The store says it's sold out" } : now.cart ? { status: "not_confirmed", outcome: "It went into the store's cart, so it's in stock" } : { status: "needs_review", outcome: "We couldn't check the store's cart" });
  if (r.kind === "misleading_discount") return done(now?.claim?.verdict === "inflated" ? { status: "confirmed", outcome: now.claim.reason } : { status: now?.claim?.verdict === "supported" ? "not_confirmed" : "needs_review", outcome: now?.claim?.reason ?? "The store no longer claims a discount" });
  if (!now?.cart) return done({ status: "needs_review", outcome: "We couldn't check the store's cart" });
  if (r.kind === "wrong_price") return done(was.price != null && now.price !== was.price ? { status: "confirmed", outcome: `Corrected from ${money(was.price)} to ${money(now.price!)}` } : { status: "not_confirmed", outcome: "The store's cart shows the same price" });
  return done(now.shipping !== was.shipping ? { status: "confirmed", outcome: now.shipping == null ? "The store doesn't say what delivery costs" : `Delivery is ${money(now.shipping)} to ${region.name}` } : { status: "not_confirmed", outcome: "The store's cart shows the same delivery cost" });
}

export async function openReport(x: { kind: ReportKind; variantId?: string; retailerId?: string; listingId?: string; couponId?: string; market: Market; reporter: string; note?: string }): Promise<string> {
  const [r] = await db.insert(t.dealReports).values({ ...x, note: x.note?.slice(0, 400) || null }).returning({ id: t.dealReports.id });
  return r.id;
}
export async function workReports(limit = 20): Promise<number> {
  const open = await db.select({ id: t.dealReports.id }).from(t.dealReports).where(and(eq(t.dealReports.status, "open"), sql`${t.dealReports.createdAt} < now() - interval '1 minute'`)).orderBy(asc(t.dealReports.createdAt)).limit(limit);
  for (const { id } of open) await investigate(id).catch((e) => console.error("[report]", e));
  return open.length;
}

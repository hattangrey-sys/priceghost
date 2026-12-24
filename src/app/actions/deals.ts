"use server";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { REPORT_KINDS } from "@/db/schema";
import { act, fail, Id, type Result } from "@/lib/action";
import { getProduct } from "@/lib/catalog/service";
import { loadCoupons, orderFor, shareCode, testCodes } from "@/lib/coupons/service";
import { investigate, openReport } from "@/lib/deals/reports";
import { REGIONS } from "@/lib/pricing";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getRegion, getViewer } from "@/lib/session";

export async function setRegion(code: string): Promise<Result> {
  const market = await getMarket();
  if (!REGIONS[market].some((r) => r.code === code)) return fail("Pick a province from the list.");
  (await cookies()).set("pg_region", code, { path: "/", maxAge: 31536000, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  revalidatePath("/", "layout");
  return { ok: true };
}

const Report = z.object({ kind: z.enum(REPORT_KINDS), variantId: Id.optional(), listingId: Id.optional(), couponId: Id.optional(), note: z.string().trim().max(400).optional() });
/** Open to everyone, because the people who hit a bad price are often not signed in. */
export async function reportProblem(input: unknown): Promise<Result> {
  const p = Report.safeParse(input);
  if (!p.success) return fail("Pick what's wrong.");
  const v = await getViewer(), who = await callerKey(v?.id);
  if (!(await rateLimit(`report:${who}`, 10, 3600)).ok) return fail("That's a lot of reports. Try again in an hour.");
  try {
    const d = p.data, [l] = d.listingId ? await db.select({ r: t.listings.retailerId, v: t.listings.variantId }).from(t.listings).where(eq(t.listings.id, d.listingId)) : [];
    const [c] = d.couponId ? await db.select({ r: t.coupons.retailerId }).from(t.coupons).where(eq(t.coupons.id, d.couponId)) : [];
    if (!l && !c) return fail("That listing has changed. Reload the page and try again.");
    const id = await openReport({ kind: d.kind, variantId: d.variantId ?? l?.v, retailerId: c?.r ?? l?.r, listingId: d.listingId, couponId: d.couponId, market: await getMarket(), reporter: who, note: d.note });
    after(() => investigate(id).catch((e) => console.error("[report]", e)));
    return { ok: true };
  } catch (e) { console.error("[action]", e); return fail("That didn't send. Try again."); }
}

const Vote = z.object({ couponId: Id, worked: z.boolean(), variantId: Id.optional(), listingId: Id.optional() });
export async function voteCoupon(input: unknown): Promise<Result> {
  const p = Vote.safeParse(input);
  if (!p.success) return fail("That didn't save. Try again.");
  const v = await getViewer(), who = await callerKey(v?.id), d = p.data;
  if (!(await rateLimit(`vote:${who}`, 20, 3600)).ok) return fail("That's a lot of votes. Try again in an hour.");
  try {
    const [c] = await db.select({ r: t.coupons.retailerId }).from(t.coupons).where(eq(t.coupons.id, d.couponId));
    if (!c) return fail("That code is gone.");
    const row = { couponId: d.couponId, reporter: who, worked: d.worked, day: new Date().toISOString().slice(0, 10) };
    await db.insert(t.couponReports).values(row).onConflictDoUpdate({ target: [t.couponReports.couponId, t.couponReports.reporter, t.couponReports.day], set: { worked: d.worked, createdAt: new Date() } });
    if (!d.worked) {
      const id = await openReport({ kind: "coupon_failed", variantId: d.variantId, listingId: d.listingId, retailerId: c.r, couponId: d.couponId, market: await getMarket(), reporter: who });
      after(() => investigate(id).catch((e) => console.error("[report]", e)));
    }
    return { ok: true };
  } catch (e) { console.error("[action]", e); return fail("That didn't save. Try again."); }
}

const Share = z.object({
  listingId: Id, code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,23}$/, "Codes are 3 to 24 letters and numbers"),
  about: z.string().trim().min(5, "Say what it does, like \u201c10% off orders over $50\u201d").max(300), ends: z.union([z.literal(""), z.iso.date()]).optional(),
});
export const shareCoupon = async (input: unknown) => act<typeof Share, { note: string }>(Share, input, async (v, d) => {
  // A small daily limit, so this can't be used to guess a store's codes.
  if (!(await rateLimit(`share:${v.id}`, 3, 86400)).ok) return fail("You can share 3 codes a day.");
  const market = await getMarket(), region = await getRegion();
  const [x] = await db.select({ l: t.listings, r: t.retailers, p: t.productVariants.productId }).from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId)).innerJoin(t.productVariants, eq(t.productVariants.id, t.listings.variantId)).where(and(eq(t.listings.id, d.listingId), eq(t.listings.market, market)));
  if (!x) return fail("That listing has changed. Reload the page and try again.");
  const id = await shareCode({ retailerId: x.r.id, market, code: d.code, about: d.about, endsAt: d.ends ? new Date(`${d.ends}T23:59:59-05:00`) : null, by: v.id });
  const o = (await getProduct(x.p, market, { variantId: x.l.variantId, region: region.code }))?.variant.offers.find((o) => o.id === d.listingId);
  const mine = (await loadCoupons([x.r.id], market, { variantId: x.l.variantId })).filter((c) => c.id === id);
  const tried = o ? await testCodes(x.r, o.id, mine, orderFor(o, market, region), market, region, { force: true }) : 0;
  const now = (await loadCoupons([x.r.id], market, { variantId: x.l.variantId })).find((c) => c.id === id);
  revalidatePath(`/p/${x.p}`);
  return { ok: true, note: !tried ? "Added as unverified. We couldn't try it in the store's cart" : now?.level === 2 ? "It works. We tried it in the store's cart" : now?.level === 5 ? "The store's cart didn't accept it, so it's marked as not working" : "Added. The store's cart didn't take anything off this product" };
});

/** For reports only a person can judge. Confirming "different version" takes the listing out of the comparison for good. */
export const resolveReport = async (input: unknown) => act(z.object({ id: Id, confirmed: z.boolean() }), input, async (v, d) => {
  if (!v.isAdmin) return fail("Only the owner can do that.");
  await db.update(t.dealReports).set({ status: d.confirmed ? "confirmed" : "not_confirmed", outcome: d.confirmed ? "Confirmed by the owner" : "Dismissed by the owner", checkedAt: new Date() }).where(and(eq(t.dealReports.id, d.id), inArray(t.dealReports.status, ["open", "needs_review"])));
  revalidatePath("/admin");
  return { ok: true };
});

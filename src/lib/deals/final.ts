import "server-only";
import { db, schema as t } from "@/db";
import type { CartLine } from "@/db/schema";
import type { Offer } from "../catalog/service";
import { optimize, rankStores, type Optimized } from "../coupons/optimize";
import { gatherOffers, loadCoupons, orderFor, type CouponView } from "../coupons/service";
import { estimateTax, type Region } from "../pricing";
import type { Market } from "../sources/types";
import { checkSellers } from "../trust/service";
import { quoteOffers } from "./quote";

export type StorePlan = { offer: Offer; plan: Optimized["sure"]; result: Optimized; lines: CartLine[]; /** Before tax. */ total: number; tax: number | null; withTax: number | null; coupons: CouponView[]; checked: boolean };

/** The offers worth asking stores about: new, exact, current, one per store, without warning signs, cheapest first. */
export const shortlist = (offers: Offer[], n = 5): Offer[] => {
  const ok = offers.filter((o) => o.price != null && o.freshness === "current" && o.matchType === "exact" && (o.condition === "new" || o.condition === "unknown") && o.availability !== "out_of_stock" && !o.suspicious && o.seller.risk !== "elevated" && o.seller.risk !== "counterfeit");
  const local = ok.filter((o) => o.seller.origin !== "international"), seen = new Set<string>();
  return [...(local.length ? local : ok)].sort((a, b) => a.price! - b.price!).filter((o) => !seen.has(o.retailer.id) && seen.add(o.retailer.id)).slice(0, n);
};

/** Gives slow stores a limit. What they answer later is still saved for the next visit. */
const within = <T,>(p: Promise<T>, ms: number, late: T): Promise<T> => Promise.race([p.catch((e) => { console.error("[deals]", e); return late; }), new Promise<T>((r) => setTimeout(() => r(late), ms).unref?.())]);

/** Checks the cheapest stores' carts, sellers and offers. True when that changed anything the page shows. */
export async function checkStores(offers: Offer[], variantId: string, market: Market, region: Region, opts: { ms?: number } = {}): Promise<boolean> {
  const list = shortlist(offers);
  // A cheaper store that isn't on the shortlist still deserves an answer to "why not that one?".
  const others = offers.filter((o) => o.price != null && o.freshness === "current" && o.matchType === "exact" && !o.suspicious && !list.includes(o)).slice(0, 5), all = [...list, ...others], before = all.filter((o) => !o.seller.checked).length;
  if (!all.length) return false;
  const [quoted] = await within(Promise.all([quoteOffers(list, market, region), checkSellers(all.map((o) => o.retailer.id))]), opts.ms ?? 12_000, [0, undefined] as [number, void]);
  return quoted > 0 || before > 0;
}
export const checkCoupons = (offers: Offer[], variantId: string, market: Market, region: Region, ms = 25_000) =>
  within(gatherOffers(shortlist(offers).map((offer) => ({ offer, variantId })), market, region), ms, 0);

/** The lowest sure price at each store, best first, with every line of the sum. */
export async function finalPrices(offers: Offer[], variantId: string, market: Market, region: Region): Promise<StorePlan[]> {
  const list = shortlist(offers);
  const coupons = await loadCoupons(list.map((o) => o.retailer.id), market, { variantId });
  const plans = rankStores(list.map((o): StorePlan => {
    const mine = coupons.filter((c) => c.retailerId === o.retailer.id), together = mine.flatMap((c) => c.together.map((x): [string, string] => [c.id, x]));
    const result = optimize(mine, { ...orderFor(o, market, region), together }), p = result.sure, total = p.subtotal + (p.shipping ?? 0), tax = estimateTax(market, region, total);
    const lines: CartLine[] = [...(o.cart?.automatic ? [{ kind: "item" as const, label: "Price", amount: o.price! + o.cart.automatic }, { kind: "discount" as const, label: o.cart.automaticTitles[0] ?? "Store promotion", amount: -o.cart.automatic, note: "Comes off by itself" }] : []), ...p.lines.slice(o.cart?.automatic ? 1 : 0)];
    return { offer: o, plan: p, result, lines, total, tax, withTax: tax == null ? null : total + tax, coupons: mine, checked: !!o.cart };
  }));
  if (plans.length) await Promise.all(plans.map((x) => {
    const row = { listingId: x.offer.id, region: region.code, lines: x.lines, total: x.total, couponIds: x.plan.offers.map((c) => c.id), createdAt: new Date() };
    return db.insert(t.finalPrices).values(row).onConflictDoUpdate({ target: [t.finalPrices.listingId, t.finalPrices.region], set: row }).catch(() => {}); // the listing can be purged mid-request
  }));
  return plans;
}

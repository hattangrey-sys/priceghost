import type { HistoryStats } from "./stats";

/**
 * Ghost Verify: is the "was" price believable?
 * Independent tests, each of which can stay silent when it lacks evidence:
 *   1. Did we ever see the product near the claimed regular price?
 *   2. Do other stores state the same regular price, with someone still charging it?
 *   3. Do other stores sell it near that price today?
 * This is a consumer signal, not a legal finding about any retailer.
 */
export type ClaimVerdict = "supported" | "inflated" | "unverified";
export type ClaimCheck = { verdict: ClaimVerdict; claimedPercent: number; realPercent: number | null; reason: string };

export function verifyClaim(input: { price: number; listPrice: number | null; history: HistoryStats | null; otherPrices: number[]; regular?: RegularPrice | null; money: (n: number) => string }): ClaimCheck | null {
  const { price, listPrice, history, otherPrices, regular, money } = input;
  if (!listPrice || listPrice <= price) return null;
  const claimedPercent = Math.round(((listPrice - price) / listPrice) * 100);
  if (claimedPercent < 5) return null;
  const others = [...otherPrices].sort((a, b) => a - b);
  const marketMid = others.length >= 3 ? others[Math.floor(others.length / 2)] : null;
  const enoughHistory = history && history.days >= 14 && history.spanDays >= 28;

  if (enoughHistory) {
    // The best price each day says little about a regular price, so use the highest price at any store, today's included.
    const seen = Math.max(history.topSeen, ...others);
    const real = Math.max(0, Math.round(((history.median - price) / history.median) * 100));
    if (seen >= listPrice * 0.95)
      return { verdict: "supported", claimedPercent, realPercent: real, reason: `We've seen this sell for ${money(seen)}, so the ${money(listPrice)} regular price is believable.` };
    if (seen < listPrice * 0.9)
      return { verdict: "inflated", claimedPercent, realPercent: real, reason: `The highest price we've seen at any store is ${money(seen)}. Against its usual price, the real saving is about ${real}%.` };
    return { verdict: "unverified", claimedPercent, realPercent: null, reason: `The highest price we've seen is ${money(seen)}, a little under the claimed ${money(listPrice)}.` };
  }
  if (regular && Math.abs(listPrice - regular.price) <= regular.price * 0.03)
    return { verdict: "supported", claimedPercent, realPercent: claimedPercent, reason: `${regular.listedBy} stores give the same regular price, and ${regular.chargedBy === 1 ? "one still charges" : `${regular.chargedBy} still charge`} it.` };
  if (marketMid != null) {
    const real = Math.max(0, Math.round(((marketMid - price) / marketMid) * 100));
    if (marketMid >= listPrice * 0.92)
      return { verdict: "supported", claimedPercent, realPercent: real, reason: `Other stores charge around ${money(marketMid)}, close to the claimed ${money(listPrice)}.` };
    if (others.at(-1)! < listPrice * 0.9)
      return { verdict: "inflated", claimedPercent, realPercent: real, reason: `None of the ${others.length} other stores we checked charges near ${money(listPrice)}. The typical price is ${money(marketMid)}.` };
  }
  return { verdict: "unverified", claimedPercent, realPercent: null, reason: "We don't have enough history or other stores to check this claim yet." };
}

/**
 * A regular price we can stand behind without price history: at least three separate stores state it, and at
 * least one is still charging it today. One store's "was" price is only that store's word.
 */
export type RegularPrice = { price: number; listedBy: number; chargedBy: number };
export function findRegular(stores: { price: number; listPrice: number | null }[]): RegularPrice | null {
  const stated = stores.map((s) => ({ regular: s.listPrice && s.listPrice > s.price ? s.listPrice : s.price, price: s.price }));
  let best: RegularPrice | null = null;
  for (const { regular: r } of stated) {
    const group = stated.filter((s) => Math.abs(s.regular - r) <= r * 0.03).map((s) => s.regular).sort((a, b) => a - b);
    const mid = group[Math.floor(group.length / 2)], charged = stores.filter((s) => Math.abs(s.price - mid) <= mid * 0.02).length;
    if (group.length < 3 || !charged) continue;
    // The most widely stated price wins, and the lower one on a tie, so the saving is never overstated.
    if (!best || group.length > best.listedBy || (group.length === best.listedBy && mid < best.price)) best = { price: mid, listedBy: group.length, chargedBy: charged };
  }
  return best;
}

/**
 * Do the stores disagree so much that they can't all be selling the same thing honestly?
 * Seen live: a ring of look-alike shops listing a $670 set for $190, enough of them to look like the market,
 * and the reverse, two resellers asking $218 for an $85 controller.
 *   "outliers": most stores agree on a higher price, so the low ones are set aside.
 *   "split": neither side is clearly right, so nothing gets called a deal.
 */
export type PriceGroups = { kind: "outliers" | "split"; low: { stores: number; from: number }; high: { stores: number; from: number } };
export function priceGroups(storePrices: number[]): PriceGroups | null {
  const s = [...storePrices].sort((a, b) => a - b), n = s.length;
  if (n < 3) return null;
  for (let k = n - 1; k >= 1; k--) {
    const above = n - k;
    // One dear store on its own is common, so it takes a wider gap to matter.
    if (s[k] / s[k - 1] < (above === 1 ? 1.8 : 1.5)) continue;
    // Fake shops can outnumber real ones, so a smaller high group still counts when the low one is under 40% of it.
    const agreed = above >= 3 && (above >= k || (above * 2 >= k && s[0] < s[k] * 0.4));
    return { kind: agreed ? "outliers" : "split", low: { stores: k, from: s[0] }, high: { stores: above, from: s[k] } };
  }
  return null;
}
/**
 * Which stores to set aside for a price that doesn't add up. Stores that ship from the shopper's country are judged
 * against each other when there are enough of them, because prices from abroad say little about what's normal here.
 * A store whose own regular price matches the proven one is on sale, not suspect.
 */
export function setAside(stores: { id: string; price: number; home: boolean; onSale?: boolean }[]): { low: Set<string>; split: PriceGroups | null } {
  const homeOnly = stores.filter((s) => s.home), low = new Set<string>();
  const all = priceGroups(stores.map((s) => s.price)), own = homeOnly.length >= 3 ? priceGroups(homeOnly.map((s) => s.price)) : all;
  const under = (g: PriceGroups | null, l: typeof stores) => (g ? l.filter((s) => s.price < g.high.from && !s.onSale) : []);
  if (all?.kind === "outliers") for (const s of under(all, stores)) if (!(s.home && homeOnly.length >= 3)) low.add(s.id);
  if (own?.kind === "outliers") for (const s of under(own, homeOnly.length >= 3 ? homeOnly : stores)) low.add(s.id);
  return { low, split: own?.kind === "split" && under(own, homeOnly.length >= 3 ? homeOnly : stores).length ? own : null };
}
export function explainSplit(g: PriceGroups, money: (n: number) => string): string {
  const stores = (x: number) => (x === 1 ? "One store asks" : `${x} stores ask`);
  return `${stores(g.low.stores)} from ${money(g.low.from)}, while ${g.high.stores === 1 ? "one asks" : `${g.high.stores} ask`} ${money(g.high.from)} or more. Stores this far apart can mean a fake shop, a copy, or an overpriced reseller, so we won't call this a deal. Check the seller before you buy.`;
}

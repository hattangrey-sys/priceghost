import type { HistoryStats } from "./stats";

/**
 * Ghost Verify: is the "was" price believable?
 * Two independent tests, each of which can stay silent when it lacks evidence:
 *   1. Did we ever see the product near the claimed regular price?
 *   2. Do other stores sell it near that price today?
 * This is a consumer signal, not a legal finding about any retailer.
 */
export type ClaimVerdict = "supported" | "inflated" | "unverified";
export type ClaimCheck = { verdict: ClaimVerdict; claimedPercent: number; realPercent: number | null; reason: string };

export function verifyClaim(input: { price: number; listPrice: number | null; history: HistoryStats | null; otherPrices: number[]; money: (n: number) => string }): ClaimCheck | null {
  const { price, listPrice, history, otherPrices, money } = input;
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
  if (marketMid != null) {
    const real = Math.max(0, Math.round(((marketMid - price) / marketMid) * 100));
    if (marketMid >= listPrice * 0.92)
      return { verdict: "supported", claimedPercent, realPercent: real, reason: `Other stores charge around ${money(marketMid)}, close to the claimed ${money(listPrice)}.` };
    if (others.at(-1)! < listPrice * 0.9)
      return { verdict: "inflated", claimedPercent, realPercent: real, reason: `None of the ${others.length} other stores we checked charges near ${money(listPrice)}. The typical price is ${money(marketMid)}.` };
  }
  return { verdict: "unverified", claimedPercent, realPercent: null, reason: "We don't have enough history or other stores to check this claim yet." };
}

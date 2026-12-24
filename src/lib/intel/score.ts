import { clamp, median } from "./math";
import type { HistoryStats } from "./stats";
import type { ClaimCheck, RegularPrice } from "./verify";

/**
 * Ghost Score, 0 to 100: how good this price is to pay today.
 *
 * It is a weighted average of the evidence we actually have. A missing piece is left out and lowers
 * the ceiling; it is never filled in with a guess. Whether the seller can be trusted is a separate score
 * (lib/trust) that can hold this one down but never lift it. Affiliate status is not an input, and
 * intel.test.ts proves the type has no room for it.
 */
export type ScoreInput = {
  /** Price to judge, including shipping when known. */
  price: number;
  /** The same price without shipping. History and regular prices never include shipping, so they are compared with this. */
  itemPrice: number;
  shippingKnown: boolean;
  /** Same variant, comparable condition, one per *other* store, including shipping when known. */
  otherOffers: number[];
  /** A regular price several stores state and at least one still charges. */
  regular: RegularPrice | null;
  /** A price someone read off a shelf or a page. The stores it is compared with have been checked, so one just above it backs it up. */
  quoted?: boolean;
  history: HistoryStats | null;
  claim: ClaimCheck | null;
  /** Seller trust, 0 to 100. Null when we haven't checked. */
  trust: number | null;
  inStock: boolean;
  condition: "new" | "refurbished" | "used" | "unknown";
};
export const CLASSES = ["Exceptional Deal", "Excellent Deal", "Good Deal", "Fair Price", "Overpriced", "Suspicious Discount", "Unverified Offer"] as const;
export type DealClass = (typeof CLASSES)[number];
export type ScorePart = { key: "market" | "regular" | "history"; label: string; score: number; weight: number; note: string; saving: number };
export type GhostScore =
  | { status: "scored"; score: number; classification: DealClass; confidence: "high" | "medium" | "low"; parts: ScorePart[]; missing: string[]; tooLow: boolean; wait: boolean }
  | { status: "insufficient"; missing: string[] };
/** No score means we can't vouch for the offer, which has its own name. */
export const dealClass = (s: GhostScore): DealClass => (s.status === "scored" ? s.classification : "Unverified Offer");

export const RULES = {
  weights: { market: 45, regular: 45, history: 45 },
  /** Once stores show a genuine regular price, sharing the sale price with others is no mark against it. */
  marketWeightWithRegular: 15,
  /** Level with the reference scores 45. Each 1% under adds 1.5, each 1% over takes 1.2. So Good starts at 10% under, Excellent at about 20%. */
  level: 45, under: 150, over: 120,
  good: 60, excellent: 74, exceptional: 88, fair: 38,
  minStores: 2, // other stores, so three in total
  /** Other stores have to roughly agree with each other before "cheaper than them" means anything. */
  agreeWithin: 0.08,
  minHistoryDays: 7, minHistorySpan: 14, exceptionalNeedsSpan: 60,
  /** Only other stores to go on: a good price, but it may just be the normal one. */
  capMarketOnly: 73,
  /** How far under the other stores a price must be to rank above Good when they're all on sale. */
  standsOut: 0.08,
  capDisagree: 59, capNoShipping: 84, capUncheckedSeller: 79, capWeakSeller: 59, weakSeller: 60, capSuspicious: 50,
  /** A price this far under the typical one, with nothing to back it up, is as often a bad listing as a bargain. */
  tooLow: 0.65, tooLowStores: 2,
} as const;

const vsReference = (price: number, ref: number) => { const d = (ref - price) / ref; return Math.round(clamp((RULES.level + d * (d > 0 ? RULES.under : RULES.over)) / 100) * 100); };
const pct = (n: number) => `${Math.abs(Math.round(n * 100))}%`;
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= b * by;

export function ghostScore(i: ScoreInput): GhostScore {
  const parts: ScorePart[] = [];
  const missing: string[] = [];
  let agreed = true;

  if (i.regular && i.regular.price > i.itemPrice * 1.02) {
    const r = i.regular, d = (r.price - i.itemPrice) / r.price;
    parts.push({ key: "regular", label: "Against the regular price", weight: RULES.weights.regular, score: vsReference(i.itemPrice, r.price), saving: d,
      note: `${pct(d)} below the regular price that ${r.listedBy} stores state and ${r.chargedBy} ${r.chargedBy === 1 ? "still charges" : "still charge"}` });
  }
  if (i.otherOffers.length >= RULES.minStores) {
    // This store counts too. If most stores charge the same, that price is normal, not a deal.
    const ref = median([i.price, ...i.otherOffers]), n = i.otherOffers.length + 1, d = (ref - i.price) / ref;
    agreed = d < 0.02 || i.otherOffers.filter((o) => near(o, ref, RULES.agreeWithin)).length >= 2;
    parts.push({ key: "market", label: "Against other stores", weight: parts.length ? RULES.marketWeightWithRegular : RULES.weights.market, score: vsReference(i.price, ref), saving: d,
      note: Math.abs(d) < 0.01 ? `Level with the typical price across ${n} stores` : `${pct(d)} ${d > 0 ? "below" : "above"} the typical price across ${n} stores` });
  } else missing.push(i.otherOffers.length === 0 ? "No other store with this exact product to compare" : "Only one other store has this exact product");

  const h = i.history;
  if (h && h.days >= RULES.minHistoryDays && h.spanDays >= RULES.minHistorySpan) {
    const range = h.high - h.low, position = i.itemPrice < h.low ? 100 : range > 0 ? clamp((h.high - i.itemPrice) / range) * 100 : 50, d = (h.median - i.itemPrice) / h.median; // the middle price, so a few short sales don't make a normal day look dear
    parts.push({ key: "history", label: "Against its own history", weight: RULES.weights.history, score: Math.round(vsReference(i.itemPrice, h.median) * 0.75 + position * 0.25), saving: d,
      note: Math.abs(d) < 0.01 ? `Level with its usual price over ${h.spanDays} days` : `${pct(d)} ${d > 0 ? "below" : "above"} its usual price over ${h.spanDays} days` });
  } else missing.push(h ? `Only ${h.days} ${h.days === 1 ? "day" : "days"} of price history so far` : "No price history, so we can't say how this compares with past prices");
  if (!parts.length) return { status: "insufficient", missing };

  const has = (k: ScorePart["key"]) => parts.some((p) => p.key === k), hasHistory = has("history"), hasRegular = has("regular");
  let score = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / parts.reduce((s, p) => s + p.weight, 0));
  const cap = (n: number, why?: string) => { if (score > n) { score = n; if (why) missing.push(why); } };
  if (!hasHistory && !hasRegular) {
    cap(RULES.capMarketOnly, "Whether the other stores are charging the normal price or a marked-up one");
    if (!agreed) cap(RULES.capDisagree, "What it normally costs, because the other stores don't agree");
  }
  // On sale everywhere is a good time to buy, but no store's price stands out.
  const market = parts.find((p) => p.key === "market");
  if (hasRegular && !hasHistory && market && market.saving < RULES.standsOut) cap(RULES.excellent - 1);
  if (!i.shippingKnown) { cap(RULES.capNoShipping); missing.push("Delivery cost, which this store doesn't publish"); }
  if (i.trust == null) { cap(RULES.capUncheckedSeller); missing.push("How reliable the seller is"); }
  else if (i.trust < RULES.weakSeller) cap(RULES.capWeakSeller, "Enough about the seller to recommend it");

  const alone = i.otherOffers.filter((o) => near(o, i.price, 0.1)).length < 2;
  const tooLow = alone && i.otherOffers.length >= RULES.tooLowStores && i.price < median(i.otherOffers) * RULES.tooLow && !(hasHistory && i.itemPrice >= h!.low) && !(i.quoted && i.price >= Math.min(...i.otherOffers) * 0.8);
  const inflated = i.claim?.verdict === "inflated" && score < RULES.good;
  if (tooLow) cap(RULES.capSuspicious);

  const provenPrice = (hasHistory && h!.spanDays >= RULES.exceptionalNeedsSpan) || (hasRegular && i.regular!.chargedBy >= 2 && i.regular!.listedBy >= 4 && i.shippingKnown && (i.trust ?? 0) >= 70);
  if (!provenPrice) cap(RULES.exceptional - 1);
  const classification: DealClass = tooLow || inflated ? "Suspicious Discount"
    : score >= RULES.exceptional ? "Exceptional Deal" : score >= RULES.excellent ? "Excellent Deal" : score >= RULES.good ? "Good Deal" : score >= RULES.fair ? "Fair Price" : "Overpriced";
  // Describes a pattern we observed. It is not a forecast.
  const wait = hasHistory && score < RULES.good && h!.spanDays >= 30 && h!.dips >= 2 && h!.cheaperShare >= 0.2;

  const backed = (hasHistory && h!.spanDays >= 30) || (hasRegular && i.regular!.chargedBy >= 2);
  const confidence = backed && has("market") && i.shippingKnown && (i.trust ?? 0) >= RULES.weakSeller ? "high" : hasHistory || hasRegular || (agreed && i.otherOffers.length >= 4) ? "medium" : "low";
  return { status: "scored", score, classification, confidence, parts, missing: [...new Set(missing)], tooLow, wait };
}

/** The plain-English verdict. Built only from numbers already in the inputs. */
export function explain(s: GhostScore, i: ScoreInput, money: (n: number) => string): string {
  if (s.status === "insufficient") return "We can't judge this price yet. We need at least two other stores or two weeks of price history for this exact product.";
  const out: string[] = [];
  const part = (k: ScorePart["key"]) => s.parts.find((p) => p.key === k), hist = part("history");
  if (hist) out.push(`This price is ${hist.note.charAt(0).toLowerCase()}${hist.note.slice(1)}.`);
  if (part("regular") && i.regular) out.push(`${i.regular.listedBy} stores give ${money(i.regular.price)} as the regular price, and ${i.regular.chargedBy === 1 ? "one still charges" : `${i.regular.chargedBy} still charge`} it, so the ${money(i.regular.price - i.itemPrice)} saving is real.`);
  if (part("market")) {
    const cheaper = i.otherOffers.filter((o) => o < i.price);
    const same = i.otherOffers.filter((o) => o === i.price).length;
    out.push(cheaper.length === 0 ? `${same ? `${same + 1} stores share the lowest price` : "It's the lowest"} of the ${i.otherOffers.length + 1} ${same ? "" : "stores "}we checked.` : `${cheaper.length === 1 ? "One other store is" : `${cheaper.length} other stores are`} cheaper, from ${money(Math.min(...cheaper))}.`);
  }
  if (s.tooLow) out.push("That's far less than the other stores ask, so check the condition, the photos and the seller before you buy.");
  if (i.trust != null && i.trust < RULES.weakSeller) out.push("We couldn't find enough about this seller to recommend it.");
  if (s.wait && i.history) out.push(`It has dropped at least 10% below its usual price ${i.history.dips} times in the ${i.history.spanDays} days we've watched. That's a pattern, not a promise.`);
  if (i.claim?.verdict === "inflated") out.push(i.claim.reason);
  if (!hist && !part("regular")) out.push("We don't have price history, so this may just be the normal price.");
  return out.join(" ");
}

import { clamp, median } from "./math";
import type { HistoryStats } from "./stats";
import type { ClaimCheck } from "./verify";

/**
 * Ghost Score, 0 to 100. Higher means a better price to pay today.
 *
 * It is a weighted average of the signals we actually have. A missing signal is
 * left out and lowers confidence; it is never filled in with a guess. Affiliate
 * status is not an input, and intel.test.ts proves the type has no room for it.
 */
export type ScoreInput = {
  /** Price to judge, including shipping when known. */
  price: number;
  /** The same price without shipping. History never includes shipping, so it is compared with this. */
  itemPrice: number;
  shippingKnown: boolean;
  /** Same variant, comparable condition, one per *other* store, including shipping when known. */
  otherOffers: number[];
  history: HistoryStats | null;
  claim: ClaimCheck | null;
  inStock: boolean;
  condition: "new" | "refurbished" | "used" | "unknown";
};
export const CLASSES = ["Exceptional Deal", "Great Deal", "Good Deal", "Fair Price", "Overpriced", "Wait for a Better Price"] as const;
export type DealClass = (typeof CLASSES)[number];
export type ScorePart = { key: "market" | "history" | "claim"; label: string; score: number; weight: number; note: string };
export type GhostScore =
  | { status: "scored"; score: number; classification: DealClass; confidence: "high" | "medium" | "low"; parts: ScorePart[]; missing: string[]; tooLow: boolean }
  | { status: "insufficient"; missing: string[] };

export const RULES = {
  weights: { market: 45, history: 45, claim: 10 },
  minStores: 2, // other stores, so three in total
  minHistoryDays: 7,
  minHistorySpan: 14,
  /** Without history we can say "good against today's market", never "exceptional". */
  capWithoutHistory: 79,
  exceptionalNeedsSpan: 60,
  /** A price this far under the typical one, with nothing in its history like it, is as often damaged stock or a bad listing as a bargain. */
  tooLow: 0.65, tooLowStores: 2, capTooLow: 69,
} as const;

/** 20% under the reference scores 100, level with it 50, 20% over 0. */
const vsReference = (price: number, ref: number) => Math.round(clamp(0.5 + ((ref - price) / ref) * 2.5) * 100);
const pct = (n: number) => `${Math.abs(Math.round(n * 100))}%`;

export function ghostScore(i: ScoreInput): GhostScore {
  const parts: ScorePart[] = [];
  const missing: string[] = [];

  if (i.otherOffers.length >= RULES.minStores) {
    // This store counts too. If most stores charge the same, that price is normal, not a deal.
    const ref = median([i.price, ...i.otherOffers]), n = i.otherOffers.length + 1;
    const d = (ref - i.price) / ref;
    parts.push({
      key: "market", label: "Against other stores", weight: RULES.weights.market, score: vsReference(i.price, ref),
      note: Math.abs(d) < 0.01 ? `Level with the typical price across ${n} stores` : `${pct(d)} ${d > 0 ? "below" : "above"} the typical price across ${n} stores`,
    });
  } else missing.push(i.otherOffers.length === 0 ? "No other store with this exact product to compare" : "Only one other store has this exact product");

  const h = i.history;
  if (h && h.days >= RULES.minHistoryDays && h.spanDays >= RULES.minHistorySpan) {
    const range = h.high - h.low;
    const position = range > 0 ? clamp((h.high - i.itemPrice) / range) * 100 : 50;
    const d = (h.average - i.itemPrice) / h.average;
    parts.push({
      key: "history", label: "Against its own history", weight: RULES.weights.history,
      score: Math.round(vsReference(i.itemPrice, h.average) * 0.65 + position * 0.35),
      note: Math.abs(d) < 0.01 ? `Level with its ${h.spanDays}-day average` : `${pct(d)} ${d > 0 ? "below" : "above"} its ${h.spanDays}-day average`,
    });
  } else missing.push(h ? `Only ${h.days} ${h.days === 1 ? "day" : "days"} of price history so far` : "No price history yet");

  if (!parts.length) return { status: "insufficient", missing };

  if (i.claim && i.claim.verdict !== "unverified")
    parts.push({ key: "claim", label: "Discount claim", weight: RULES.weights.claim, score: i.claim.verdict === "supported" ? 80 : 15, note: i.claim.verdict === "supported" ? "The regular price is believable" : "The regular price looks inflated" });

  const w = parts.reduce((s, p) => s + p.weight, 0);
  let score = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / w);
  const hasHistory = parts.some((p) => p.key === "history");
  const hasMarket = parts.some((p) => p.key === "market");
  if (!hasHistory) score = Math.min(score, RULES.capWithoutHistory);
  const tooLow = i.otherOffers.length >= RULES.tooLowStores && i.price < median(i.otherOffers) * RULES.tooLow && !(hasHistory && i.itemPrice >= h!.low);
  if (tooLow) score = Math.min(score, RULES.capTooLow);
  if (!i.shippingKnown) missing.push("Shipping cost isn't published, so check it before you pay");

  let classification: DealClass =
    score >= 88 && hasHistory && h!.spanDays >= RULES.exceptionalNeedsSpan ? "Exceptional Deal"
    : score >= 74 ? "Great Deal" : score >= 60 ? "Good Deal" : score >= 38 ? "Fair Price" : "Overpriced";
  // Describes a pattern we observed. It is not a forecast.
  if (hasHistory && score < 60 && h!.spanDays >= 30 && h!.dips >= 2 && h!.cheaperShare >= 0.2) classification = "Wait for a Better Price";

  const confidence = hasHistory && hasMarket && h!.spanDays >= 30 && i.shippingKnown ? "high" : hasHistory || i.otherOffers.length >= 4 ? "medium" : "low";
  return { status: "scored", score, classification, confidence, parts, missing, tooLow };
}

/** The plain-English verdict. Built only from numbers already in the inputs. */
export function explain(s: GhostScore, i: ScoreInput, money: (n: number) => string): string {
  if (s.status === "insufficient") return "We can't judge this price yet. We need at least two other stores or two weeks of price history for this exact product.";
  const out: string[] = [];
  const market = s.parts.find((p) => p.key === "market"), hist = s.parts.find((p) => p.key === "history");
  if (hist) out.push(`This price is ${hist.note.charAt(0).toLowerCase()}${hist.note.slice(1)}.`);
  if (market) {
    const cheaper = i.otherOffers.filter((o) => o < i.price);
    const same = i.otherOffers.filter((o) => o === i.price).length;
    out.push(cheaper.length === 0 ? `${same ? `${same + 1} stores share the lowest price` : "It's the lowest"} of the ${i.otherOffers.length + 1} ${same ? "" : "stores "}we checked.` : `${cheaper.length === 1 ? "One other store is" : `${cheaper.length} other stores are`} cheaper, from ${money(Math.min(...cheaper))}.`);
  }
  if (s.tooLow) out.push("That's far less than the other stores ask, so check the condition, the photos and the seller before you buy.");
  if (s.classification === "Wait for a Better Price" && i.history) out.push(`It has dropped at least 10% below its usual price ${i.history.dips} times in the ${i.history.spanDays} days we've watched. That's a pattern, not a promise.`);
  if (i.claim?.verdict === "inflated") out.push(i.claim.reason);
  if (!hist) out.push("We don't have enough price history to say how this compares with past prices.");
  return out.join(" ");
}

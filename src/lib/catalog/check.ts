import "server-only";
import { percentBelow, formatMoney } from "../money";
import { explain, ghostScore, type GhostScore, type ScoreInput } from "../intel/score";
import type { Offer, ProductView } from "./service";

export type PriceCheck = {
  price: number; currency: string; score: GhostScore; verdict: string;
  /** Best online price including shipping when known, if it beats what they were quoted. */
  better: Offer | null; saving: number; percent: number; storesCompared: number;
};

/** "They want $400 for it here. Is that good?" Same engine as listings, with the shopper's price as the subject. */
export function checkPrice(p: ProductView, price: number): PriceCheck {
  const v = p.variant;
  const all = v.offers.filter((o) => o.price != null && !o.suspicious && o.freshness === "current" && o.matchType === "exact" && o.availability !== "out_of_stock" && (o.condition === "new" || o.condition === "unknown"));
  // Compare with stores here when there are any, the same as the listings do.
  const pool = all.some((o) => o.seller.origin === "domestic") ? all.filter((o) => o.seller.origin === "domestic") : all;
  const byStore = new Map<string, number>();
  for (const o of pool) byStore.set(o.retailer.id, Math.min(byStore.get(o.retailer.id) ?? Infinity, o.price!));
  const input: ScoreInput = { price, itemPrice: price, shippingKnown: true, otherOffers: [...byStore.values()], regular: v.regular, history: v.stats, claim: null, trust: 100, // they're standing in the store, so the seller isn't in question
    inStock: true, condition: "new", quoted: true };
  const score = ghostScore(input);
  const cheapest = pool.filter((o) => o.seller.risk !== "elevated" && o.seller.risk !== "counterfeit").reduce<Offer | null>((a, b) => (!a || b.total! < a.total! ? b : a), null);
  const better = cheapest && cheapest.total! < price ? cheapest : null;
  const saving = better ? price - better.total! : 0;
  let verdict = explain(score, input, (n) => formatMoney(n, p.currency));
  if (v.split) return { price, currency: p.currency, score: { status: "insufficient", missing: v.score.missing }, verdict: v.verdict, better: null, saving: 0, percent: 0, storesCompared: byStore.size };
  if (score.status === "insufficient") verdict = better ? `${better.retailer.name} has it for less. We'd need another store or some price history to score it.` : cheapest ? "Your price beats the one store we found, but one store isn't enough to score it." : "We have no current price for this exact product to compare with.";
  return { price, currency: p.currency, score, verdict: verdict.replace(/It's the lowest of the (\d+) stores we checked/, (_, n) => `It's lower than all ${Number(n) - 1} stores we checked`).replace(/\d+ stores share the lowest price of the (\d+) we checked/, (_, n) => `It matches the lowest of the ${Number(n) - 1} stores we checked`), better, saving, percent: better ? percentBelow(better.total!, price) : 0, storesCompared: byStore.size };
}

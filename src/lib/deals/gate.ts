import type { ProductCard } from "../catalog/service";
import { RULES } from "../intel/score";
import { TRUST_RULES } from "../trust/assess";

/**
 * Decides what may be called a deal. Everything has to hold: the exact product, new, in stock, from a seller here with
 * enough behind it, at a price that is really lower than what the product normally costs, delivery included.
 * One failed test is enough to keep it off the page, and we keep the reason so the page can say what was left out.
 */
export type Miss = "price" | "evidence" | "disagree" | "suspicious" | "inflated" | "abroad" | "origin" | "seller" | "stock" | "delivery" | "changed" | "unchecked" | "used";
export const MISS: Record<Miss, string> = {
  price: "cost about what they normally do", evidence: "had too few stores to compare", disagree: "had stores that disagree about the normal price", suspicious: "were so cheap that something looked wrong",
  inflated: "had a \u201cwas\u201d price that doesn't check out", abroad: "were only cheaper from another country", origin: "were from stores we couldn't place in Canada", seller: "were from sellers we know too little about",
  used: "are only sold used or refurbished", stock: "were sold out when we asked the store", delivery: "lost their saving to delivery", changed: "cost more in the store's cart than listed", unchecked: "had a store whose cart we couldn't check",
};
export const missText = (k: Miss, n: number) => (n === 1 ? MISS[k].replace(/^were\b/, "was").replace(/^are\b/, "is").replace("they normally do", "it normally does") : MISS[k]);
export type Verdict = { ok: true; saving: number; percent: number } | { ok: false; why: Miss };
const LEAST = 0.07; // what must be left of the saving once delivery is paid

export function judgeCard(c: ProductCard, stage: "listing" | "confirmed"): Verdict {
  const b = c.best, s = c.score;
  if (c.split) return { ok: false, why: "disagree" };
  if (s.status !== "scored" || !b?.price) return { ok: false, why: c.stores ? "evidence" : c.usedFrom != null || (b && b.condition !== "new" && b.condition !== "unknown") ? "used" : "stock" };
  if (s.tooLow || b.suspicious) return { ok: false, why: "suspicious" };
  if (c.claim?.verdict === "inflated") return { ok: false, why: "inflated" };
  const saved = Math.max(0, ...s.parts.map((p) => p.saving));
  if (b.seller.origin !== "domestic") return { ok: false, why: saved < 0.1 ? "price" : b.seller.origin === "international" ? "abroad" : "origin" };
  if (b.seller.risk === "elevated" || b.seller.risk === "counterfeit") return { ok: false, why: "seller" };
  const proven = s.parts.some((p) => p.key !== "market"), weakSeller = b.seller.checked && b.seller.score < TRUST_RULES.recommend;
  if (s.score < RULES.good) return { ok: false, why: saved < 0.1 ? "price" : weakSeller ? "seller" : s.missing.some((m) => m.includes("don't agree")) ? "disagree" : "price" };
  // Three others that agree is the least that shows a normal price without a proven regular one.
  if (!proven && c.stores < 4) return { ok: false, why: "evidence" };
  if (!c.usual) return { ok: false, why: "price" };
  if (stage === "confirmed") {
    if (weakSeller || !b.seller.checked) return { ok: false, why: "seller" };
    if (!b.cart) return { ok: false, why: "unchecked" };
  }
  const paid = b.price + (b.cart ? b.shipping ?? 0 : 0), saving = c.usual.price - paid;
  if (saving < c.usual.price * LEAST) return { ok: false, why: "delivery" };
  return { ok: true, saving: c.usual.price - b.price, percent: Math.round(((c.usual.price - b.price) / c.usual.price) * 100) };
}

/** Order on the page. Price counts most, then how well it's proven, the seller, and the product itself. Commission isn't an input. */
export function rankDeal(c: ProductCard): number {
  if (c.score.status !== "scored") return 0;
  const evidence = c.score.confidence === "high" ? 100 : c.score.confidence === "medium" ? 60 : 20;
  const quality = c.rating ? ((c.rating.value * c.rating.count + 3.9 * 25) / (c.rating.count + 25)) * 20 : 60;
  return Math.round(c.score.score * 0.6 + evidence * 0.15 + (c.best?.seller.score ?? 0) * 0.15 + quality * 0.1);
}
export function evidenceFor(c: ProductCard): string[] {
  if (c.score.status !== "scored" || !c.best) return [];
  const b = c.best;
  return [...c.score.parts.filter((p) => p.saving > 0.02).map((p) => p.note), ...(b.cart ? ["The store's own cart confirmed the price and that it's in stock"] : []), ...b.seller.reasons.filter((r) => r.points > 0).slice(0, 2).map((r) => r.text)];
}

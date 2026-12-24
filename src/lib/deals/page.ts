import { RULES } from "../intel/score";
import { DEAL_SORTS, type DealFilters, type DealSort } from "./filters";
import { cents, one } from "../params";
import type { Deal, DealsResult } from "./service";

const pick = <T extends string>(v: string | undefined, from: readonly T[]) => from.find((x) => x === v);

export function readDealFilters(sp: Record<string, string | string[] | undefined>): DealFilters {
  const f = { sort: pick(one(sp.sort), Object.keys(DEAL_SORTS) as DealSort[]) ?? "best", max: cents(sp.max), quality: pick(one(sp.quality), ["excellent", "exceptional"] as const), store: one(sp.store)?.slice(0, 120), coupon: one(sp.coupon) === "1", checked: pick(one(sp.checked), ["yes", "no"] as const), condition: pick(one(sp.cond), ["new", "used"] as const), from: pick(one(sp.from), ["all"] as const) ?? ("home" as const) };
  return { ...f, active: f.sort !== "best" || !!(f.max || f.quality || f.store || f.coupon || f.checked || f.condition) || f.from === "all" };
}
const paid = (d: Deal) => d.card.price! + (d.card.shipping ?? 0), score = (d: Deal) => (d.card.score.status === "scored" ? d.card.score.score : 0);
const ORDER: Record<DealSort, (a: Deal, b: Deal) => number> = {
  best: (a, b) => b.rank - a.rank, saving: (a, b) => b.saving - a.saving, price: (a, b) => paid(a) - paid(b), score: (a, b) => score(b) - score(a),
  low: (a, b) => (a.card.lowestSeen ? a.card.price! / a.card.lowestSeen : Infinity) - (b.card.lowestSeen ? b.card.price! / b.card.lowestSeen : Infinity) || b.rank - a.rank,
  recent: (a, b) => Date.parse(b.card.best!.cart?.at ?? b.card.best!.verifiedAt) - Date.parse(a.card.best!.cart?.at ?? a.card.best!.verifiedAt), value: (a, b) => (b.card.value ?? -1) - (a.card.value ?? -1),
};
export function filterDeals(d: DealsResult, f: DealFilters) {
  const ok = (x: Deal) => (!f.max || paid(x) <= f.max) && (!f.quality || score(x) >= RULES[f.quality]) && (!f.store || x.card.best!.retailer.domain === f.store) && (!f.coupon || x.coupons.length > 0) && f.condition !== "used";
  // Filters about proven deals leave out the lists that aren't.
  const strict = !!(f.quality || f.coupon || f.store);
  return {
    deals: f.checked === "no" ? [] : d.deals.filter(ok).sort(ORDER[f.sort]), unconfirmed: f.checked === "yes" ? [] : d.unconfirmed.filter(ok).sort(ORDER[f.sort]),
    used: f.condition === "new" || strict || f.checked ? [] : d.used.filter((u) => !f.max || u.offer.total! <= f.max),
    abroad: f.from === "all" && !strict && f.checked !== "yes" && f.condition !== "used" ? d.abroad.filter((c) => !f.max || c.price! <= f.max) : [],
  };
}

/** Groups for the default view. Each product appears once, in the first group it earns. */
export function groupDeals(deals: Deal[], f: DealFilters): { title: string; about?: string; deals: Deal[] }[] {
  if (!deals.length) return [];
  if (f.sort !== "best") return [{ title: DEAL_SORTS[f.sort], deals }];
  const left = new Set(deals), take = (test: (d: Deal) => boolean) => { const got = [...left].filter(test); got.forEach((d) => left.delete(d)); return got; };
  const history = (d: Deal) => (d.card.score.status === "scored" ? d.card.score.parts.find((p) => p.key === "history") : undefined);
  return [
    { title: "Exceptional and excellent", about: "The strongest evidence and the biggest savings", deals: take((d) => score(d) >= RULES.excellent) },
    { title: "Lowest price we've recorded", deals: take((d) => d.card.lowestSeen != null && d.card.price! <= d.card.lowestSeen) },
    { title: "Below its own usual price", deals: take((d) => (history(d)?.saving ?? 0) >= 0.1) },
    { title: "Highly rated and priced well", about: "4.4 stars or more from at least 50 people", deals: take((d) => !!d.card.rating && d.card.rating.value >= 4.4 && d.card.rating.count >= 50) },
    { title: "Good deals", deals: take(() => true) },
  ].filter((g) => g.deals.length);
}

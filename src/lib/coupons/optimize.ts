import type { CartLine, OfferKind } from "@/db/schema";
import type { Level } from "./level";
import type { Restriction } from "./parse";

/**
 * The lowest final price a shopper can actually get at one store. "Sure" uses only what we've seen come off in the
 * store's own cart. Anything that needs a condition, or that nobody has tested, goes in "maybe" and is never
 * counted as a saving. Two offers are only added together when the store allows it.
 */
export type Usable = {
  id: string; kind: OfferKind; code: string | null; title: string; level: Level;
  valueType: "percent" | "fixed" | "free_shipping" | "unknown"; value: number | null;
  restrictions: Restriction[]; startsAt?: Date | null;
  /** The share of the price the store's cart took off this very product, in hundredths of a percent. */
  tested?: { share: number } | null;
  /** The store's own words when its cart wouldn't take the code for this product. */
  refusedHere?: string | null;
};
export type Order = { price: number; onSale: boolean; /** Something already came off without a code. */ automatic?: boolean; shipping: number | null; region: string; country: string; title?: string; now?: number;
  /** Pairs of offer ids that were seen working together in one cart. */
  together?: [string, string][] };
export type Verdict = { applies: "yes" | "no" | "maybe"; why: string };

/** Offers that pay you back later, or in points. Shown beside the total and never taken off it. */
const LATER: OfferKind[] = ["cashback", "rebate", "loyalty", "referral"];
const CONDITION: Partial<Record<Restriction["kind"], string>> = { new_customers: "Only for new customers", members: "Only for members", student: "Only for students", app: "Only in the app", payment: "Needs a certain way to pay" };
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

export function eligible(o: Usable, x: Order): Verdict {
  if (o.level === 5) return { applies: "no", why: "Expired or not working" };
  if (o.startsAt && o.startsAt.getTime() > (x.now ?? Date.now())) return { applies: "no", why: "Hasn't started yet" };
  for (const r of o.restrictions) {
    if (r.kind === "region" && r.values?.length) {
      const not = r.values.filter((v) => v.startsWith("!")).map((v) => v.slice(1)), only = r.values.filter((v) => !v.startsWith("!"));
      if (not.includes(x.region) || (only.length && !only.includes(x.region) && !only.includes(x.country))) return { applies: "no", why: r.text };
    }
    if (r.kind === "min_spend" && r.amount && x.price < r.amount) return { applies: "no", why: `Needs ${dollars(r.amount)} or more. This is ${dollars(r.amount - x.price)} short` };
    if (r.kind === "excludes_sale" && x.onSale) return { applies: "no", why: "Doesn't work on sale items, and this is on sale" };
    if (r.kind === "excludes" && x.title && r.values?.some((v) => v.length > 2 && x.title!.toLowerCase().includes(v.toLowerCase()))) return { applies: "no", why: r.text };
  }
  if (o.refusedHere) return { applies: "no", why: `The store's cart wouldn't take it for this product: ${o.refusedHere}` };
  // A cart can't tell whether you're new, a member or a student, so those stay conditions even when the code goes in.
  const who = o.restrictions.map((r) => CONDITION[r.kind]).find(Boolean) ?? (o.kind === "first_order" ? CONDITION.new_customers : o.kind === "student" ? CONDITION.student : o.kind === "app" ? CONDITION.app : null);
  if (who) return { applies: "maybe", why: who };
  if (o.tested) return { applies: "yes", why: "Worked on this product in the store's cart" };
  const need = (o.kind === "newsletter" ? "You have to join the store's newsletter first" : o.kind === "bundle" ? "Only when you buy more than one" : null);
  if (need) return { applies: "maybe", why: need };
  const only = o.restrictions.find((r) => r.kind === "only" || r.kind === "excludes");
  return { applies: "maybe", why: only ? `${only.text}. We can't tell if that includes this one` : "Not tested on this product" };
}

function cut(o: Usable, price: number, shipping: number | null): number {
  if (o.valueType === "free_shipping") return shipping ?? 0;
  // What the cart really took off beats what the offer says, so "20% off some of this" can't count as 20%.
  if (o.tested && o.valueType !== "fixed") return Math.round((price * o.tested.share) / 10_000);
  return o.valueType === "percent" ? Math.round((price * (o.value ?? 0)) / 100) : o.valueType === "fixed" ? Math.min(price, o.value ?? 0) : 0;
}
const has = (o: Usable, k: Restriction["kind"]) => o.restrictions.some((r) => r.kind === k);
/** True only when the store says both may be combined, or we saw them work together. */
export function stackable(a: Usable, b: Usable, together: Order["together"] = []): boolean {
  if (together.some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id))) return true;
  if (has(a, "no_combine") || has(b, "no_combine")) return false;
  return has(a, "combines") && has(b, "combines");
}

export type Plan = { offers: Usable[]; saving: number; lines: CartLine[]; subtotal: number; shipping: number | null };
function plan(set: Usable[], x: Order): Plan {
  let price = x.price, shipping = x.shipping;
  const lines: CartLine[] = [{ kind: "item", label: "Price", amount: x.price }];
  // Dollar amounts first, then percentages of what's left. That order never overstates the saving.
  const rank = { fixed: 0, unknown: 0, percent: 1, free_shipping: 2 };
  for (const o of [...set].sort((a, b) => rank[a.valueType] - rank[b.valueType])) {
    const c = cut(o, price, shipping);
    if (o.valueType === "free_shipping") { shipping = shipping == null ? null : 0; continue; }
    price -= c;
    lines.push({ kind: "discount", label: o.code ? `Code ${o.code}` : o.title, amount: -c });
  }
  lines.push({ kind: "shipping", label: "Shipping", amount: shipping, note: shipping == null ? "The store doesn't publish it" : set.some((o) => o.valueType === "free_shipping") && x.shipping ? `Was ${dollars(x.shipping)}` : undefined });
  return { offers: set, saving: x.price - price + (x.shipping != null && shipping != null ? x.shipping - shipping : 0), lines, subtotal: price, shipping };
}
const better = (a: Plan, b: Plan) => (a.saving > b.saving || (a.saving === b.saving && a.offers.length < b.offers.length) ? a : b);
function bestOf(list: Usable[], x: Order): Plan {
  let best = plan([], x);
  const l = list.slice(0, 10);
  for (let i = 0; i < l.length; i++) {
    best = better(plan([l[i]], x), best);
    for (let j = i + 1; j < l.length; j++) {
      if (!stackable(l[i], l[j], x.together)) continue;
      best = better(plan([l[i], l[j]], x), best);
      for (let k = j + 1; k < l.length; k++) if (stackable(l[i], l[k], x.together) && stackable(l[j], l[k], x.together)) best = better(plan([l[i], l[j], l[k]], x), best);
    }
  }
  return best;
}

export type Optimized = { sure: Plan; /** Already in the store's price or delivery cost. */ included: Usable[]; maybe: { offer: Usable; why: string; saving: number }[]; later: { offer: Usable; why: string }[]; no: { offer: Usable; why: string }[] };
export function optimize(offers: Usable[], x: Order): Optimized {
  const yes: Usable[] = [], out: Optimized = { sure: plan([], x), included: [], maybe: [], later: [], no: [] };
  for (const o of offers) {
    const v = eligible(o, x);
    if (v.applies === "no") out.no.push({ offer: o, why: v.why });
    else if (!o.code && o.valueType === "free_shipping" && x.shipping != null) {
      if (x.shipping === 0) out.included.push(o); else out.no.push({ offer: o, why: `The store still charges ${dollars(x.shipping)} to deliver this one` });
    } else if (!o.code && x.automatic && !LATER.includes(o.kind) && v.applies === "yes") out.included.push(o);
    else if (LATER.includes(o.kind)) out.later.push({ offer: o, why: o.kind === "loyalty" ? "Points and member perks aren't counted as money off" : "Paid back later, if at all, so it isn't in the total" });
    else if (v.applies === "yes" && o.level === 2) yes.push(o);
    else out.maybe.push({ offer: o, why: v.why, saving: plan([o], x).saving });
  }
  out.sure = bestOf(yes, x);
  out.maybe.sort((a, b) => b.saving - a.saving);
  return out;
}

/** Stores ranked by what you'd actually pay. One with unknown shipping can't win on a price that hides it. */
export function rankStores<T extends { plan: Plan }>(list: T[]): T[] {
  const total = (p: Plan) => p.subtotal + (p.shipping ?? 0);
  return [...list].sort((a, b) => Number(a.plan.shipping == null) - Number(b.plan.shipping == null) || total(a.plan) - total(b.plan));
}

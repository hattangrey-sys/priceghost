import { fold } from "../catalog/match";

/** Ghost Compare: line up specifications without inventing the missing ones. */
export type CompareProduct = { id: string; specs: { name: string; value: string }[]; price: number | null; rating: { value: number; count: number } | null };
export type CompareRow = { name: string; values: (string | null)[]; differs: boolean };

const ALIAS: Record<string, string> = { "display size": "screen size", "battery": "battery life", "colour": "color", "item weight": "weight", "product weight": "weight", "ram": "memory", "storage capacity": "storage" };
const key = (n: string) => ALIAS[fold(n)] ?? fold(n);

export function compareSpecs(products: CompareProduct[]): CompareRow[] {
  const order: string[] = [], label = new Map<string, string>();
  const maps = products.map((p) => {
    const m = new Map<string, string>();
    for (const s of p.specs) {
      const k = key(s.name);
      if (!k || m.has(k)) continue;
      m.set(k, s.value);
      if (!label.has(k)) { label.set(k, s.name); order.push(k); }
    }
    return m;
  });
  return order
    .map((k) => {
      const values = maps.map((m) => m.get(k) ?? null);
      return { name: label.get(k)!, values, differs: new Set(values.map((v) => (v == null ? "?" : fold(v)))).size > 1 };
    })
    .sort((a, b) => b.values.filter(Boolean).length - a.values.filter(Boolean).length || Number(b.differs) - Number(a.differs));
}

/**
 * A rating pulled toward 3.9 (a typical store average) until it has real volume,
 * so one five-star review cannot beat a thousand at 4.7.
 */
export function trustedRating(r: { value: number; count: number } | null): number | null {
  if (!r || r.count < 1) return null;
  const prior = 25;
  return (r.value * r.count + 3.9 * prior) / (r.count + prior);
}

/** Better-rated and cheaper is better value. Null when unrated: we do not guess quality. */
export function valueIndex(p: { price: number | null; rating: { value: number; count: number } | null }, groupMedian: number): number | null {
  const r = trustedRating(p.rating);
  if (r == null || !p.price || groupMedian <= 0) return null;
  return Math.round((Math.max(0, r - 2) / 3) * 100 * (groupMedian / p.price) ** 0.5);
}

export type Alternative = { id: string; title: string; price: number; rating: { value: number; count: number } | null; specs: { name: string; value: string }[] };
/** Cheaper things worth suggesting, each with the reason. Never just "it's cheaper". */
export function rankAlternatives<T extends Alternative>(base: Alternative, pool: T[], money: (n: number) => string): (T & { reasons: string[]; saving: number })[] {
  const baseRating = trustedRating(base.rating);
  const baseSpecs = new Map(base.specs.map((s) => [key(s.name), fold(s.value)]));
  return pool
    .filter((c) => c.id !== base.id && c.price < base.price * 0.95 && c.price > base.price * 0.2)
    .map((c) => {
      const reasons: string[] = [];
      const r = trustedRating(c.rating);
      if (r != null && baseRating != null && r >= baseRating - 0.1) reasons.push(r > baseRating + 0.1 ? `Rated higher: ${c.rating!.value.toFixed(1)} from ${c.rating!.count.toLocaleString("en-CA")} reviews` : `Rated about the same, from ${c.rating!.count.toLocaleString("en-CA")} reviews`);
      else if (r != null && baseRating == null && c.rating!.value >= 4 && c.rating!.count >= 20) reasons.push(`Rated ${c.rating!.value.toFixed(1)} from ${c.rating!.count.toLocaleString("en-CA")} reviews`);
      const shared = c.specs.filter((s) => baseSpecs.get(key(s.name)) === fold(s.value));
      const yes = shared.filter((s) => /^(yes|true)$/i.test(s.value)), same = shared.filter((s) => !/^(yes|true|no|false)$/i.test(s.value));
      if (same.length) reasons.push(`Same ${same.slice(0, 2).map((s) => `${s.name.toLowerCase()} (${s.value})`).join(" and ")}`);
      if (yes.length) reasons.push(`Also has ${yes.slice(0, 2).map((s) => s.name.toLowerCase()).join(" and ")}`);
      const saving = base.price - c.price;
      const score = (r ?? 3) * 20 + shared.length * 8 + Math.min(40, (saving / base.price) * 60);
      return { ...c, reasons: reasons.length ? [`${money(saving)} less`, ...reasons] : [], saving, score };
    })
    .filter((c) => c.reasons.length > 0)
    .sort((a, b) => b.score - a.score);
}

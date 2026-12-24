import { median, quantile } from "./math";

export type Observation = { price: number; at: Date; inStock: boolean; retailer: string };
/** `price` is the day's best price. `top` is the highest any store charged that day, when more than one was checked. */
export type DayPoint = { day: string; price: number; retailers: number; top?: number };

export const RANGES = { "7d": 7, "30d": 30, "90d": 90, "6m": 182, "1y": 365 } as const;
export type RangeKey = keyof typeof RANGES;

/** Lowest in-stock price actually seen each day. Days without a check stay missing. */
export function dailyLows(obs: Observation[]): DayPoint[] {
  const by = new Map<string, { price: number; r: Set<string> }>();
  for (const o of obs) {
    if (!o.inStock) continue;
    const d = o.at.toISOString().slice(0, 10);
    const cur = by.get(d);
    if (!cur) by.set(d, { price: o.price, r: new Set([o.retailer]) });
    else { cur.price = Math.min(cur.price, o.price); cur.r.add(o.retailer); }
  }
  return [...by].map(([day, v]) => ({ day, price: v.price, retailers: v.r.size })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

export type HistoryStats = {
  days: number; spanDays: number; low: number; high: number; average: number; median: number;
  lowDay: string; highDay: string; firstDay: string; lastDay: string;
  /** Share of observed days cheaper than `current` by 5% or more. */
  cheaperShare: number;
  /** Distinct times the price fell at least 10% below the median, then came back. */
  dips: number;
  /** Highest price seen at any store, which can be above `high` (the highest *best* price). */
  topSeen: number;
};

export function historyStats(points: DayPoint[], current: number | null): HistoryStats | null {
  if (!points.length) return null;
  const p = points.map((x) => x.price);
  const low = Math.min(...p), high = Math.max(...p), med = median(p);
  let dips = 0, inDip = false;
  for (const x of p) {
    if (x <= med * 0.9) { if (!inDip) dips++; inDip = true; } else inDip = false;
  }
  const spanDays = Math.round((Date.parse(points.at(-1)!.day) - Date.parse(points[0].day)) / 864e5) + 1;
  return {
    days: p.length, spanDays, low, high, median: med,
    average: Math.round(p.reduce((a, b) => a + b, 0) / p.length),
    lowDay: points[p.lastIndexOf(low)].day, highDay: points[p.lastIndexOf(high)].day,
    firstDay: points[0].day, lastDay: points.at(-1)!.day,
    cheaperShare: current ? p.filter((x) => x <= current * 0.95).length / p.length : 0, dips,
    topSeen: Math.max(...points.map((x) => Math.max(x.top ?? 0, x.price))),
  };
}

/** Periods we can honestly offer: history must actually reach past the previous, shorter period. */
export function availableRanges(points: DayPoint[], today = new Date()): RangeKey[] {
  if (points.length < 2) return [];
  const span = (today.getTime() - Date.parse(points[0].day)) / 864e5;
  const keys = Object.keys(RANGES) as RangeKey[];
  return keys.filter((k, i) => {
    const inside = points.filter((p) => (today.getTime() - Date.parse(p.day)) / 864e5 <= RANGES[k]).length;
    return inside >= 2 && (i === 0 || span > RANGES[keys[i - 1]]);
  });
}
export const inRange = (points: DayPoint[], k: RangeKey, today = new Date()) =>
  points.filter((p) => (today.getTime() - Date.parse(p.day)) / 864e5 <= RANGES[k]);

export { median, quantile };

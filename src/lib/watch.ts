/** Pure alert rules, kept apart from the job so every edge can be tested. */
export type WatchState = { savedPrice: number | null; targetPrice: number | null; anyDropPercent: number | null; lastNotifiedPrice: number | null };
export type Decision = { notify: false; reset: boolean } | { notify: true; kind: "target" | "drop"; from: number | null };

export function evaluateWatch(w: WatchState, price: number): Decision {
  const hitTarget = w.targetPrice != null && price <= w.targetPrice;
  const dropAt = w.savedPrice != null && w.anyDropPercent != null ? Math.floor(w.savedPrice * (1 - w.anyDropPercent / 100)) : null;
  const hitDrop = dropAt != null && price <= dropAt;
  // Back above every threshold: arm again for the next drop.
  if (!hitTarget && !hitDrop) return { notify: false, reset: w.lastNotifiedPrice != null };
  // Already told them about this price or a lower one. Speak again only for a further 1%+ fall.
  if (w.lastNotifiedPrice != null && price > w.lastNotifiedPrice * 0.99) return { notify: false, reset: false };
  return { notify: true, kind: hitTarget ? "target" : "drop", from: w.savedPrice };
}

/** Trust features (scores, discount checks, disclosures) are never paywalled. Plus sells volume and speed. */
export type Plan = "free" | "plus";
export const PLANS = {
  free: { tracked: 10, checkHours: 24, aiPerDay: 10, imagePerDay: 5, lists: 2, historyDays: 90 },
  plus: { tracked: 500, checkHours: 6, aiPerDay: 100, imagePerDay: 60, lists: 50, historyDays: 365 },
} as const;
export const PRICE = { monthly: 599, yearly: 4999, currency: "CAD" } as const;
export const REFERRAL_BONUS = 5;
export const MAX_REFERRAL_BONUS = 25;

export function planFromSubscription(s: { status: string; currentPeriodEnd: Date | null } | undefined, now = new Date()): Plan {
  if (!s) return "free";
  if (["active", "trialing"].includes(s.status)) return "plus";
  // A failed renewal keeps access until the paid period runs out.
  return s.status === "past_due" && s.currentPeriodEnd && s.currentPeriodEnd > now ? "plus" : "free";
}

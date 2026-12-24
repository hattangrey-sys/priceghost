import "server-only";
import Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { env } from "./env";
import { track } from "./events";

export const billingConfigured = () => !!(env.stripe.secret && env.stripe.webhookSecret && env.stripe.priceMonthly && env.stripe.priceYearly);
let client: Stripe | undefined;
export const stripe = () => (client ??= new Stripe(env.stripe.secret));

/** Always re-reads the subscription, so late or repeated webhooks can't restore an old state. */
export async function syncSubscription(subscriptionId: string, eventAt: Date) {
  const s = await stripe().subscriptions.retrieve(subscriptionId);
  const customer = typeof s.customer === "string" ? s.customer : s.customer.id;
  const [byCustomer] = await db.select({ userId: t.subscriptions.userId }).from(t.subscriptions).where(eq(t.subscriptions.stripeCustomerId, customer));
  const userId = byCustomer?.userId ?? s.metadata.userId;
  if (!userId) { console.error("[billing] No account for subscription", s.id); return; }
  const [who] = await db.select({ id: t.user.id }).from(t.user).where(eq(t.user.id, userId));
  if (!who) return;
  const item = s.items.data[0];
  const row = { stripeCustomerId: customer, stripeSubscriptionId: s.id, status: s.status, interval: item?.price.recurring?.interval ?? null, currentPeriodEnd: item ? new Date(item.current_period_end * 1000) : null, cancelAtPeriodEnd: s.cancel_at_period_end || !!s.cancel_at, lastEventAt: eventAt, updatedAt: new Date() };
  const [before] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId));
  // An old, ended subscription must not overwrite a newer live one.
  if (before?.stripeSubscriptionId && before.stripeSubscriptionId !== s.id && ["active", "trialing", "past_due"].includes(before.status) && !["active", "trialing"].includes(s.status)) return;
  await db.insert(t.subscriptions).values({ userId, ...row }).onConflictDoUpdate({ target: t.subscriptions.userId, set: row });
  const on = (x?: string) => x === "active" || x === "trialing";
  if (on(s.status) && !on(before?.status)) track("plus_start", { interval: row.interval ?? "unknown" });
  if (!on(s.status) && on(before?.status)) track("plus_end");
}
export async function customerFor(userId: string, email: string): Promise<string> {
  const [s] = await db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, userId));
  if (s?.stripeCustomerId) return s.stripeCustomerId;
  const c = await stripe().customers.create({ email, metadata: { userId } }, { idempotencyKey: `customer:${userId}` });
  await db.insert(t.subscriptions).values({ userId, stripeCustomerId: c.id }).onConflictDoUpdate({ target: t.subscriptions.userId, set: { stripeCustomerId: sql`coalesce(${t.subscriptions.stripeCustomerId}, excluded.stripe_customer_id)` } });
  return c.id;
}

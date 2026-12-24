import type Stripe from "stripe";
import { billingConfigured, stripe, syncSubscription } from "@/lib/billing";
import { env } from "@/lib/env";
import { problem } from "@/lib/http";

export async function POST(req: Request) {
  if (!billingConfigured()) return problem(503, "Billing isn't configured");
  let ev: Stripe.Event;
  try { ev = await stripe().webhooks.constructEventAsync(await req.text(), req.headers.get("stripe-signature") ?? "", env.stripe.webhookSecret); }
  catch { return problem(400, "Bad signature"); }
  if (ev.type.startsWith("customer.subscription.")) await syncSubscription((ev.data.object as Stripe.Subscription).id, new Date(ev.created * 1000));
  return Response.json({ received: true });
}

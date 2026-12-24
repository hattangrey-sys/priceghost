import { billingConfigured, stripe } from "@/lib/billing";
import { env } from "@/lib/env";
import { getViewer } from "@/lib/session";

export async function POST() {
  const v = await getViewer();
  if (!v?.subscription?.stripeCustomerId || !billingConfigured()) return Response.redirect(new URL("/plus", env.appUrl), 303);
  try { return Response.redirect((await stripe().billingPortal.sessions.create({ customer: v.subscription.stripeCustomerId, return_url: `${env.appUrl}/plus` })).url, 303); }
  catch (e) { console.error("[billing]", (e as Error).message); return Response.redirect(new URL("/plus?problem=portal", env.appUrl), 303); }
}

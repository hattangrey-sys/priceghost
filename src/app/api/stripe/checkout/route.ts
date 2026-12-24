import { billingConfigured, customerFor, stripe } from "@/lib/billing";
import { env } from "@/lib/env";
import { track } from "@/lib/events";
import { getViewer } from "@/lib/session";

const go = (path: string) => Response.redirect(new URL(path, env.appUrl), 303);
export async function POST(req: Request) {
  const v = await getViewer();
  if (!v) return go("/login?next=/plus");
  if (!billingConfigured()) return go("/plus?problem=closed");
  if (v.plan === "plus") return go("/plus");
  const yearly = (await req.formData()).get("interval") === "year";
  try {
    const s = await stripe().checkout.sessions.create({
      mode: "subscription", customer: await customerFor(v.id, v.email), line_items: [{ price: yearly ? env.stripe.priceYearly : env.stripe.priceMonthly, quantity: 1 }],
      success_url: `${env.appUrl}/plus?welcome=1`, cancel_url: `${env.appUrl}/plus`, subscription_data: { metadata: { userId: v.id } }, automatic_tax: { enabled: true }, customer_update: { address: "auto" }, allow_promotion_codes: true,
    });
    track("checkout_start", { yearly });
    return s.url ? Response.redirect(s.url, 303) : go("/plus?problem=checkout");
  } catch (e) { console.error("[billing]", (e as Error).message); return go("/plus?problem=checkout"); }
}

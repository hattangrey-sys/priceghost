import type { Metadata } from "next";
import { Check } from "lucide-react";
import { Waitlist } from "@/components/shell/waitlist";
import { PageHead, Section } from "@/components/shell/page";
import { Button, ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/states";
import { billingConfigured } from "@/lib/billing";
import { formatMoney } from "@/lib/money";
import { one } from "@/lib/params";
import { PLANS, PRICE } from "@/lib/plans";
import { getViewer } from "@/lib/session";
export const metadata: Metadata = { title: "Plus", description: "Track more products, more often. Scores and discount checks stay free." };
const { free: F, plus: P } = PLANS;
const ROWS = [["Tracked products", F.tracked, P.tracked], ["Price checks", "Daily", "Every 6 hours"], ["Price history", `${F.historyDays} days`, "1 year"], ["Assistant messages a day", F.aiPerDay, P.aiPerDay], ["Photo searches a day", F.imagePerDay, P.imagePerDay], ["Watchlists and Ghost Lists", `${F.lists} of each`, `${P.lists} of each`]] as const;

export default async function Plus({ searchParams }: PageProps<"/plus">) {
  const v = await getViewer(), sp = await searchParams, open = billingConfigured(), bad = one(sp.problem), m = (n: number) => formatMoney(n, PRICE.currency), s = v?.subscription, end = s?.currentPeriodEnd?.toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <PageHead title={v?.plan === "plus" ? "You're on Plus" : "Plus tracks more, more often"}>Ghost Scores, discount checks and commission labels are free for everyone and always will be. Plus pays for the extra checking.</PageHead>
      {bad && <Notice tone="bad" className="mb-8">{bad === "closed" ? "Plus isn't open yet." : "We couldn't open the payment page. You haven't been charged. Try again in a minute."}</Notice>}
      {one(sp.welcome) && <Notice className="mb-8">{v?.plan === "plus" ? "Payment received. Plus is active." : "Payment received. Plus switches on as soon as our payment provider confirms it, usually within a minute. Reload to check."}</Notice>}
      {v?.plan === "plus" ? <div className="panel p-6"><p className="text-soft">{s?.status === "past_due" ? `Your last payment failed. Update your card before ${end} to keep Plus.` : s?.cancelAtPeriodEnd ? `Cancelled. Plus stays on until ${end}.` : `Renews ${s?.interval === "year" ? "yearly" : "monthly"}, next on ${end}.`}</p><form method="post" action="/api/stripe/portal" className="mt-5"><Button type="submit" variant="primary">Change card, plan or cancel</Button></form></div> : (
        <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <table className="w-full text-left"><caption className="sr-only">Free and Plus compared</caption><thead><tr className="text-muted"><td /><th scope="col" className="pb-4 font-normal">Free</th><th scope="col" className="pb-4 font-medium text-accent">Plus</th></tr></thead><tbody>{ROWS.map(([k, a, b]) => <tr key={k} className="border-t border-line"><th scope="row" className="py-4 pr-4 font-normal text-soft">{k}</th><td className="tnum py-4 pr-4 text-muted">{a}</td><td className="tnum py-4 font-medium">{b}</td></tr>)}<tr className="border-t border-line"><th scope="row" className="py-4 pr-4 font-normal text-soft">Every score, check and comparison</th>{[0, 1].map((i) => <td key={i} className="py-4"><Check size={19} aria-label="Included" className={i ? "text-accent" : "text-muted"} /></td>)}</tr></tbody></table>
          <div className="panel h-fit p-6">
            <p className="price text-5xl">{m(PRICE.yearly)}</p><p className="mt-3 text-soft">a year, which works out to {m(Math.round(PRICE.yearly / 12))} a month</p><p className="mt-1 text-sm text-muted">Or {m(PRICE.monthly)} month to month. CAD, plus tax.</p>
            {open ? v ? <form method="post" action="/api/stripe/checkout" className="mt-6 space-y-2.5"><Button type="submit" name="interval" value="year" variant="primary" className="w-full">Get Plus for a year</Button><Button type="submit" name="interval" value="month" className="w-full">Pay monthly</Button></form> : <ButtonLink href="/signup?next=/plus" variant="primary" className="mt-6 w-full">Create an account first</ButtonLink>
              : <div className="mt-6 border-t border-line pt-5"><p className="mb-3 text-soft">Plus isn&apos;t open yet. Leave your email and we&apos;ll write once, when it is.</p><Waitlist compact initial={v?.email} /></div>}
            {open && <p className="mt-4 text-sm text-muted">Cancel anytime. You keep Plus until the period you paid for ends.</p>}
          </div>
        </div>
      )}
      <Section title="How we make money" className="mt-16"><div className="prose-pg measure"><p>From Plus, and from commission when you buy through some store links. Links that can pay us say so. Our scoring code has no input for commission, so a paying store can&apos;t score or rank higher.</p></div></Section>
    </>
  );
}

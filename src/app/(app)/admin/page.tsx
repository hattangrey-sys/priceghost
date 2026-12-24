import type { Metadata } from "next";
import { desc, eq, gte, inArray, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ResolveReport } from "./resolve";
import { PageHead, Section } from "@/components/shell/page";
import { db, schema as t } from "@/db";
import { aiConfigured } from "@/lib/ai/client";
import { billingConfigured } from "@/lib/billing";
import { emailConfigured } from "@/lib/email";
import { env } from "@/lib/env";
import { pushConfigured } from "@/lib/push";
import { getViewer } from "@/lib/session";
import { hasStoreEndpoint } from "@/lib/trust/service";
import { feedConfigs, liveSources } from "@/lib/sources/registry";
export const metadata: Metadata = { title: "Analytics" };
export default async function Admin() {
  const v = await getViewer();
  if (!v?.isAdmin) notFound();
  const since = sql`now() - interval '30 days'`;
  const [ev, clicks, jobs, users, plus, tracked, wait, reports, codes, live] = await Promise.all([
    db.select({ name: t.events.name, week: sql<number>`count(*) filter (where created_at > now() - interval '7 days')::int`, month: sql<number>`count(*)::int` }).from(t.events).where(gte(t.events.createdAt, since)).groupBy(t.events.name).orderBy(desc(sql`3`)),
    db.select({ d: t.affiliateClicks.retailerDomain, n: sql<number>`count(*)::int`, paid: sql<number>`count(*) filter (where affiliate)::int` }).from(t.affiliateClicks).where(gte(t.affiliateClicks.createdAt, since)).groupBy(t.affiliateClicks.retailerDomain).orderBy(desc(sql`2`)).limit(12),
    db.select().from(t.jobRuns).orderBy(desc(t.jobRuns.createdAt)).limit(12), db.$count(t.user), db.$count(t.subscriptions, sql`status in ('active','trialing')`), db.$count(t.watchItems), db.$count(t.waitlist),
    db.select({ r: t.dealReports, shop: t.retailers.name, title: t.listings.title, url: t.listings.url }).from(t.dealReports).leftJoin(t.retailers, eq(t.retailers.id, t.dealReports.retailerId)).leftJoin(t.listings, eq(t.listings.id, t.dealReports.listingId)).where(inArray(t.dealReports.status, ["open", "needs_review"])).orderBy(desc(t.dealReports.createdAt)).limit(30),
    db.select({ r: t.couponAttempts.result, n: sql<number>`count(*)::int` }).from(t.couponAttempts).where(gte(t.couponAttempts.createdAt, since)).groupBy(t.couponAttempts.result), db.$count(t.deals, sql`status = 'live'`),
  ]);
  const services: [string, boolean, string][] = [...liveSources().map((s): [string, boolean, string] => [`Prices: ${s.label}`, true, ""]), ["Prices: eBay", !!env.ebay.clientId, "EBAY_CLIENT_ID, EBAY_CLIENT_SECRET"], ["Affiliate feeds", feedConfigs().length > 0, "AFFILIATE_FEEDS_JSON"], ["Coupons: store carts", liveSources().some((s) => hasStoreEndpoint(s.id)), "a Shopify price source"], ["Coupons: Impact", !!env.impact.sid, "IMPACT_ACCOUNT_SID, IMPACT_AUTH_TOKEN"], ["Coupons: Awin", !!env.awin.token, "AWIN_PUBLISHER_ID, AWIN_API_TOKEN"], ["AI", aiConfigured(), "ANTHROPIC_API_KEY"], ["Email", emailConfigured(), "RESEND_API_KEY, EMAIL_FROM"], ["Push", pushConfigured(), "VAPID keys"], ["Payments", billingConfigured(), "STRIPE_* (4 values)"], ["Barcode names", env.upcitemdb.enabled, "UPCITEMDB_ENABLED or UPCITEMDB_KEY"]];
  const th = "py-2 pr-4 text-left font-normal text-muted", td = "tnum py-2.5 pr-4 border-t border-line";
  return <><PageHead title="Analytics">Counts only. No event is linked to a person, and search text is never recorded here.</PageHead>
    <dl className="grid grid-cols-2 gap-6 border-y border-line py-6 sm:grid-cols-4">{[["Accounts", users], ["Plus", plus], ["Tracked products", tracked], ["Waitlist", wait]].map(([k, n]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="price mt-2 text-3xl">{n}</dd></div>)}</dl>
    <Section title="Reports to look at" className="mt-12">{reports.length ? <ul className="divide-y divide-line rounded-card border border-line">{reports.map(({ r, shop, title, url }) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4"><div className="min-w-0 flex-1 basis-72"><p className="font-medium">{r.kind.replaceAll("_", " ")}{shop && ` at ${shop}`}</p>{title && <a href={url!} target="_blank" rel="noopener nofollow" className="link text-sm">{title}</a>}<p className="text-sm text-muted">{r.outcome ?? "Not checked yet"}{r.note && <>. They wrote: &ldquo;{r.note}&rdquo;</>}</p></div><ResolveReport id={r.id} /></li>)}</ul> : <p className="text-muted">Nothing needs a person right now.</p>}
      <p className="mt-3 text-sm text-muted">{live} deals live. Codes tried in 30 days: {codes.length ? codes.map((c) => `${c.n} ${c.r.replaceAll("_", " ")}`).join(", ") : "none"}.</p></Section>
    <div className="mt-12 grid gap-12 lg:grid-cols-2"><Section title="Activity"><table className="w-full"><thead><tr><th className={th}>Event</th><th className={th}>7 days</th><th className={th}>30 days</th></tr></thead><tbody>{ev.map((e) => <tr key={e.name}><td className={td}>{e.name.replaceAll("_", " ")}</td><td className={td}>{e.week}</td><td className={td}>{e.month}</td></tr>)}</tbody></table></Section>
      <Section title="Store clicks, 30 days" className="mt-0"><table className="w-full"><thead><tr><th className={th}>Store</th><th className={th}>Clicks</th><th className={th}>Can pay us</th></tr></thead><tbody>{clicks.map((c) => <tr key={c.d}><td className={td}>{c.d}</td><td className={td}>{c.n}</td><td className={td}>{c.paid}</td></tr>)}</tbody></table></Section>
      <Section title="Services" className="mt-0"><ul>{services.map(([k, on, need]) => <li key={k} className="flex justify-between gap-4 border-t border-line py-2.5"><span>{k}</span><span className={on ? "text-accent" : "text-right text-sm text-muted"}>{on ? "Connected" : `Needs ${need}`}</span></li>)}</ul></Section>
      <Section title="Recent jobs" className="mt-0"><ul>{jobs.map((j) => <li key={j.id} className="border-t border-line py-2.5"><span className={j.ok ? "" : "text-bad"}>{j.job}{!j.ok && " failed"}</span><span className="ml-3 text-sm text-muted">{j.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC, {j.durationMs} ms</span><span className="block text-sm break-all text-muted">{JSON.stringify(j.detail)}</span></li>)}</ul>{!jobs.length && <p className="text-muted">No job has run. Set up the cron calls in docs/DEPLOYMENT.md.</p>}</Section></div></>;
}

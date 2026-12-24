import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { ShareLink, SignOut } from "./tools";
import { PageHead, Section } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { db, schema as t } from "@/db";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { MAX_REFERRAL_BONUS, REFERRAL_BONUS } from "@/lib/plans";
import { requireViewer } from "@/lib/session";
import { MARKETS, type Market } from "@/lib/sources/types";
export const metadata: Metadata = { title: "Profile" };
export default async function Profile() {
  const v = await requireViewer("/profile"), [tracked, checks, friends] = await Promise.all([db.$count(t.watchItems, eq(t.watchItems.userId, v.id)), db.$count(t.shopperReports, eq(t.shopperReports.userId, v.id)), db.$count(t.profiles, eq(t.profiles.referredBy, v.id))]);
  const [{ best }] = await db.select({ best: sql<number>`coalesce(sum(greatest(((data->>'from')::int - (data->>'to')::int), 0)), 0)::int` }).from(t.notifications).where(eq(t.notifications.userId, v.id));
  const cur = MARKETS[v.profile.market as Market].currency, links = [["/settings", "Settings", "Country, stores, alerts, privacy"], ["/lists", "Ghost Lists", "Buy several things for less"], ["/assistant", "AI assistant", "Describe what you need"], ["/compare", "Compare", "Products side by side"], ["/help", "Help", "Answers and contact"], ["/how-it-works", "How scoring works", "The full method"], ...(v.isAdmin ? [["/admin", "Analytics", "Usage and job health"]] : [])];
  return <><PageHead title={v.name} aside={<SignOut />}>{v.email}{!v.emailVerified && <span className="text-warn"> (not confirmed)</span>}</PageHead>
    <dl className="grid grid-cols-3 gap-4 border-y border-line py-6">{[["Watching", tracked], ["Price checks", checks], ["Drops found", formatMoney(best, cur, { whole: true })]].map(([k, n]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="price mt-2 text-2xl sm:text-3xl">{n}</dd></div>)}</dl>
    <p className="mt-2 text-sm text-muted">&ldquo;Drops found&rdquo; adds up how far prices fell in the alerts we sent you. It isn&apos;t money you&apos;ve necessarily saved.</p>
    <Section title={v.plan === "plus" ? "You're on Plus" : "You're on the free plan"} className="mt-12"><p className="measure text-soft">{v.plan === "plus" ? "500 tracked products, checks every six hours and a year of history." : `${v.limits.tracked} tracked products, checked daily. Every score and discount check is included.`}</p><ButtonLink href="/plus" className="mt-4" variant={v.plan === "plus" ? "secondary" : "primary"}>{v.plan === "plus" ? "Manage plan" : "See Plus"}</ButtonLink></Section>
    <Section title="Invite a friend"><p className="measure mb-4 text-soft">You each get {REFERRAL_BONUS} more tracked products when they join, up to {MAX_REFERRAL_BONUS} for you. {friends > 0 && `${friends} ${friends === 1 ? "friend has" : "friends have"} joined.`}</p><ShareLink url={`${env.appUrl}/r/${v.profile.referralCode}`} /></Section>
    <Section title="More"><ul className="grid divide-y divide-line border-y border-line">{links.map(([h, l, d]) => <li key={h}><Link href={h} className="flex min-h-16 items-center justify-between gap-4 hover:text-accent"><span>{l}</span><span className="text-right text-sm text-muted">{d}</span></Link></li>)}</ul></Section></>;
}

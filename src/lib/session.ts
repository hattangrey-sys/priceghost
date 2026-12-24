import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema as t } from "@/db";
import { auth } from "./auth";
import { env } from "./env";
import { PLANS, planFromSubscription, type Plan } from "./plans";
import { regionOf, type Region } from "./pricing";
import { MARKETS, type Market } from "./sources/types";

export type Viewer = {
  id: string; name: string; email: string; emailVerified: boolean; plan: Plan; isAdmin: boolean;
  limits: { tracked: number; aiPerDay: number; imagePerDay: number; lists: number; historyDays: number };
  profile: typeof t.profiles.$inferSelect; subscription: typeof t.subscriptions.$inferSelect | null;
};

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const s = await auth().api.getSession({ headers: await headers() });
  if (!s) return null;
  const [row] = await db.select({ p: t.profiles, s: t.subscriptions }).from(t.profiles).leftJoin(t.subscriptions, eq(t.subscriptions.userId, t.profiles.userId)).where(eq(t.profiles.userId, s.user.id));
  if (!row) return null;
  const plan = planFromSubscription(row.s ?? undefined);
  const l = PLANS[plan];
  return {
    id: s.user.id, name: s.user.name, email: s.user.email, emailVerified: s.user.emailVerified, plan,
    // Admin rights need a confirmed address, or anyone could sign up as the owner.
    isAdmin: s.user.emailVerified && env.adminEmails.includes(s.user.email.toLowerCase()),
    limits: { ...l, tracked: l.tracked + row.p.bonusTracked }, profile: row.p, subscription: row.s,
  };
});

export async function requireViewer(next: string): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect(`/login?next=${encodeURIComponent(next)}`);
  return v;
}

export const getMarket = cache(async (): Promise<Market> => {
  const v = await getViewer();
  const m = v?.profile.market ?? (await cookies()).get("pg_market")?.value;
  return m && m in MARKETS ? (m as Market) : "CA";
});

/** The province used for delivery and tax estimates. */
export const getRegion = cache(async (): Promise<Region> => regionOf(await getMarket(), (await cookies()).get("pg_region")?.value));

/** Only same-site paths, so ?next= can't send people elsewhere. */
export const safeNext = (n: unknown) => (typeof n === "string" && /^\/(?![/\\])[^\s\\]*$/.test(n) ? n : "/home");

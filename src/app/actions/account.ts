"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { act, fail, Id, type Result } from "@/lib/action";
import { CATEGORIES } from "@/lib/catalog/query";
import { track } from "@/lib/events";
import { pushConfigured } from "@/lib/push";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getViewer } from "@/lib/session";
import { MARKETS } from "@/lib/sources/types";

const Market = z.enum(Object.keys(MARKETS) as [keyof typeof MARKETS]);
const Prefs = z.object({
  name: z.string().trim().min(1, "Enter your name").max(60, "Keep it under 60 characters"), market: Market,
  interests: z.array(z.enum(CATEGORIES.map((c) => c.slug) as [string])).max(CATEGORIES.length), preferredRetailers: z.array(z.string().trim().toLowerCase().max(100)).max(30),
  includeUsed: z.boolean(), emailAlerts: z.boolean(), pushAlerts: z.boolean(), personalize: z.boolean(),
}).partial();

export async function savePreferences(input: unknown): Promise<Result> {
  return act(Prefs, input, async (v, d) => {
    const { name, ...profile } = d;
    if (name) await db.update(t.user).set({ name }).where(eq(t.user.id, v.id));
    if (Object.keys(profile).length) await db.update(t.profiles).set(profile).where(eq(t.profiles.userId, v.id));
    // Turning personalisation off also forgets what it was based on.
    if (profile.personalize === false) { await db.delete(t.productViews).where(eq(t.productViews.userId, v.id)); await db.delete(t.searchHistory).where(eq(t.searchHistory.userId, v.id)); }
    revalidatePath("/", "layout");
    return { ok: true };
  });
}
export async function finishOnboarding(input: unknown): Promise<Result> {
  return act(Prefs.pick({ market: true, interests: true, emailAlerts: true }), input, async (v, d) => {
    await db.update(t.profiles).set({ ...d, onboardedAt: new Date() }).where(eq(t.profiles.userId, v.id));
    revalidatePath("/", "layout");
    return { ok: true };
  });
}
export async function setMarket(input: unknown): Promise<Result> {
  const m = Market.safeParse(input);
  if (!m.success) return fail("Choose a country from the list.");
  const v = await getViewer();
  if (v) await db.update(t.profiles).set({ market: m.data }).where(eq(t.profiles.userId, v.id));
  (await cookies()).set("pg_market", m.data, { maxAge: 31536000, sameSite: "lax", path: "/" });
  revalidatePath("/", "layout");
  return { ok: true };
}
export async function clearHistory(): Promise<Result> {
  return act(z.any(), null, async (v) => {
    await db.delete(t.productViews).where(eq(t.productViews.userId, v.id)); await db.delete(t.searchHistory).where(eq(t.searchHistory.userId, v.id));
    revalidatePath("/home");
    return { ok: true };
  });
}
const Endpoint = z.url({ protocol: /^https$/ }).max(1000).refine((u) => /(\.googleapis\.com|\.mozilla\.com|\.windows\.com|\.apple\.com)$/.test(new URL(u).hostname), "This browser's push service isn't supported");
export async function savePush(input: unknown): Promise<Result> {
  return act(z.object({ endpoint: Endpoint, keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }), input, async (v, d) => {
    if (!pushConfigured()) return fail("Push alerts aren't set up on this server yet.");
    await db.insert(t.pushSubscriptions).values({ userId: v.id, endpoint: d.endpoint, ...d.keys }).onConflictDoUpdate({ target: t.pushSubscriptions.endpoint, set: { userId: v.id, ...d.keys } });
    await db.update(t.profiles).set({ pushAlerts: true }).where(eq(t.profiles.userId, v.id));
    revalidatePath("/settings");
    return { ok: true };
  });
}
export async function removePush(input: unknown): Promise<Result> {
  return act(z.object({ endpoint: z.string().max(1000).nullable() }), input, async (v, d) => {
    if (d.endpoint) await db.delete(t.pushSubscriptions).where(and(eq(t.pushSubscriptions.userId, v.id), eq(t.pushSubscriptions.endpoint, d.endpoint)));
    await db.update(t.profiles).set({ pushAlerts: false }).where(eq(t.profiles.userId, v.id));
    revalidatePath("/settings");
    return { ok: true };
  });
}
export async function deleteConversation(input: unknown): Promise<Result> {
  return act(z.object({ id: Id }), input, async (v, d) => {
    await db.delete(t.aiConversations).where(and(eq(t.aiConversations.id, d.id), eq(t.aiConversations.userId, v.id)));
    revalidatePath("/assistant");
    return { ok: true };
  });
}
export async function joinWaitlist(input: unknown): Promise<Result> {
  const p = z.object({ email: z.email("Enter an email address like you@example.com").max(200), ref: z.string().regex(/^[a-z0-9]{6,12}$/).nullable().optional().catch(null) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  if (!(await rateLimit(`waitlist:${await callerKey()}`, 5, 3600)).ok) return fail("Too many tries. Wait an hour and try again.");
  const email = p.data.email.toLowerCase();
  // Always the same answer, so this can't be used to find out who has joined.
  await db.insert(t.waitlist).values({ email, code: randomBytes(5).toString("hex"), referredBy: p.data.ref ?? null }).onConflictDoNothing();
  track("waitlist_join");
  return { ok: true };
}

import "server-only";
import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { and, eq, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, schema } from "@/db";
import { emailConfigured, devMailbox, sendMail } from "./email";
import { env } from "./env";
import { buildUrls } from "./site";
import { MAX_REFERRAL_BONUS, REFERRAL_BONUS } from "./plans";

function build() {
  if (env.isProd && process.env.NEXT_PHASE !== "phase-production-build" && env.authSecret.length < 32) throw new Error("BETTER_AUTH_SECRET must be at least 32 characters.");
  return betterAuth({
    baseURL: env.appUrl,
    trustedOrigins: buildUrls(),
    secret: env.authSecret || "development-only-secret-do-not-deploy",
    database: drizzleAdapter(db, { provider: "pg", schema: { ...schema, rateLimit: schema.rateLimit } }),
    emailAndPassword: {
      enabled: true, minPasswordLength: 10, maxPasswordLength: 128, revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({ to: user.email, subject: "Reset your PriceGhost password", heading: "Reset your password", body: ["Use the button below to choose a new password. The link works for one hour.", "If you didn't ask for this, you can ignore this email."], button: { label: "Choose a new password", href: url } });
      },
    },
    emailVerification: {
      sendOnSignUp: emailConfigured() || devMailbox(), autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendMail({ to: user.email, subject: "Confirm your email", heading: "Confirm your email", body: ["Confirm this address so we can send you price alerts."], button: { label: "Confirm email", href: url } });
      },
    },
    user: { deleteUser: { enabled: true, beforeDelete: async (u) => {
      // Deleting the account would orphan a subscription that keeps charging.
      const [s] = await db.select({ status: schema.subscriptions.status, ending: schema.subscriptions.cancelAtPeriodEnd }).from(schema.subscriptions).where(eq(schema.subscriptions.userId, u.id));
      if (s && !s.ending && ["active", "trialing", "past_due"].includes(s.status)) throw new APIError("BAD_REQUEST", { message: "Cancel Plus first, then delete your account." });
    } } },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: process.env.AUTH_RATE_LIMIT !== "0", storage: "database", window: 60, max: 60, customRules: { "/sign-in/email": { window: 60, max: 6 }, "/sign-up/email": { window: 3600, max: 10 }, "/request-password-reset": { window: 3600, max: 5 } } },
    advanced: { useSecureCookies: env.appUrl.startsWith("https://"), ...(process.env.RENDER ? { ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] } } : {}) },
    databaseHooks: {
      user: { create: { after: async (u) => {
        const code = (await cookies().catch(() => null))?.get("pg_ref")?.value;
        const [ref] = code && /^[a-z0-9]{6,12}$/.test(code) ? await db.select({ userId: schema.profiles.userId }).from(schema.profiles).where(eq(schema.profiles.referralCode, code)) : [];
        await db.insert(schema.profiles).values({ userId: u.id, referralCode: randomBytes(5).toString("hex"), referredBy: ref?.userId ?? null, bonusTracked: ref ? REFERRAL_BONUS : 0 }).onConflictDoNothing();
        await db.insert(schema.watchlists).values({ userId: u.id, name: "Watching" }).onConflictDoNothing();
        if (ref) await db.update(schema.profiles).set({ bonusTracked: sql`least(${schema.profiles.bonusTracked} + ${REFERRAL_BONUS}, ${MAX_REFERRAL_BONUS})` }).where(and(eq(schema.profiles.userId, ref.userId), lt(schema.profiles.bonusTracked, MAX_REFERRAL_BONUS)));
      } } },
    },
    plugins: [nextCookies()],
  });
}
let instance: ReturnType<typeof build> | undefined;
export const auth = () => (instance ??= build());

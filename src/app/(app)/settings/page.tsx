import type { Metadata } from "next";
import { PageHead } from "@/components/shell/page";
import { db, schema as t } from "@/db";
import { devMailbox, emailConfigured } from "@/lib/email";
import { env } from "@/lib/env";
import { pushConfigured } from "@/lib/push";
import { requireViewer } from "@/lib/session";
import { Settings } from "./settings";
export const metadata: Metadata = { title: "Settings" };
export default async function SettingsPage() {
  const v = await requireViewer("/settings"), stores = await db.select({ name: t.retailers.name, domain: t.retailers.domain }).from(t.retailers).orderBy(t.retailers.name).limit(300);
  return <><PageHead title="Settings" /><Settings v={{ name: v.name, email: v.email, emailVerified: v.emailVerified, profile: v.profile, hasPlus: v.plan === "plus" }} stores={stores} mail={emailConfigured() || devMailbox()} pushKey={pushConfigured() ? env.vapid.publicKey : null} /></>;
}

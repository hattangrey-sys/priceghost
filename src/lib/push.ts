import "server-only";
import { eq } from "drizzle-orm";
import webpush from "web-push";
import { db, schema as t } from "@/db";
import { env } from "./env";

export const pushConfigured = () => !!env.vapid.publicKey && !!env.vapid.privateKey && !!env.vapid.subject;

export async function sendPush(userId: string, payload: { title: string; body: string; href: string }): Promise<number> {
  if (!pushConfigured()) return 0;
  webpush.setVapidDetails(env.vapid.subject, env.vapid.publicKey, env.vapid.privateKey);
  const subs = await db.select().from(t.pushSubscriptions).where(eq(t.pushSubscriptions.userId, userId));
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, timeout: 6000 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.delete(t.pushSubscriptions).where(eq(t.pushSubscriptions.id, s.id));
      else console.error("[push]", code ?? (e as Error).message);
    }
  }
  return sent;
}

import { eq } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { checkUnsubscribe } from "@/lib/jobs";

const page = (title: string, body: string, status = 200) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#080a09;color:#f5f7f4;font:16px/1.6 system-ui,sans-serif"><main style="max-width:26rem;padding:24px"><h1 style="font-weight:500;font-size:28px;margin:0 0 12px">${title}</h1>${body}</main>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
const read = (r: Request) => { const q = new URL(r.url).searchParams, u = q.get("u") ?? "", k = q.get("t") ?? ""; return checkUnsubscribe(u, k) ? u : null; };
const bad = () => page("This link doesn't work", `<p>It may have been cut off by your email app. You can turn alerts off in <a style="color:#b7ff4a" href="/settings">settings</a>.</p>`, 400);

/** Mail scanners open links on their own, so GET only asks. POST does it, which also suits one-click unsubscribe. */
export async function GET(r: Request) {
  return read(r) ? page("Turn off alert emails?", `<p>You'll still see price drops inside PriceGhost.</p><form method="post"><button style="margin-top:8px;padding:12px 20px;border:0;border-radius:10px;background:#b7ff4a;color:#0b0f08;font:600 16px system-ui">Turn off emails</button></form>`) : bad();
}
export async function POST(r: Request) {
  const u = read(r);
  if (!u) return bad();
  await db.update(t.profiles).set({ emailAlerts: false }).where(eq(t.profiles.userId, u));
  return page("Alert emails are off", `<p>You can turn them back on in <a style="color:#b7ff4a" href="/settings">settings</a>.</p>`);
}

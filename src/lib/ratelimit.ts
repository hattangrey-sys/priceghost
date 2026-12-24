import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Fixed window in Postgres, so the limit holds across serverless instances. */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<{ ok: boolean; remaining: number; retryAfter: number }> {
  const { rows } = await db.execute<{ count: number; reset: number }>(sql`
    insert into rate_limits (key, count, reset_at) values (${key}, 1, now() + make_interval(secs => ${windowSec}))
    on conflict (key) do update set
      count = case when rate_limits.reset_at < now() then 1 else rate_limits.count + 1 end,
      reset_at = case when rate_limits.reset_at < now() then now() + make_interval(secs => ${windowSec}) else rate_limits.reset_at end
    returning count, ceil(extract(epoch from reset_at - now()))::int as reset`);
  const r = rows[0];
  return { ok: r.count <= limit, remaining: Math.max(0, limit - r.count), retryAfter: Math.max(1, r.reset) };
}

/** Salted hash of the caller's address. We never store the address itself. */
export async function callerKey(userId?: string | null): Promise<string> {
  if (userId) return `u:${userId}`;
  const h = await headers();
  // Render sits behind Cloudflare, which sets this itself. Elsewhere a visitor could make it up.
  const ip = (process.env.RENDER && h.get("cf-connecting-ip")) || (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local");
  return `ip:${createHash("sha256").update(`${process.env.BETTER_AUTH_SECRET}:${ip}`).digest("hex").slice(0, 24)}`;
}

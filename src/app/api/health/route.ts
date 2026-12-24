import { sql } from "drizzle-orm";
import { db } from "@/db";
export async function GET() {
  const start = Date.now();
  try { await db.execute(sql`select 1`); return Response.json({ ok: true, db: Date.now() - start }, { headers: { "cache-control": "no-store" } }); }
  catch { return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } }); }
}

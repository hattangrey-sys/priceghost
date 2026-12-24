import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const g = globalThis as unknown as { __pgPool?: Pool };

function pool() {
  if (!g.__pgPool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
    g.__pgPool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_MAX ?? 8) });
  }
  return g.__pgPool;
}

let instance: NodePgDatabase<typeof schema> | undefined;
/** Lazy so that `next build` never needs a database. */
export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_t, prop) {
    instance ??= drizzle(pool(), { schema });
    const v = Reflect.get(instance, prop);
    return typeof v === "function" ? v.bind(instance) : v;
  },
});
export { schema };

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

async function main() {
  const url = process.env.DATABASE_URL!;
  if (!/_e2e(\?|$)/.test(url)) throw new Error("Refusing to wipe a database whose name doesn't end in _e2e");
  const admin = new URL(url), name = admin.pathname.slice(1);
  admin.pathname = "/postgres";
  const c = new Client({ connectionString: admin.href });
  await c.connect();
  if (!(await c.query("select 1 from pg_database where datname = $1", [name])).rowCount) await c.query(`create database "${name}"`);
  await c.end();
  const pool = new Pool({ connectionString: url, max: 1 });
  await pool.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}
main();

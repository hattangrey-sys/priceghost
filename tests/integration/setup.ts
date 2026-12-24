import { spawn } from "node:child_process";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://ghost:ghost@127.0.0.1:5432/priceghost_test";
  if (!/_test(\?|$)/.test(url)) throw new Error("Refusing to wipe a database whose name doesn't end in _test");
  const pool = new Pool({ connectionString: url, max: 1 });
  await pool.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
  const server = spawn("npx", ["tsx", "tests/fixtures/server.ts"], { env: { ...process.env, FIXTURE_PORT: "4019" }, stdio: "ignore", detached: true });
  for (let i = 0; i < 100; i++) {
    if (await fetch("http://localhost:4019/health").then((r) => r.ok, () => false)) return () => { process.kill(-server.pid!); };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Fixture server did not start");
}

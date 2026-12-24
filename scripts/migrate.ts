/** Applies every pending migration in ./drizzle. Safe to run repeatedly. */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
config({ path: ".env.local", quiet: true });
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
migrate(drizzle(pool), { migrationsFolder: "./drizzle" }).then(() => console.log("Database is up to date.")).finally(() => pool.end());

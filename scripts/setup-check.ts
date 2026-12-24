/** What a hosted copy can't start without, in words someone new to hosting can act on. Returns the problems. */
export function setupProblems(e: Record<string, string | undefined>): string[] {
  const out: string[] = [], db = e.DATABASE_URL?.trim() ?? "";
  if (!db) out.push("DATABASE_URL is missing. Copy the connection string from your database (Neon calls it that too).");
  else if (!/^postgres(ql)?:\/\//.test(db)) out.push('DATABASE_URL should start with "postgresql://". Paste only the address, without "psql" or quote marks.');
  if ((e.BETTER_AUTH_SECRET ?? "").length < 32) out.push("BETTER_AUTH_SECRET is missing or too short. Use at least 32 random characters.");
  if ((e.CRON_SECRET ?? "").length < 16) out.push("CRON_SECRET is missing or too short. Use at least 16 random characters.");
  else if (!/^[\x21-\x7e]+$/.test(e.CRON_SECRET!)) out.push("CRON_SECRET can only use letters, numbers and symbols, with no spaces.");
  if (e.FIXTURE_CATALOG_URL) out.push("FIXTURE_CATALOG_URL is for tests only. Remove it, or shoppers will see invented products.");
  return out;
}

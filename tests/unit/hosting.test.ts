import { describe, expect, it } from "vitest";
import { buildUrls, siteUrl } from "@/lib/site";
import { setupProblems } from "../../scripts/setup-check";
import vercel from "../../vercel.json";

describe("the site's own address", () => {
  it("prefers APP_URL, then Vercel's, then localhost", () => {
    expect(siteUrl({ APP_URL: "https://priceghost.ca/", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" })).toBe("https://priceghost.ca");
    expect(siteUrl({ APP_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" })).toBe("https://x.vercel.app");
    expect(siteUrl({ RENDER_EXTERNAL_URL: "https://priceghost.onrender.com" })).toBe("https://priceghost.onrender.com");
    expect(siteUrl({})).toBe("http://localhost:3000");
    expect(buildUrls({ VERCEL_URL: "x-abc.vercel.app" })).toEqual(["https://x-abc.vercel.app"]);
  });
});
describe("setup check", () => {
  const ok = { DATABASE_URL: "postgresql://u:p@h/db?sslmode=require", BETTER_AUTH_SECRET: "a".repeat(32), CRON_SECRET: "b".repeat(16) };
  it("passes a complete setup", () => expect(setupProblems(ok)).toEqual([]));
  it.each([
    [{ DATABASE_URL: "" }, /missing/], [{ DATABASE_URL: "psql 'postgresql://u:p@h/db'" }, /without "psql"/],
    [{ BETTER_AUTH_SECRET: "short" }, /32/], [{ CRON_SECRET: undefined }, /16/], [{ CRON_SECRET: "has a space in it here" }, /no spaces/],
    [{ FIXTURE_CATALOG_URL: "http://x" }, /tests only/],
  ])("explains %o", (change, why) => { const p = setupProblems({ ...ok, ...change }); expect(p).toHaveLength(1); expect(p[0]).toMatch(why); });
  it("never repeats a secret back", () => expect(setupProblems({ DATABASE_URL: "psql 'postgresql://u:hunter2@h/db'", BETTER_AUTH_SECRET: "tiny-secret" }).join()).not.toMatch(/hunter2|tiny-secret/));
});
describe("Vercel's free plan", () => {
  it("runs every job at most once a day", () => { for (const c of vercel.crons) expect(c.schedule).toMatch(/^\d+ \d+ \* \* \*$/); });
});

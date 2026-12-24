import { defineConfig, devices } from "@playwright/test";

const PORT = 3100, FX = 4020, base = `http://localhost:${PORT}`;
export const E2E_DB = process.env.E2E_DATABASE_URL ?? "postgres://ghost:ghost@127.0.0.1:5432/priceghost_e2e";
// Set PW_CHROMIUM to use a browser that is already installed instead of the one Playwright downloads.
const camera = { executablePath: process.env.PW_CHROMIUM || undefined, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${process.cwd()}/tests/fixtures/barcode.mjpeg`] };

/** Runs the production build (run `npm run build` first) against an invented catalogue and its own database. */
export default defineConfig({
  testDir: "tests/e2e", fullyParallel: true, forbidOnly: !!process.env.CI, retries: 0, workers: 4, timeout: 40_000, expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: base, permissions: ["camera"], launchOptions: camera, locale: "en-CA" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"], testIgnore: /state\.spec/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /(a11y|phone)\.spec/ },
    // Breaks the shared price source on purpose, so it runs alone after everything else.
    { name: "outage", use: devices["Desktop Chrome"], testMatch: /state\.spec/, dependencies: ["desktop", "phone"], fullyParallel: false, workers: 1 },
  ],
  webServer: [
    { command: "npx tsx tests/fixtures/server.ts", url: `http://localhost:${FX}/health`, env: { FIXTURE_PORT: String(FX) } },
    { command: `npx tsx tests/e2e/reset-db.ts && npx next start -p ${PORT}`, url: `${base}/api/health`, timeout: 60_000, env: {
      DATABASE_URL: E2E_DB, APP_URL: base, FIXTURE_CATALOG_URL: `http://localhost:${FX}/mcp`, BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e", CRON_SECRET: "e2e-only-cron-secret", DEV_MAILBOX: "1", ADMIN_EMAILS: "", ANTHROPIC_API_KEY: "", RESEND_API_KEY: "", STRIPE_SECRET_KEY: "",
    } },
  ],
});

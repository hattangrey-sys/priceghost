import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": path.resolve("src"), "server-only": path.resolve("tests/fixtures/empty.ts") } },
  test: { projects: [
    { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
    { extends: true, test: { name: "integration", include: ["tests/integration/**/*.test.ts"], globalSetup: "tests/integration/setup.ts", fileParallelism: false, testTimeout: 20_000, hookTimeout: 30_000,
      env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://ghost:ghost@127.0.0.1:5432/priceghost_test", FIXTURE_CATALOG_URL: "http://localhost:4019/mcp", BETTER_AUTH_SECRET: "integration-test-secret-integration-test", DEV_MAILBOX: "1", APP_URL: "http://localhost:3000" } } },
  ] },
});

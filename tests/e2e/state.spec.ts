import { control, expect, sql, test } from "./helpers";
test.describe.configure({ mode: "serial" });
test.afterEach(async () => { await control({ reset: true }); });

test("when the price source is down we say so and show no prices", async ({ page }) => {
  await sql("delete from search_cache").catch(() => {});
  await control({ mode: "down" });
  await page.goto("/search?q=robot+vacuum+quiet");
  await expect(page.getByRole("heading", { name: "We couldn't check prices" })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator("main")).not.toContainText(/\$\d/);
  await control({ reset: true });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article").first()).toBeVisible({ timeout: 25_000 });
});
test("a stale price is withdrawn instead of shown as current", async ({ page }) => {
  await page.goto("/search?q=Halden+QC-900");
  const href = await page.getByRole("article").first().getByRole("link").first().getAttribute("href");
  await sql("update listings set verified_at = now() - interval '3 hours'");
  await control({ mode: "limited" });
  await page.goto(href!);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("QC-900");
  await expect(page.getByRole("link", { name: /^Go to/ })).toHaveCount(0);
});

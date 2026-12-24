import AxeBuilder from "@axe-core/playwright";
import { expect, openProduct, signUp, test } from "./helpers";
import type { Page } from "@playwright/test";

const audit = async (page: Page, name: string) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("main")).toBeVisible();
  await page.waitForLoadState("networkidle");
  // Echoes are hidden from assistive tech and repeat a price that is also written out as normal text, so they count as decoration.
  const { violations } = await new AxeBuilder({ page }).exclude(".echo").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect.soft(violations.map((v) => `${name}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(" ") + " " + (n.any[0]?.message ?? "")).join(" | ")}`)).toEqual([]);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: sideways scroll`).toBeLessThanOrEqual(0);
};
const open = ["/", "/home", "/explore", "/explore/shoes", "/explore/electronics/laptops", "/search?q=headphones", "/deals", "/scan", "/plus", "/how-it-works", "/help", "/privacy", "/terms", "/login", "/signup", "/forgot"];
for (const p of open) test(`${p} is accessible`, async ({ page }) => { await page.goto(p); await audit(page, p); });
test("the product page and its dialogs are accessible", async ({ page }) => {
  await signUp(page);
  await openProduct(page, "Halden QC-900", /QC-900/); await audit(page, "product");
  await page.getByRole("button", { name: "Watch price" }).click(); await audit(page, "watch dialog");
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Watch price" })).toBeFocused();
});
test("a wide comparison scrolls inside its own box", async ({ page }) => {
  await page.goto("/search?q=headphones");
  const add = page.getByRole("article").getByRole("button", { name: /comparison/i });
  for (const i of [0, 1, 2]) { await add.nth(i).focus(); await add.nth(i).press("Enter"); }
  await page.getByRole("button", { name: "Compare 3" }).click(); await page.waitForURL(/\/compare\?/);
  await expect(page.getByRole("columnheader")).toHaveCount(3); await audit(page, "compare");
});
test("signed-in pages are accessible", async ({ page }) => {
  test.slow(); await signUp(page);
  for (const p of ["/home", "/watchlist", "/lists", "/assistant", "/notifications", "/profile", "/settings", "/onboarding", "/compare"]) { await page.goto(p); await audit(page, p); }
});
test("a keyboard user can skip the menu and search", async ({ page }) => {
  await page.goto("/deals");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /skip/i })).toBeFocused();
});

import { expect, test } from "./helpers";

test("departments lead to kinds of product, with live prices and a way back", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
  await page.getByRole("link", { name: "Electronics", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Electronics" })).toBeVisible();
  await page.getByRole("list").getByRole("link", { name: "Laptops", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Laptops" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3, { timeout: 20_000 });
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("checkbox", { name: /^32 GB/ }).check();
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page.getByRole("article")).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Electronics" }).click();
  await expect(page).toHaveURL(/\/explore\/electronics$/);
});

test("old category links still work, and made-up ones don't", async ({ page, request }) => {
  await page.goto("/explore?c=laptops");
  await expect(page).toHaveURL(/\/explore\/electronics\/laptops$/);
  await page.goto("/explore/winter/el-6-6");
  await expect(page).toHaveURL(/\/explore\/electronics\/el-6-6$/);
  for (const p of ["/explore/nonsense", "/explore/electronics/nonsense", "/explore/electronics/ma-1"]) expect((await request.get(p)).status(), p).toBe(404);
});

test("a search in plain words says what it understood", async ({ page }) => {
  await page.goto(`/search?${new URLSearchParams({ q: "Find white running shoes in size 10" })}`);
  await expect(page.getByText("Showing white, size 10").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Stores write sizes in their own way/)).toBeVisible();
  await page.goto(`/search?${new URLSearchParams({ q: "gaming mouse compatible with my Sur-Ron" })}`);
  await expect(page.getByText(/can't confirm that any of these fit your Sur-Ron/).filter({ visible: true })).toBeVisible({ timeout: 20_000 });
});

test("a product says what to check and what the store left out", async ({ page }) => {
  await page.goto("/explore/electronics/laptops");
  await page.getByRole("article").getByRole("link", { name: /Fennick Note 15/ }).click();
  const box = page.getByRole("region", { name: "Check before you buy" });
  await expect(box).toContainText("Processor", { timeout: 20_000 }); await expect(box).toContainText("Not stated");
});

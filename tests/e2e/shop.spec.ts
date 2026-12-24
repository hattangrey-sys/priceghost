import { cron, expect, openProduct, test } from "./helpers";

test("a budget in the search is understood, and accessories are left out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("noise cancelling headphones under $300");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForURL(/\/search\?q=/);
  await expect(page.getByText("Showing under $300")).toBeVisible();
  const cards = page.getByRole("article");
  await expect(cards.filter({ hasText: "QC-700" })).toBeVisible();
  await expect(cards.filter({ hasText: "QC-900 Wireless" })).toHaveCount(0);
  await expect(cards.filter({ hasText: "Carrying Case" })).toHaveCount(0);
});

test("an exact model search never presents a neighbour as the same item", async ({ page }) => {
  await page.goto("/search?q=Halden+QC-900");
  await expect(page.getByRole("heading", { name: "Similar products" })).toBeVisible();
  const similar = page.getByRole("article").filter({ hasText: "QC-700" });
  await expect(similar).toContainText("Similar, not the exact item");
  await expect(page.getByRole("article").filter({ hasText: "QC-900 Wireless" })).not.toContainText("Similar, not");
});

test("filters and sorting change the results and survive a reload", async ({ page }) => {
  await page.goto("/search?q=laptop");
  await page.getByRole("button", { name: /Filters/ }).click();
  await page.getByLabel("To", { exact: true }).fill("1000");
  await page.getByRole("button", { name: "Show results" }).click();
  await page.waitForURL(/max=1000/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Fennick Note 15");
  await page.reload();
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Filters (1)" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("article")).not.toHaveCount(1);
  await page.getByLabel("Sort by").selectOption("total");
  await page.waitForURL(/sort=total/);
  await expect(page.getByRole("article").first()).toContainText("Fennick Note 15");
});

test("a pasted store link finds the product", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("https://mapleandmain.example/products/halden-quiet-qc-900-wireless-noise-cancelling-headphones?utm_source=x");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "From your link" })).toBeVisible();
  await expect(page.getByRole("article").first()).toContainText("QC-900");
});

test("the product page ranks stores by cost and switches options", async ({ page }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  const rows = page.getByRole("region", { name: "Where to buy" }).getByRole("listitem");
  await expect(rows.first()).toContainText("Maple & Main");
  await expect(rows.first()).toContainText("$329.99");
  await expect(page.getByText(/Good Deal|Fair Price/).first()).toBeVisible();
  await page.getByRole("link", { name: /Sand/ }).click();
  // Harbour lists $399.99 but its cart adds $12 for delivery, so the store with free delivery comes first once both have answered.
  await expect(rows.filter({ hasText: "Harbour Electronics" })).toContainText("$399.99");
  await expect(rows.first()).toContainText("$409.99", { timeout: 15_000 });
  await expect(rows.filter({ hasText: "Maple & Main" })).toHaveCount(0);
});

test("a discount no other store backs up is called out", async ({ page }) => {
  await openProduct(page, "Orrin Pebble earbuds", /Pebble/);
  await expect(page.getByText(/Claims 60% off, which looks inflated/)).toBeVisible();
});

test("a price check compares what the shopper is seeing", async ({ page }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  await page.getByLabel("Price you're seeing").fill("429.99");
  await page.getByRole("button", { name: "Check price" }).click();
  await expect(page.getByText("Don't pay $429.99 yet.")).toBeVisible();
  await expect(page.getByText("$100.00 less")).toBeVisible();
  await page.getByLabel("Price you're seeing").fill("279");
  await page.getByRole("button", { name: "Check price" }).click();
  await expect(page.getByText("We didn't find it cheaper anywhere.")).toBeVisible();
  await page.getByLabel("Price you're seeing").fill("abc");
  await page.getByRole("button", { name: "Check price" }).click();
  await expect(page.getByRole("region", { name: "Seeing a different price?" }).getByRole("alert")).toBeVisible();
});

test("the price typed on the home page follows the shopper to a verdict", async ({ page }) => {
  await page.goto("/home");
  await page.getByRole("searchbox").fill("Halden QC-900");
  await page.getByLabel("Already looking at one?").fill("449.99");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("$120.00 less than your price")).toBeVisible();
  await page.getByRole("article").first().getByRole("link").first().click();
  await expect(page.getByText("Don't pay $449.99 yet.")).toBeVisible();
});

test("products can be compared side by side", async ({ page }) => {
  await page.goto("/search?q=headphones");
  const add = page.getByRole("article").getByRole("button", { name: /comparison/i });
  await add.nth(0).click(); await add.nth(1).click();
  await page.getByRole("button", { name: "Compare 2" }).click();
  await page.waitForURL(/\/compare/);
  await expect(page.getByRole("table")).toContainText("Battery life");
  await expect(page.getByRole("columnheader")).toHaveCount(2);
  // Opened without a link, it still shows what was picked.
  await page.goto("/compare"); await page.waitForURL(/\/compare\?ids=/);
  await expect(page.getByRole("columnheader")).toHaveCount(2);
});

test("store links leave through our redirect and go to the store's own page", async ({ page, request }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  const href = await page.getByRole("link", { name: "Go to Maple & Main" }).first().getAttribute("href");
  expect(href).toMatch(/^\/go\/[0-9a-f-]{36}$/);
  const r = await request.get(href!, { maxRedirects: 0 });
  expect(r.status()).toBeGreaterThanOrEqual(302);
  expect(r.headers().location).toBe("https://mapleandmain.example/products/halden-quiet-qc-900-wireless-noise-cancelling-headphones?variant=1000000");
});

test("nothing found is said plainly", async ({ page }) => {
  await page.goto("/search?q=zzqx+plumbus+9000");
  await expect(page.getByRole("heading", { name: "No match" })).toBeVisible();
});

test("deals only show prices that score well", async ({ page }) => {
  expect((await cron("check-deals?dept=electronics")).status).toBe(200);
  await page.goto("/deals");
  const cards = page.getByRole("article");
  await expect(cards.first()).toBeVisible();
  for (const t of await cards.allInnerTexts()) expect(t).toMatch(/Good Deal|Excellent Deal|Exceptional Deal/);
  await expect(cards.filter({ hasText: "looks inflated" })).toHaveCount(0);
});

test("a shared page carries no price in its preview", async ({ page, request }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(og!)).headers()["content-type"]).toContain("image/png");
  for (const p of ["og:title", "og:description"]) expect(await page.locator(`meta[property="${p}"]`).getAttribute("content")).not.toMatch(/\$\d/);
});

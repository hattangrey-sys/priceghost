import { cron, expect, openProduct, signUp, test } from "./helpers";

test("the final price adds codes that worked, delivery and tax", async ({ page }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  const box = page.getByRole("region", { name: "What you'd really pay" });
  await expect(box).toContainText("Code MAPLE10", { timeout: 30_000 });
  await expect(box).toContainText("$292.49");
  await expect(box).toContainText("HST, estimated for Ontario");
  await box.getByLabel("Delivered to").selectOption("AB");
  await expect(box).toContainText("estimated for Alberta", { timeout: 30_000 });
});

test("each coupon says how far it can be trusted, and why it does or doesn't count", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openProduct(page, "Halden QC-900", /QC-900/);
  const box = page.getByRole("region", { name: "Coupons and offers" }), row = (code: string) => box.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Copy code ${code}`, exact: true }) }).first();
  await expect(row("MAPLE10")).toContainText("Checkout verified", { timeout: 30_000 });
  await expect(row("WELCOME10")).toContainText("Only for new customers");
  await row("MAPLE10").getByRole("button", { name: "Copy code MAPLE10" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("MAPLE10");
  await box.getByText(/don't apply here or stopped working/).click();
  await expect(row("FALL25")).toContainText("Expired or failed");
  await expect(row("USA20")).toContainText("United States only");
  await row("MAPLE10").getByRole("group", { name: "Did MAPLE10 work?" }).getByRole("button", { name: "Yes" }).click();
  await expect(row("MAPLE10")).toContainText("Thanks. That helps the next person.");
});

test("anyone can report a problem", async ({ page }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("Problem", { exact: true }).selectOption({ label: "The delivery cost is wrong" });
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Thanks. We're checking it now")).toBeVisible();
});

test("a shared code is tried before anyone relies on it", async ({ page }) => {
  await signUp(page);
  await openProduct(page, "Corvid Slate Pro 16", /Slate Pro 16/);
  await page.getByRole("button", { name: "Share a code" }).click({ timeout: 30_000 });
  await page.getByLabel("Code", { exact: true }).fill("nope123");
  await page.getByLabel("What it does").fill("90% off everything");
  await page.getByRole("button", { name: "Share it" }).click();
  await expect(page.getByText("The store's cart didn't accept it, so it's marked as not working")).toBeVisible({ timeout: 20_000 });
});

test("sellers show their evidence, and a cheaper one abroad is explained", async ({ page }) => {
  await openProduct(page, "Quillon SB-440", /SB-440/);
  await expect(page.getByText("Exceptional Deal", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  // Its price is lower, but $45 delivery and a border crossing make it no bargain.
  const abroad = page.getByRole("region", { name: "Where to buy" }).getByRole("listitem").filter({ hasText: "Liberty Gadgets" });
  await expect(abroad).toContainText("$259.99"); await expect(abroad).toContainText("Ships from abroad"); await expect(abroad).not.toContainText("our pick");
  const row = page.getByRole("region", { name: "Where to buy" }).getByRole("listitem").filter({ hasText: "Northbound Audio" });
  await row.getByText("Verified retailer").click();
  await expect(row.getByText(/Winnipeg/)).toBeVisible();
});

test("the deals page shows proof, filters, and says what was left out", async ({ page }) => {
  expect((await cron("check-deals?dept=electronics")).status).toBe(200);
  await page.goto("/deals?c=electronics");
  const top = page.getByRole("article").filter({ hasText: "SB-440" }).first();
  await expect(top).toContainText("30% less, saves $120.00", { timeout: 30_000 });
  await expect(top).toContainText("Regularly $399.99"); await expect(top).toContainText("Confirmed"); await expect(top).toContainText("Verified retailer");
  await expect(page.getByRole("region", { name: "Why the rest didn't make it" })).toContainText("don't share their prices with us");
  await page.getByText("Filter and sort").click();
  await page.getByLabel("Most you'd pay").fill("50");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("heading", { name: "Nothing fits those filters" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(top).toBeVisible({ timeout: 30_000 });
});

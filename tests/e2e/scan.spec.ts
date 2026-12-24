import { expect, test } from "./helpers";

test("the camera reads a barcode and opens the exact product", async ({ page }) => {
  await page.goto("/scan");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await page.waitForURL(/\/p\//, { timeout: 25_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("QC-900");
});
test("a photo of a barcode works too", async ({ page }) => {
  await page.goto("/scan");
  await page.getByRole("tab", { name: "Photo" }).click();
  await page.locator('input[type="file"]').setInputFiles("tests/fixtures/barcode.png");
  await page.waitForURL(/\/p\//);
});
test("a photo without a barcode shows lookalikes and says it isn't sure", async ({ page }) => {
  await page.goto("/scan");
  await page.getByRole("tab", { name: "Photo" }).click();
  await page.locator('input[type="file"]').setInputFiles("tests/fixtures/headphones.png");
  await expect(page.getByText("We can't confirm the exact model from your picture")).toBeVisible();
  await expect(page.getByRole("article").first()).toBeVisible();
});
test("typed barcodes are checked for typos", async ({ page, allow }) => {
  allow.push(/400/);
  await page.goto("/scan");
  await page.getByRole("tab", { name: "Type it" }).click();
  await page.getByLabel(/Barcode number/).fill("0 36000 29145 9");
  await page.getByRole("button", { name: "Look it up" }).click();
  await expect(page.getByText(/digit|barcode/i).last()).toBeVisible();
  await page.getByLabel(/Barcode number/).fill("0 36000 29145 2");
  await page.getByRole("button", { name: "Look it up" }).click();
  await page.waitForURL(/\/p\//);
});
test("files that aren't photos are refused", async ({ page }) => {
  await page.goto("/scan");
  await page.getByRole("tab", { name: "Photo" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await expect(page.getByText("That isn't an image.")).toBeVisible();
});

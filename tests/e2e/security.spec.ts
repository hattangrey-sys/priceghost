import { cron, expect, signUp, test } from "./helpers";

test("jobs, exports and admin are closed to the public", async ({ request, page, allow }) => {
  allow.push(/404/);
  expect((await cron("check-watches", "wrong")).status).toBe(401);
  expect((await request.get("/api/account/export")).status()).toBe(401);
  expect((await request.post("/api/stripe/webhook", { data: "{}" })).status()).toBeGreaterThanOrEqual(400);
  await signUp(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/admin/i);
});
test("every page sends a strict policy and no server details", async ({ request }) => {
  const h = (await request.get("/")).headers();
  expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(h["x-content-type-options"]).toBe("nosniff"); expect(h["x-frame-options"]).toBe("DENY"); expect(h["x-powered-by"]).toBeUndefined();
});
test("search text is never run as markup", async ({ page }) => {
  await page.goto(`/search?q=${encodeURIComponent('<img src=x onerror="window.__x=1"><script>window.__x=1</script>')}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("<img");
  expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
});
test("bad ids give a normal not-found page", async ({ page, allow, request }) => {
  allow.push(/404/);
  for (const p of ["/p/nope", "/p/00000000-0000-4000-8000-000000000000", "/nothing-here"]) { await page.goto(p); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await expect(page.locator("body")).not.toContainText("Application error"); }
  expect((await request.get("/go/not-an-id", { maxRedirects: 0 })).status()).toBeLessThan(500);
});
test("link previews and pasted links can't reach private addresses", async ({ page }) => {
  await page.goto(`/search?q=${encodeURIComponent("http://169.254.169.254/latest/meta-data")}`);
  await expect(page.locator("main")).not.toContainText("ami-id");
  await expect(page.getByRole("heading").nth(1)).toBeVisible();
});

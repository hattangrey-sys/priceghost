import { control, cron, expect, mail, openProduct, signUp, sql, test } from "./helpers";

test("watching a price, getting an alert, and turning emails off", async ({ page, request }) => {
  const { email } = await signUp(page);
  const confirm = (await mail(email, /Confirm/)).text.match(/https?:\S+/)![0];
  await page.goto(confirm);
  await openProduct(page, "Vantry Studio 32 4K monitor", /Studio 32/);
  await page.getByRole("button", { name: "Watch price" }).click();
  await page.getByRole("textbox", { name: "My price" }).fill("650");
  await page.getByRole("button", { name: "Start watching" }).click();
  await expect(page.getByRole("button", { name: "Watching", exact: true })).toBeVisible();
  await page.goto("/watchlist");
  await expect(page.getByRole("link", { name: "Vantry Studio 32 4K Monitor" })).toBeVisible();

  // Price falls at the store, then the background job runs.
  await control({ prices: { "mn2:0:6": 59999 } });
  await sql("update listings set verified_at = now() - interval '1 day' where title like 'Vantry Studio%'");
  await sql("update cart_quotes set checked_at = now() - interval '1 day' where listing_id in (select id from listings where title like 'Vantry Studio%')");
  await sql("update watch_items set last_checked_at = now() - interval '2 days'");
  expect((await cron("check-watches")).status).toBe(200);
  await page.goto("/notifications");
  await expect(page.getByText("Your price is here: $599.99")).toBeVisible();
  await expect(page.getByText(/at Tidewater Tech, down from \$679.99 when you saved it/)).toBeVisible();
  const m = await mail(email, /Vantry|\$/);
  expect(m.text).toContain("599.99");

  // The same price must not alert twice.
  await sql("update watch_items set last_checked_at = now() - interval '2 days'");
  await cron("check-watches");
  const [{ n }] = await sql<{ n: number }>("select count(*)::int n from notifications x join \"user\" u on u.id = x.user_id where u.email = $1", [email]);
  expect(n).toBe(1);

  const off = m.unsubscribe!;
  await request.get(off);
  const state = () => sql<{ on: boolean }>("select p.email_alerts as on from profiles p join \"user\" u on u.id = p.user_id where u.email = $1", [email]);
  expect((await state())[0].on).toBe(true); // opening the link alone changes nothing
  await request.post(off);
  expect((await state())[0].on).toBe(false);
  await control({ prices: { "mn2:0:6": 67999 } });
});

test("signed-out visitors are sent to sign in and brought back", async ({ page }) => {
  await openProduct(page, "Halden QC-900", /QC-900/);
  const url = page.url();
  await page.getByRole("button", { name: "Watch price" }).click();
  await page.waitForURL(/\/login\?next=/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("First name").fill("Kit"); await page.getByLabel("Email").fill(`k${Date.now()}@priceghost.example`); await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/onboarding/);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/\/p\//);
  expect(new URL(page.url()).pathname).toBe(new URL(url).pathname);
});

test("sign-in never redirects to another site", async ({ page }) => {
  const { email, password } = await signUp(page);
  await page.context().clearCookies();
  await page.goto("/login?next=https://evil.example/x");
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/home/);
});

test("a forgotten password can be reset", async ({ page, allow }) => {
  allow.push(/401/);
  const { email, password } = await signUp(page);
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("wrong-password-9");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("form").getByText(/password/i).first()).toBeVisible();
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.waitForURL(/\/forgot/);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto((await mail(email, /Reset/)).text.match(/https?:\S+/)![0]);
  await page.getByLabel("New password").fill("another-password-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(/\/login\?reset=1/);
  for (const [p, ok] of [[password, false], ["another-password-2", true]] as const) {
    await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(p);
    await page.getByRole("button", { name: "Sign in" }).click();
    if (ok) await page.waitForURL(/\/home/); else await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  }
});

test("a Ghost List finds the cheapest basket", async ({ page }) => {
  await signUp(page);
  await openProduct(page, "Halden QC-900", /QC-900/);
  await page.getByRole("button", { name: "Add to list" }).click();
  await page.getByLabel("New list").fill("Flight kit");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Added to Flight kit")).toBeVisible();
  await openProduct(page, "Halden QC-900 carrying case", /Carrying Case/);
  await page.getByRole("button", { name: "Add to list" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Flight kit" }).click();
  await page.getByRole("button", { name: "Open list" }).click();
  await expect(page.getByText("Cheapest way to buy it all: one store")).toBeVisible();
  // The case alone costs $9.95 to send, but this store's cart sends the pair free. That beats splitting to save $5 on the case.
  await expect(page.getByText("$359.98").first()).toBeVisible();
  await expect(page.getByText(/Confirmed in the store's own cart for delivery to Ontario/)).toBeVisible();
  await page.getByRole("group", { name: /Quantity of Carrying/ }).getByRole("button", { name: "One more" }).click();
  await expect(page.getByText("$389.97").first()).toBeVisible();
});

test("people can't open each other's lists", async ({ page, browser }) => {
  await signUp(page);
  await page.goto("/lists");
  await page.getByRole("button", { name: "New list" }).first().click();
  await page.getByLabel("Name").fill("Private"); await page.getByRole("dialog").getByRole("button", { name: /Create/ }).click();
  await page.waitForURL(/\/lists\/[0-9a-f-]{36}/);
  const other = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } }), p2 = await other.newPage();
  await signUp(p2, "Sam");
  await p2.goto(page.url());
  await expect(p2.getByText("Private")).toHaveCount(0);
  await other.close();
});

test("settings save, data exports, and deleting an account removes everything", async ({ page }) => {
  const { email, password } = await signUp(page, "Noor");
  await openProduct(page, "Halden QC-900", /QC-900/);
  await page.getByRole("button", { name: "Watch price" }).click();
  await page.getByRole("button", { name: "Start watching" }).click();
  await expect(page.getByRole("button", { name: "Watching", exact: true })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("switch", { name: /used and refurbished/i }).click();
  await expect.poll(async () => (await sql<{ v: boolean }>("select include_used v from profiles p join \"user\" u on u.id = p.user_id where u.email = $1", [email]))[0].v).toBe(true);
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  const data = JSON.parse((await (await dl).createReadStream().then(async (s) => { let b = ""; for await (const c of s) b += c; return b; })));
  expect(data.account.email).toBe(email); expect(data.tracked).toHaveLength(1);
  const [{ id }] = await sql<{ id: string }>("select id from \"user\" where email = $1", [email]);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("dialog").getByLabel(/password/i).fill(password);
  await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
  await page.waitForURL("http://localhost:3100/");
  const tables = await sql<{ t: string; c: string }>("select table_name t, column_name c from information_schema.columns where table_schema = 'public' and column_name = 'user_id'");
  expect(tables.length).toBeGreaterThan(5);
  for (const { t, c } of tables) expect(await sql(`select 1 from "${t}" where "${c}"::text = $1`, [id]), t).toHaveLength(0);
});

test("a referral gives both people more tracked products", async ({ page, browser }) => {
  const { email } = await signUp(page);
  const [{ code }] = await sql<{ code: string }>("select referral_code code from profiles p join \"user\" u on u.id = p.user_id where u.email = $1", [email]);
  const other = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.8.8.8" } }), p2 = await other.newPage();
  await p2.goto(`/r/${code}`);
  const friend = await signUp(p2, "Ash");
  for (const e of [email, friend.email]) expect((await sql<{ b: number }>("select bonus_tracked b from profiles p join \"user\" u on u.id = p.user_id where u.email = $1", [e]))[0].b).toBe(5);
  await other.close();
});

test("the assistant answers from live prices without an AI key, and says so", async ({ page }) => {
  await signUp(page);
  await page.goto("/assistant");
  await page.getByLabel("Your question").fill("noise cancelling headphones under $300");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("written by rules and not by AI")).toBeVisible();
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("list", { name: "Conversation" }).getByText("noise cancelling headphones under $300")).toBeVisible();
  await page.getByRole("button", { name: "Delete this conversation" }).click();
  await expect(page.getByRole("heading", { name: "Ask before you buy" })).toBeVisible();
});

test("the waitlist takes an email once", async ({ page }) => {
  const e = `w${Date.now()}@priceghost.example`;
  for (let i = 0; i < 2; i++) { await page.goto("/plus"); await page.getByLabel("Email").fill(e); await page.getByRole("button", { name: "Tell me" }).click(); await expect(page.getByLabel("Email")).toHaveCount(0); }
  expect(await sql("select 1 from waitlist where email = $1", [e])).toHaveLength(1);
});

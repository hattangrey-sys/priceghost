import { randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_DB } from "../../playwright.config";

export const FX = "http://localhost:4020";
export const control = (b: object) => fetch(`${FX}/__control`, { method: "POST", body: JSON.stringify(b) });
export async function sql<T = Record<string, unknown>>(q: string, v: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: E2E_DB }); await c.connect();
  try { return (await c.query(q, v)).rows as T[]; } finally { await c.end(); }
}
export const cron = (job: string, key = "e2e-only-cron-secret") => fetch(`http://localhost:3100/api/cron/${job}`, { headers: { authorization: `Bearer ${key}` } });

/** Every test is its own visitor, and fails if the page throws or logs an error it wasn't told to expect. */
export const test = base.extend<{ allow: RegExp[] }>({
  allow: async ({}, use) => { await use([]); },
  extraHTTPHeaders: async ({}, use) => { await use({ "x-forwarded-for": `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}` }); },
  page: async ({ page, allow }, use) => {
    const bad: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" && !allow.some((r) => r.test(m.text()))) bad.push(m.text()); });
    page.on("pageerror", (e) => bad.push(e.message));
    await use(page);
    expect(bad, "browser console errors").toEqual([]);
  },
});
export { expect };

export async function signUp(page: Page, name = "Robin") {
  const email = `t${randomBytes(6).toString("hex")}@priceghost.example`, password = "a-long-password-1";
  await page.goto("/signup");
  await page.getByLabel("First name").fill(name); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/onboarding/);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/\/home/);
  return { email, password };
}
/** The newest message to an address, read from the development mailbox. */
export async function mail(to: string, subject: RegExp): Promise<{ text: string; unsubscribe?: string }> {
  for (let i = 0; i < 40; i++) {
    const hit = (fs.existsSync(".mail") ? fs.readdirSync(".mail") : []).filter((f) => f.endsWith(".json")).sort().reverse().map((f) => JSON.parse(fs.readFileSync(`.mail/${f}`, "utf8"))).find((m) => m.to === to && subject.test(m.subject));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`No mail to ${to} matching ${subject}`);
}
export async function openProduct(page: Page, q: string, title: string | RegExp) {
  await page.goto(`/search?q=${encodeURIComponent(q)}`);
  await page.getByRole("article").filter({ hasText: title }).first().getByRole("link").first().click();
  await page.waitForURL(/\/p\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

import http from "node:http";
import type { AddressInfo } from "node:net";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Stands in for the Anthropic API so the tool loop, streaming and guards can be exercised without a key. */
type Turn = { tool?: [string, object]; text?: string; stop?: string };
let turns: ((body: Req) => Turn)[] = [], status = 200;
type Req = { model: string; messages: { role: string; content: unknown }[]; stream?: boolean; tools?: { name: string }[] };
const seen: Req[] = [];
const server = http.createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const body = JSON.parse(raw) as Req; seen.push(body);
  if (status !== 200) { res.writeHead(status, { "content-type": "application/json", "x-should-retry": "false" }); return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "no" } })); }
  const t = turns.shift()!(body), stop = t.stop ?? (t.tool ? "tool_use" : "end_turn");
  const content = [...(t.text ? [{ type: "text", text: t.text }] : []), ...(t.tool ? [{ type: "tool_use", id: `toolu_${seen.length}`, name: t.tool[0], input: t.tool[1] }] : [])];
  const msg = { id: "msg_1", type: "message", role: "assistant", model: body.model, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  if (!body.stream) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ ...msg, content, stop_reason: stop })); }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (type: string, o: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
  ev("message_start", { message: { ...msg, content: [], stop_reason: null } });
  content.forEach((c, index) => {
    ev("content_block_start", { index, content_block: c.type === "text" ? { type: "text", text: "" } : { ...c, input: {} } });
    ev("content_block_delta", { index, delta: c.type === "text" ? { type: "text_delta", text: c.text } : { type: "input_json_delta", partial_json: JSON.stringify((c as { input: object }).input) } });
    ev("content_block_stop", { index });
  });
  ev("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
  ev("message_stop", {}); res.end();
});

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  Object.assign(process.env, { ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: `http://localhost:${(server.address() as AddressInfo).port}`, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y" });
  vi.resetModules();
});
afterAll(() => { server.close(); });
beforeEach(async () => {
  const { db } = await import("@/db");
  await fetch("http://localhost:4019/__control", { method: "POST", body: JSON.stringify({ reset: true }) });
  await db.execute(sql`truncate "user", products, retailers, search_cache cascade`);
  turns = []; status = 200; seen.length = 0;
});
async function ask(message: string) {
  const { assistant } = await import("@/lib/ai/assistant"), out = [];
  for await (const c of assistant({ message, history: [], market: "CA", userId: "u1", includeUsed: false, signal: new AbortController().signal })) out.push(c);
  return out;
}
const firstId = (b: Req) => JSON.stringify(b.messages.at(-1)).match(/product_id\\*":\\*"([0-9a-f-]{36})/)![1];

describe("assistant with a stand-in model", () => {
  it("runs the search tool, then turns the cited product into a live card", async () => {
    turns = [() => ({ tool: ["search_products", { query: "noise cancelling headphones", max_price: 300 }] }), (b) => ({ text: `Get the QC-700 for $249.99.\n[[${firstId(b)}]]` })];
    const out = await ask("Headphones under $300?"), done = out.at(-1)!;
    expect(out.some((c) => c.type === "status" && c.text.includes("noise cancelling"))).toBe(true);
    expect(done).toMatchObject({ type: "done", mode: "ai", warning: undefined, products: [{ price: expect.any(Number) }] });
    expect(JSON.stringify(seen[1].messages)).not.toContain("$329.99"); // over budget never reaches the model
  });
  it("flags a price the tools never returned", async () => {
    turns = [() => ({ tool: ["search_products", { query: "Halden QC-900" }] }), () => ({ text: "It was $212.50 last week." })];
    expect((await ask("QC-900?")).at(-1)).toMatchObject({ type: "done", warning: expect.stringContaining("$212.50") });
  });
  it("tells the model history is missing instead of letting it guess", async () => {
    let id = "";
    turns = [() => ({ tool: ["search_products", { query: "Halden QC-900" }] }), (b) => ({ tool: ["get_product", { product_id: (id = firstId(b)) }] }), () => ({ text: "Fine." })];
    await ask("QC-900 history?");
    expect(id).toBeTruthy(); expect(JSON.stringify(seen[2].messages.at(-1))).toMatch(/history/);
  });
  it("survives a malformed tool call", async () => {
    turns = [() => ({ tool: ["get_product", { product_id: "not-a-uuid" }] }), () => ({ text: "I couldn't open that product." })];
    expect((await ask("Open it")).at(-1)).toMatchObject({ type: "done" });
  });
  it("reports refusals and bad keys as errors, never as answers", async () => {
    turns = [() => ({ text: "", stop: "refusal" })];
    expect((await ask("hello there")).at(-1)).toMatchObject({ type: "error" });
    status = 401;
    expect((await ask("hello there")).at(-1)).toMatchObject({ type: "error", text: expect.stringContaining("key was refused") });
  });
  it("reads a photo into fields and rejects a cut-off answer", async () => {
    const { identifyImage } = await import("@/lib/ai/identify");
    const id = { is_product: true, category: "headphones", brand: "Halden", model: null, color: null, generation: null, distinguishing: [], visible_text: [], visible_price: null, confidence: "likely", search_queries: ["Halden headphones"] };
    turns = [() => ({ text: JSON.stringify(id) }), () => ({ text: "{", stop: "max_tokens" })];
    expect(await identifyImage("aGk=", "image/png")).toMatchObject({ brand: "Halden", model: null });
    await expect(identifyImage("aGk=", "image/png")).rejects.toThrow();
  });
});

describe("billing webhook", () => {
  const sub = (over: object = {}) => ({ id: "sub_1", customer: "cus_1", status: "active", metadata: { userId: "u1" }, cancel_at_period_end: false, cancel_at: null, items: { data: [{ price: { recurring: { interval: "year" } }, current_period_end: 1_800_000_000 }] }, ...over });
  async function send(over: object, good = true) {
    const { stripe } = await import("@/lib/billing"), { POST } = await import("@/app/api/stripe/webhook/route");
    vi.spyOn(stripe().subscriptions, "retrieve").mockResolvedValue(sub(over) as never);
    const payload = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", created: 1_790_000_000, data: { object: sub(over) } });
    return (await POST(new Request("http://x/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": good ? stripe().webhooks.generateTestHeaderString({ payload, secret: "whsec_test" }) : "t=1,v1=bad" } }))).status;
  }
  const row = async () => { const { db, schema: t } = await import("@/db"); return (await db.select().from(t.subscriptions))[0]; };
  beforeEach(async () => { const { db, schema: t } = await import("@/db"); await db.insert(t.user).values({ id: "u1", name: "T", email: "u1@shop.example" }); });

  it("ignores unsigned events", async () => { expect(await send({}, false)).toBe(400); expect(await row()).toBeUndefined(); });
  it("turns Plus on and off", async () => {
    const { planFromSubscription } = await import("@/lib/plans");
    expect(await send({})).toBe(200); expect(planFromSubscription(await row())).toBe("plus");
    await send({ status: "canceled" }); expect(planFromSubscription(await row())).toBe("free");
  });
  it("doesn't let an old subscription's ending cancel a new one", async () => {
    await send({ id: "sub_2" }); await send({ id: "sub_1", status: "canceled" });
    expect(await row()).toMatchObject({ stripeSubscriptionId: "sub_2", status: "active" });
  });
});

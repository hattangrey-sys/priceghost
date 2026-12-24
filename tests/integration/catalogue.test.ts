import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, schema as t } from "@/db";
import { browse } from "@/lib/catalog/browse";
import { departmentBySlug, TOPICS, topicKey, type Topic } from "@/lib/catalog/departments";
import { getCards, search, widelySold } from "@/lib/catalog/service";
import { dueTopics, loadDeals, makersIn, scanNext, scanTopic } from "@/lib/deals/service";
import { purge } from "@/lib/jobs";

const control = (b: object) => fetch("http://localhost:4019/__control", { method: "POST", body: JSON.stringify(b) });
beforeEach(async () => { await control({ reset: true }); const { sql } = await import("drizzle-orm"); await db.execute(sql`truncate "user", products, retailers, search_cache, rate_limits, events, job_runs, scans, finds cascade`); });
const topic = (key: string): Topic => TOPICS.find((x) => topicKey(x) === key)!;
const titles = (r: { cards: { title: string }[] }) => r.cards.map((c) => c.title);

describe("browsing", () => {
  it("asks for one kind of product and gets only that", async () => {
    const r = await search({ q: "x", topic: topic("electronics/headphones"), market: "CA" });
    expect(titles(r).length).toBeGreaterThan(2); expect(titles(r).join()).not.toMatch(/Case|Laptop/);
    expect((await db.select({ c: t.products.category, id: t.products.categoryId }).from(t.products)).every((p) => p.c === "electronics" && p.id === "el-2-2-7-1")).toBe(true);
  });
  it("finds the kind of product in plain words and keeps the size that was asked for", async () => {
    const r = await browse({ q: "Find white running shoes in size 10", sp: {}, market: "CA" });
    expect(r.topic?.dept).toBe("shoes"); expect(r.wear).toBe(true); expect(r.cards.length).toBeGreaterThan(0);
    for (const c of r.cards) expect(c.variantLabel).toMatch(/\b10\b/);
  });
  it("narrows by a spec the stores state, and drops products that don't say", async () => {
    const all = await browse({ q: "monitor", sp: {}, market: "CA", topic: topic("electronics/monitors") });
    expect(titles(all)).toHaveLength(2);
    const some = await browse({ q: "monitor", sp: { spec: "Refresh rate:165Hz" }, market: "CA", topic: topic("electronics/monitors") });
    expect(titles(some)).toEqual([expect.stringMatching(/Clear 27/)]); expect(some.active).toBe(1);
  });
  it("says it can't tell which one when nobody named it", async () => expect((await browse({ q: "Find the cheapest price for this exact perfume", sp: {}, market: "CA" })).parsed.unnamed).toBe(true));
  it("widens a search the catalogue filed elsewhere instead of finding nothing", async () => expect(titles(await search({ q: "Tuckwell watch roll", market: "CA" })).join()).toMatch(/Watch Roll/));
});

describe("the scanner", () => {
  it("looks everywhere once before it looks anywhere twice", async () => {
    const first = await dueTopics("CA", 20);
    expect(new Set(first.map((x) => x.dept)).size).toBe(20);
    await scanTopic("CA", first[0]);
    expect((await dueTopics("CA", 400)).map(topicKey)).not.toContain(topicKey(first[0]));
  });
  it("writes down finds, then prices them again before showing them", async () => {
    await scanTopic("CA", { ...topic("electronics/speakers"), query: "soundbar" });
    const [scan] = await db.select().from(t.scans);
    expect(scan).toMatchObject({ topic: "electronics/speakers", products: 2, found: 1 });
    const d = await loadDeals("CA", ["electronics"]);
    expect(d.deals.map((x) => x.card.title)).toEqual([expect.stringMatching(/SB-440/)]);
    expect(d).toMatchObject({ topics: 1, scanned: 2, allTopics: departmentBySlug("electronics")!.topics.length });
    expect((await loadDeals("CA", ["pets"])).deals).toEqual([]);
  });
  it("takes a deal down once its price has gone back up", async () => {
    await scanTopic("CA", { ...topic("electronics/speakers"), query: "soundbar" });
    await control({ prices: Object.fromEntries([1].map((s) => [`sp1:0:${s}`, 39999])) });
    await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) }); await db.delete(t.cartQuotes);
    expect((await loadDeals("CA", ["electronics"])).deals).toEqual([]);
    expect(await db.select().from(t.finds).where(eq(t.finds.kind, "deal"))).toEqual([]);
  });
  it("stops, and records nothing, while the catalogue is down", async () => {
    await control({ mode: "down" });
    expect(await scanNext("CA", { max: 3 })).toEqual({}); expect(await db.$count(t.scans)).toBe(0);
    expect((await loadDeals("CA", ["shoes"])).problem).toBeTruthy();
  });
  it("lists what most stores sell and the brands behind it, from its own scans", async () => {
    await scanTopic("CA", topic("electronics/headphones"));
    const ids = await widelySold("CA", "electronics"), cards = await getCards(ids, "CA");
    expect(cards.length).toBeGreaterThan(0); for (const c of cards) expect(c.offers.length).toBeGreaterThanOrEqual(4);
    expect((await makersIn("CA", "electronics")).map((b) => b.brand)).toContain("Halden");
    expect(await widelySold("CA", "pets")).toEqual([]);
  });
  it("forgets finds nobody has confirmed lately", async () => {
    await scanTopic("CA", { ...topic("electronics/speakers"), query: "soundbar" });
    await db.update(t.finds).set({ seenAt: new Date(Date.now() - 30 * 864e5) }); await purge();
    expect(await db.$count(t.finds)).toBe(0);
  });
});

describe("a list of several things", () => {
  it("asks the stores' carts for the whole basket, where delivery can turn free", async () => {
    const { planList } = await import("@/lib/deals/basket"), { getProduct } = await import("@/lib/catalog/service"), { regionOf } = await import("@/lib/pricing");
    const item = async (q: string, id: string) => { const c = (await search({ q, market: "CA" })).cards[0], p = (await getProduct(c.id, "CA", { variantId: c.variantId }))!; return { id, quantity: 1, offers: p.variant.offers.filter((o) => o.seller.origin === "domestic" && !o.suspicious).map((o) => ({ store: o.retailer.domain, storeName: o.retailer.name, price: o.price!, shipping: o.shipping, listingId: o.id })) }; };
    const items = [await item("Halden QC-900", "a"), await item("Halden QC-900 carrying case", "b")], r = await planList(items, "CA", regionOf("CA", "ON"), 1200);
    expect(r.best).toMatchObject({ total: 35998, shippingTotal: 0, assumedShipping: false, stores: [{ storeName: "Maple & Main", confirmed: true }] });
  });
  it("moves on when a store's cart won't take everything", async () => {
    const { planList } = await import("@/lib/deals/basket"), { getProduct } = await import("@/lib/catalog/service"), { regionOf } = await import("@/lib/pricing");
    const c = (await search({ q: "Halden QC-900", market: "CA" })).cards[0], p = (await getProduct(c.id, "CA", { variantId: c.variantId }))!, offers = p.variant.offers.filter((o) => o.seller.origin === "domestic" && !o.suspicious).map((o) => ({ store: o.retailer.domain, storeName: o.retailer.name, price: o.price!, shipping: o.shipping, listingId: o.id }));
    await control({ sold: ["hp1:0:0", "hp1:0:1"] });
    const r = await planList([{ id: "a", quantity: 3, offers }], "CA", regionOf("CA", "ON"), 1200);
    expect(["Maple & Main", "Northbound Audio"]).not.toContain(r.best?.stores[0].storeName); expect(r.best?.stores[0].confirmed).toBe(true);
  });
});

describe("what a list leads with", () => {
  it("puts orders from abroad and prices that need explaining after the rest", async () => {
    const { sortCards } = await import("@/lib/catalog/service");
    const card = (id: string, price: number, origin: string, farBelow = false) => ({ id, price, relation: "exact", shipping: null, farBelow, best: { seller: { origin } } }) as unknown as Parameters<typeof sortCards>[0][number];
    const list = [card("copy", 1500, "domestic", true), card("abroad", 9000, "international"), card("here", 12000, "domestic"), card("unsure", 11000, "unknown")];
    expect(sortCards(list, "total").map((c) => c.id)).toEqual(["unsure", "here", "abroad", "copy"]);
    expect(sortCards(list, "relevant").map((c) => c.id)).toEqual(["here", "unsure", "abroad", "copy"]);
  });
});

describe("prices that were stored before we knew better", () => {
  it("stops showing one once the product's kind is known", async () => {
    const [p] = await db.insert(t.products).values({ title: "Strix gaming laptop", categoryId: "el-6-11-2" }).returning();
    const [v] = await db.insert(t.productVariants).values({ productId: p.id, key: "default", label: "Standard", options: [] }).returning();
    const [r] = await db.insert(t.retailers).values({ name: "Placeholder shop", domain: "placeholder-shop.example" }).returning();
    await db.insert(t.listings).values({ source: "shopify", externalId: "placeholder-1", market: "CA", variantId: v.id, retailerId: r.id, title: p.title, url: "https://placeholder-shop.example/x", price: 190, currency: "CAD", matchType: "exact", matchConfidence: 1, verifiedAt: new Date() });
    const { getProduct } = await import("@/lib/catalog/service");
    const view = await getProduct(p.id, "CA", { refresh: false });
    expect(view!.variant.offers).toHaveLength(0);
    expect(view!.variant.best).toBeNull();
  });
});

describe("the assistant without an AI key", () => {
  const ask = async (message: string) => {
    const { assistant } = await import("@/lib/ai/assistant"); let text = "";
    for await (const c of assistant({ message, history: [], market: "CA", userId: "u1", includeUsed: false, signal: new AbortController().signal })) if (c.type === "text") text += c.text;
    return text;
  };
  it("judges the price someone names", async () => {
    const text = await ask("Is the Halden QC-900 at $900 a good price?");
    expect(text).toMatch(/^\$900\.00 for .*QC-900/); expect(text).toMatch(/Overpriced/); expect(text).toMatch(/has it for \$\d/); expect(text).not.toMatch(/didn't find/);
  });
  it("says fit isn't confirmed", async () => { expect(await ask("Find a gaming mouse compatible with my Sur-Ron")).toMatch(/can't confirm it fits your Sur-Ron/); });
});

describe("a shop selling copies", () => {
  it("isn't shown for those, and loses trust on everything else it lists", async () => {
    const { ingest } = await import("@/lib/catalog/ingest"), { getProduct } = await import("@/lib/catalog/service");
    const shop = { name: "Copy shop", domain: "copyshop.example", links: [] };
    const item = (id: string, title: string, price: number) => ({ externalId: id, title, brand: null, description: null, imageUrl: null, specs: {}, features: [], rating: null, complete: false,
      offers: [{ externalId: `${id}-1`, title, url: "https://copyshop.example/x", imageUrl: null, retailer: shop, price, listPrice: null, shipping: null, currency: "CAD", condition: "new", availability: "in_stock", options: [], identifiers: [], deliveryNote: null, sellerRating: null }] });
    const ids = await ingest("shopify", "CA", [item("c1", "Rolex Submariner Date 41mm", 32000), item("c2", "Moncler Maya Jacket", 27000), item("c3", "Plain canvas belt", 2500)] as unknown as Parameters<typeof ingest>[2]);
    expect((await getCards(ids, "CA")).map((c) => c.title)).toEqual(["Plain canvas belt"]);
    const belt = (await getProduct(ids[2], "CA", { refresh: false }))!;
    expect(belt.variant.offers[0]).toMatchObject({ suspicious: "store" }); expect(["elevated", "counterfeit"]).toContain(belt.variant.offers[0].seller.risk);
  });
});

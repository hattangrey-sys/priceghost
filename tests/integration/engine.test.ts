import { checkPrice } from "@/lib/catalog/check";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, schema as t } from "@/db";
import { ingest } from "@/lib/catalog/ingest";
import { findDeals, getProduct, search } from "@/lib/catalog/service";
import { checkUnsubscribe, checkWatches, housekeeping, purge, purgeIfDue, unsubscribeToken } from "@/lib/jobs";
import { rateLimit } from "@/lib/ratelimit";
import type { SourceProduct } from "@/lib/sources/types";

const control = (b: object) => fetch("http://localhost:4019/__control", { method: "POST", body: JSON.stringify(b) });
const wipe = () => db.execute(sql`truncate "user", products, retailers, search_cache, rate_limits, events, job_runs, shopper_reports cascade`);
beforeEach(async () => { await control({ reset: true }); await wipe(); });

const qc900 = async () => (await search({ q: "Halden QC-900", market: "CA" })).cards[0];
const offer = (over: object) => ({ externalId: "o1", title: "Zed Lamp ZL200", url: "https://a.example/1", imageUrl: null, retailer: { name: "A", domain: "a.example" }, options: [], identifiers: [], condition: "new" as const, availability: "in_stock" as const, price: 5000, listPrice: null, shipping: null, currency: "CAD", deliveryNote: null, sellerRating: null, ...over });
const product = (over: object = {}, offers = [offer({})]): SourceProduct => ({ externalId: "p1", clustered: false, title: "Zed Lamp ZL200", brand: "Zed", model: null, category: null, description: null, imageUrl: null, specs: [], features: [], rating: null, offers, ...over });

async function person(id = "u1") {
  await db.insert(t.user).values({ id, name: "Test", email: `${id}@shop.example`, emailVerified: true });
  await db.insert(t.profiles).values({ userId: id, referralCode: `ref${id}` });
  const [w] = await db.insert(t.watchlists).values({ userId: id, name: "Watching" }).returning();
  return w.id;
}

describe("search", () => {
  it("puts the named model first and keeps the older model apart", async () => {
    const r = await search({ q: "Halden QC-900 headphones", market: "CA" });
    expect(r.cards[0]).toMatchObject({ title: expect.stringContaining("QC-900"), relation: "exact", price: 32999, stores: 5 });
    expect(r.cards.find((c) => c.title.includes("QC-700"))?.relation ?? "similar").toBe("similar");
    expect(r.cards.some((c) => c.title.includes("Carrying Case"))).toBe(false);
    expect(r.accessories).toBe(1);
  });
  it("honours budgets written in the sentence", async () => {
    const r = await search({ q: "noise cancelling headphones under $200", market: "CA" });
    expect(r.cards.length).toBeGreaterThan(0);
    expect(r.cards.every((c) => c.price! <= 20000)).toBe(true);
  });
  it("sorts by lowest price among matches", async () => {
    const p = (await search({ q: "wireless headphones", market: "CA", sort: "total" })).cards.filter((c) => c.relation === "exact").map((c) => c.price!);
    expect(p).toEqual([...p].sort((a, b) => a - b));
  });
  it("finds a product by barcode", async () => {
    await qc900();
    const r = await search({ q: "036000291452", market: "CA" });
    expect(r.mode).toBe("barcode"); expect(r.cards[0].title).toContain("QC-900");
  });
  it("matches a pasted link by the words in it", async () => {
    const r = await search({ q: "https://www.bigstore.example/product/halden-quiet-qc-900-headphones/123456789", market: "CA" });
    expect(r.mode).toBe("url"); expect(r.notice).toContain("Check that the match"); expect(r.cards[0].title).toContain("QC-900");
  });
  it("reports an outage instead of showing nothing", async () => {
    await control({ mode: "down" });
    const r = await search({ q: "halden", market: "CA" });
    expect(r.cards).toEqual([]); expect(r.asked[0]).toMatchObject({ ok: false, message: expect.stringContaining("isn't responding") });
    await control({ mode: "ok" });
    expect((await search({ q: "halden", market: "CA" })).cards.length).toBeGreaterThan(0); // failures are not cached
  });
  it("never shows CAD listings as US prices", async () => expect((await search({ q: "halden", market: "US" })).cards.filter((c) => c.price)).toEqual([]));
  it("survives a simultaneous first search without duplicating products", async () => {
    await Promise.all(["Halden QC-900", "Halden Quiet QC-900", "halden headphones", "QC-900 wireless"].map((q) => search({ q, market: "CA" })));
    const rows = await db.select().from(t.products).where(sql`title like '%QC-900 Wireless%'`);
    expect(rows).toHaveLength(1);
  });
});

describe("product", () => {
  it("scores the best price, verifies the discount and separates colours", async () => {
    const c = await qc900();
    const p = (await getProduct(c.id, "CA"))!;
    expect(p.variants.map((v) => v.label).sort()).toEqual(["Black", "Sand"]);
    expect(p.variant.best).toMatchObject({ price: 32999, retailer: { name: "Maple & Main" } });
    expect(p.variant.best!.claim).toMatchObject({ verdict: "unverified", claimedPercent: 27 }); // others charge up to $419.99, so $449.99 is neither proven nor disproven
    expect(p.variant.score).toMatchObject({ status: "scored" });
    const sand = (await getProduct(c.id, "CA", { variantId: p.variants.find((v) => v.label === "Sand")!.id }))!;
    expect(sand.variant.offers.every((o) => o.price! >= 39999)).toBe(true);
  });
  it("calls out a regular price no other store comes near", async () => {
    const c = (await search({ q: "Orrin Pebble earbuds", market: "CA" })).cards[0];
    const o = (await getProduct(c.id, "CA"))!.variant.offers.find((x) => x.listPrice)!;
    expect(o.claim).toMatchObject({ verdict: "inflated", claimedPercent: 60, realPercent: 0 });
  });
  it("won't score a product only one store sells", async () => {
    const c = (await search({ q: "Tuckwell watch roll", market: "CA" })).cards[0];
    expect(c.score.status).toBe("insufficient");
  });
  it("keeps refurbished out of the new-price verdict", async () => {
    const r = await search({ q: "Breva Classic Espresso Machine", market: "CA" });
    const fresh = r.cards.find((c) => !c.title.includes("Refurbished"))!;
    expect(fresh.price).toBe(44999);
  });
  it("shows stale prices as stale when the source is down", async () => {
    const c = await qc900();
    await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) });
    await control({ mode: "down" });
    const p = (await getProduct(c.id, "CA"))!;
    expect(p.refreshError).toBeTruthy(); expect(p.variant.best).toBeNull();
    expect(p.variant.offers[0].freshness).toBe("stale"); expect(p.variant.score.status).toBe("insufficient");
  });
  it("only surfaces deals that earn a score", async () => {
    const d = await findDeals("CA", ["headphones", "monitor", "laptop"]);
    expect(d.cards.length).toBeGreaterThan(1);
    expect(d.cards.every((c) => c.score.status === "scored" && c.score.score >= 60 && c.claim?.verdict !== "inflated")).toBe(true);
  });
});

describe("matching across sources", () => {
  it("joins two sources on a shared barcode, but not when titles disagree", async () => {
    const id = [{ type: "gtin" as const, value: "4006381333931" }];
    const [a] = await ingest("feed:a", "CA", [product({}, [offer({ identifiers: id })])]);
    const [b] = await ingest("feed:b", "CA", [product({ externalId: "p2" }, [offer({ externalId: "o2", identifiers: id, retailer: { name: "B", domain: "b.example" } })])]);
    const [c] = await ingest("feed:c", "CA", [product({ externalId: "p3", title: "Zed Lamp ZL300" }, [offer({ externalId: "o3", title: "Zed Lamp ZL300", identifiers: id })])]);
    expect(b).toBe(a); expect(c).not.toBe(a);
  });
  it("marks a listing that names another model as similar and leaves it out of the verdict", async () => {
    const [id] = await ingest("feed:a", "CA", [product({ clustered: true }, [offer({}), offer({ externalId: "o2", title: "Zed Lamp ZL100", price: 1000, retailer: { name: "B", domain: "b.example" } })])]);
    const p = (await getProduct(id, "CA", { refresh: false }))!;
    expect(p.variant.best!.price).toBe(5000);
    expect(p.variant.offers.find((o) => o.price === 1000)!.matchType).toBe("similar");
  });
  it("keeps history only for sources that allow it, once per price per day", async () => {
    await ingest("feed:a", "CA", [product()]);
    await ingest("shopify", "CA", [product({ externalId: "s" }, [offer({ externalId: "s1" })])]);
    expect(await db.$count(t.priceObservations)).toBe(0);
    await ingest("fixture", "CA", [product({ externalId: "f" }, [offer({ externalId: "f1" })])]);
    await ingest("fixture", "CA", [product({ externalId: "f" }, [offer({ externalId: "f1" })])]);
    expect(await db.$count(t.priceObservations)).toBe(1);
  });
  it("ignores placeholder prices and won't crown a price far below the rest", async () => {
    const at = (n: number, price: number) => offer({ externalId: `o${n}`, retailer: { name: `S${n}`, domain: `s${n}.example` }, price });
    expect(await ingest("feed:a", "CA", [product({}, [at(1, 1), at(2, 77777700)])])).toEqual([]);
    const [id] = await ingest("feed:a", "CA", [product({}, [at(1, 900), at(2, 5000), at(3, 5200), at(4, 5400)])]);
    const p = (await getProduct(id, "CA"))!;
    expect(p.variant.best?.price).toBe(5000);
    expect(p.variant.offers.find((o) => o.price === 900)?.suspicious).toBe("price");
  });
  it("stops trusting a store that undercuts everyone on two other products", async () => {
    const at = (p: string, n: number, price: number) => offer({ externalId: `${p}${n}`, retailer: { name: `S${n}`, domain: `s${n}.example` }, price });
    const rows = (p: string, low: number) => product({ externalId: p, title: `Set ${p}` }, [at(p, 1, low), at(p, 2, 50000), at(p, 3, 51000), at(p, 4, 52000)]);
    await ingest("feed:a", "CA", [rows("aa", 9000), rows("bb", 8000)]);
    const [id] = await ingest("feed:a", "CA", [product({ externalId: "cc", title: "Set cc" }, [at("cc", 1, 40000), at("cc", 2, 50000)])]);
    const p = (await getProduct(id, "CA"))!;
    expect(p.variant.offers.find((o) => o.retailer.name === "S1")?.suspicious).toBe("store");
    expect(p.variant.best?.price).toBe(50000);
  });
  it("won't score or recommend when stores split into two camps", async () => {
    const at = (n: number, price: number) => offer({ externalId: `x${n}`, retailer: { name: `S${n}`, domain: `s${n}.example` }, price });
    const [id] = await ingest("feed:a", "CA", [product({ externalId: "split" }, [at(1, 8500), at(2, 21800), at(3, 21900)])]);
    const p = (await getProduct(id, "CA"))!;
    expect(p.variant.score.status).toBe("insufficient"); expect(p.variant.split?.kind).toBe("split");
    expect(p.variant.verdict).toMatch(/won't call this a deal/); expect(checkPrice(p, 9000).better).toBeNull();
  });
  it("asks for every store of the colour someone picks", async () => {
    const card = await qc900(), p = (await getProduct(card.id, "CA"))!, sand = p.variants.find((v) => v.label === "Sand")!;
    expect(sand.from).toBeNull();
    const s = (await getProduct(card.id, "CA", { variantId: sand.id }))!;
    expect(s.variant.label).toBe("Sand"); expect(s.variant.offers).toHaveLength(3);
  });
  it("joins lone listings that share a complete part number, and keeps them joined on refresh", async () => {
    const lone = (id: string, title: string, price: number) => product({ externalId: id, title, clustered: true }, [offer({ externalId: `${id}-o`, title, retailer: { name: id, domain: `${id}.example` }, price })]);
    const list = [lone("aa", "Sony WH-1000XM6/B Wireless Headphones", 47800), lone("bb", "Sony WH1000XM6/B | Écouteurs sans fil", 47999), lone("cc", "Sony WH-1000XM6/S Wireless Headphones", 47700)];
    const ids = await ingest("feed:a", "CA", list);
    expect(ids).toHaveLength(2);
    expect(await ingest("feed:a", "CA", list)).toEqual(ids);
    const p = (await getProduct(ids[0], "CA"))!;
    expect(p.variant.offers.map((o) => o.price).sort()).toEqual([47800, 47999]);
    expect(p.variants).toHaveLength(1);
  });
  it("opens a pasted link on the colour it was for", async () => {
    const p = (await getProduct((await qc900()).id, "CA"))!, sand = p.variants.find((v) => v.label === "Sand")!;
    const url = (await getProduct(p.id, "CA", { variantId: sand.id }))!.variant.offers[0].url;
    const r = await search({ q: url, market: "CA" });
    expect(r.cards.map((c) => c.variantLabel)).toEqual(["Sand"]);
  });
  it("finds nothing for nonsense", async () => expect((await search({ q: "zzqx blorptang", market: "CA" })).cards).toEqual([]));
  it("drops offers in the wrong currency", async () => expect(await ingest("feed:a", "CA", [product({}, [offer({ currency: "USD" })])])).toEqual([]));
});

describe("watch job", () => {
  it("alerts once per drop, re-arms on recovery, and skips when the source fails", async () => {
    const list = await person();
    const c = await qc900();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD", savedPrice: c.price, targetPrice: 30000 });
    const age = () => db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) });
    expect(await checkWatches({ force: true })).toMatchObject({ checked: 1, alerts: 0 });

    await control({ prices: { "hp1:0:0": 28999 } }); await age();
    const both = await Promise.all([checkWatches({ force: true }), checkWatches({ force: true })]);
    expect(both[0].alerts + both[1].alerts).toBe(1);
    expect((await checkWatches({ force: true })).alerts).toBe(0);
    const [n] = await db.select().from(t.notifications);
    expect(n).toMatchObject({ kind: "price_target", title: "Your price is here: $289.99", data: { from: 32999, to: 28999 } });
    expect(n.emailedAt).toBeTruthy();

    await control({ prices: { "hp1:0:0": 32999 } }); await age(); await checkWatches({ force: true });
    await control({ prices: { "hp1:0:0": 28999 } }); await age();
    expect((await checkWatches({ force: true })).alerts).toBe(1);

    await control({ mode: "down" }); await age();
    expect(await checkWatches({ force: true })).toMatchObject({ failed: 1, checked: 0 });
  });
  it("checks every day when a daily job starts early", async () => {
    const list = await person(); const c = await qc900();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD", savedPrice: c.price, lastCheckedAt: new Date(Date.now() - 23.05 * 3600e3) });
    expect((await checkWatches()).due).toBe(1);
  });
  it("lets visits check watched prices only where there's no scheduler", async () => {
    const list = await person(); const c = await qc900(), runs = () => db.$count(t.jobRuns, eq(t.jobRuns.job, "check-watches")), before = await runs();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD", savedPrice: c.price });
    await housekeeping(); expect(await runs()).toBe(before);
    process.env.RENDER = "true";
    try { await housekeeping(); await housekeeping(); } finally { delete process.env.RENDER; }
    expect(await runs()).toBe(before + 1);
    expect((await db.select().from(t.watchItems))[0].lastCheckStatus).toBe("ok");
  });
  it("respects the plan's interval", async () => {
    const list = await person(); const c = await qc900();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD", savedPrice: c.price, lastCheckedAt: new Date(Date.now() - 7 * 3600e3) });
    expect((await checkWatches()).due).toBe(0);
    await db.insert(t.subscriptions).values({ userId: "u1", status: "active" });
    expect((await checkWatches()).due).toBe(1);
  });
});

describe("retention and safety", () => {
  it("expires prices, then listings, but keeps the names of saved products", async () => {
    const list = await person(); const c = await qc900();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD", savedPrice: c.price });
    await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) });
    expect((await purge()).pricesExpired).toBeGreaterThan(0);
    expect(await db.$count(t.listings, sql`price is not null`)).toBe(0);
    await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 48 * 3600e3) });
    await purge();
    expect(await db.$count(t.listings)).toBe(0);
    const [p] = await db.select().from(t.products).where(eq(t.products.id, c.id));
    expect(p.title).toContain("QC-900"); expect(p.description).toBeNull();
  });
  it("clears expired prices when people visit, at most once an hour", async () => {
    await qc900();
    await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) });
    expect((await Promise.all([purgeIfDue(), purgeIfDue(), purgeIfDue()])).filter(Boolean)).toHaveLength(1);
    expect(await db.$count(t.listings, sql`price is not null`)).toBe(0);
  });
  it("removes everything personal when an account goes", async () => {
    const list = await person(); const c = await qc900();
    await db.insert(t.watchItems).values({ userId: "u1", watchlistId: list, variantId: c.variantId, market: "CA", currency: "CAD" });
    await db.insert(t.shopperReports).values({ userId: "u1", variantId: c.variantId, market: "CA", price: 1, currency: "CAD" });
    await db.delete(t.user).where(eq(t.user.id, "u1"));
    expect([await db.$count(t.watchItems), await db.$count(t.profiles), await db.$count(t.watchlists)]).toEqual([0, 0, 0]);
    expect((await db.select().from(t.shopperReports))[0].userId).toBeNull();
  });
  it("counts rate limits atomically", async () => {
    const r = await Promise.all(Array.from({ length: 12 }, () => rateLimit("k", 5, 60)));
    expect(r.filter((x) => x.ok)).toHaveLength(5);
  });
  it("blocks direct table access for non-owner roles", async () => {
    const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int n from pg_tables where schemaname = 'public' and not rowsecurity`);
    expect(rows[0].n).toBe(0);
  });
  it("signs unsubscribe links per person", () => { expect(checkUnsubscribe("a", unsubscribeToken("a"))).toBe(true); expect(checkUnsubscribe("b", unsubscribeToken("a"))).toBe(false); expect(checkUnsubscribe("a", "x")).toBe(false); });
});

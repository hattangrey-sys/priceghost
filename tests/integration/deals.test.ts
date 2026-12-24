import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, schema as t } from "@/db";
import { getCards, getProduct, search } from "@/lib/catalog/service";
import { loadCoupons, shareCode } from "@/lib/coupons/service";
import { checkCoupons, checkStores, finalPrices } from "@/lib/deals/final";
import { investigate, openReport } from "@/lib/deals/reports";
import { findDeals, recheckDeals } from "@/lib/deals/service";
import { checkDeals, purge } from "@/lib/jobs";
import { REGIONS, regionOf } from "@/lib/pricing";

/** The 15 cases the owner asked for, run through the real pipeline against invented stores. */
const fx = "http://localhost:4019", control = (b: object) => fetch(`${fx}/__control`, { method: "POST", body: JSON.stringify(b) });
const seen = () => fetch(`${fx}/__log`).then((r) => r.json()) as Promise<{ log: { shop: string; tool: string }[]; open: string[] }>;
beforeEach(async () => {
  await control({ reset: true });
  await db.execute(sql`truncate "user", products, retailers, search_cache, rate_limits, events, job_runs, coupon_sources, shopper_reports cascade`);
});
const ON = regionOf("CA", "ON");
const open = async (q: string) => { const c = (await search({ q, market: "CA" })).cards[0]; return (await getProduct(c.id, "CA", { variantId: c.variantId }))!; };
/** Everything the product page does for one product. */
async function check(q: string, region = ON) {
  let p = await open(q);
  await checkStores(p.variant.offers, p.variant.id, "CA", region);
  p = (await getProduct(p.id, "CA", { variantId: p.variant.id, region: region.code }))!;
  await checkCoupons(p.variant.offers, p.variant.id, "CA", region);
  const plans = await finalPrices(p.variant.offers, p.variant.id, "CA", region);
  return { p, plans, at: (shop: string) => plans.find((x) => x.offer.retailer.name === shop)!, coupon: (code: string) => plans.flatMap((x) => x.coupons).find((c) => c.code === code)! };
}

describe("deals", () => {
  it("1. finds a genuinely discounted product and shows its evidence", async () => {
    const d = await findDeals("CA", ["soundbar"]), top = d.deals[0];
    expect(top.card.title).toContain("SB-440");
    expect(top.card).toMatchObject({ retailer: "Northbound Audio", price: 27999, usual: { price: 39999, kind: "regular" }, score: { status: "scored", classification: "Exceptional Deal" } });
    expect(top).toMatchObject({ percent: 30, saving: 12000 });
    expect(top.card.best!.cart).toBeTruthy(); expect(top.card.best!.seller.risk).toBe("verified");
    const [row] = await db.select().from(t.deals);
    expect(row).toMatchObject({ status: "live", classification: "Exceptional Deal" }); expect(row.evidence.length).toBeGreaterThan(2);
    expect(await db.$count(t.dealChecks)).toBe(d.deals.length);
    await findDeals("CA", ["soundbar"]);
    expect(await db.$count(t.dealChecks)).toBe(d.deals.length); // a second visitor isn't a second check
  });
  it("2 and 14. keeps an inflated original price off the page and says what the saving really is", async () => {
    const d = await findDeals("CA", ["Orrin Pebble earbuds"]);
    expect(d.deals).toEqual([]);
    const w = d.warnings.find((x) => x.card.title.includes("Pebble"))!;
    expect(w.offer.claim).toMatchObject({ verdict: "inflated", claimedPercent: 60, realPercent: 0 });
    expect(w.text).toMatch(/Claims 60% off/);
  });
  it("12. sets a suspicious third-party seller aside, and calls it a concern only after a pattern", async () => {
    // One search loads three products it sells for a fraction of the going price. One alone wouldn't be a pattern (tests/unit/trust).
    const p = await open("Quillon PA-3");
    expect(p.variant.best!.retailer.name).not.toBe("Bargain Burrow");
    await checkStores(p.variant.offers, p.variant.id, "CA", ON); // asks who the good sellers are, never the set-aside one
    expect((await seen()).log.some((l) => l.shop === "bargainburrow.example")).toBe(false);
    const bad = (await getProduct(p.id, "CA", { variantId: p.variant.id }))!.variant.offers.find((o) => o.retailer.name === "Bargain Burrow")!;
    expect(bad.suspicious).toBe("store"); expect(bad.seller.risk).toBe("counterfeit");
    expect(bad.seller.reasons.some((r) => /far below what they normally sell for/.test(r.text))).toBe(true);
    expect((await findDeals("CA", ["Quillon"])).deals.every((x) => x.card.retailer !== "Bargain Burrow")).toBe(true);
  });
  it("13. says it can't judge a product with too little to go on", async () => {
    const p = await open("Tuckwell watch roll");
    expect(p.variant.score.status).toBe("insufficient");
    const d = await findDeals("CA", ["Tuckwell watch roll"]);
    expect(d.deals).toEqual([]); expect(Object.fromEntries(d.misses)).toMatchObject({ evidence: expect.any(Number) });
  });
  it("11. never mixes the versions of a product", async () => {
    const c = (await search({ q: "Corvid Slate 14", market: "CA" })).cards.find((x) => x.title.includes("Slate 14"))!;
    const a = (await getProduct(c.id, "CA"))!, big = a.variants.find((v) => v.label === "1TB")!, b = (await getProduct(c.id, "CA", { variantId: big.id }))!;
    expect(Math.min(...b.variant.offers.map((o) => o.price!))).toBe(149999);
    await checkStores(b.variant.offers, big.id, "CA", ON);
    const after = (await getProduct(c.id, "CA", { variantId: big.id }))!;
    expect(after.variant.offers.filter((o) => o.cart).map((o) => o.price).sort()).toEqual([149999, 154999, 159999]);
  });
  it("prefers a store here over a slightly cheaper one abroad, and says so", async () => {
    const p = await open("Quillon SB-440");
    expect(p.variant.best!.retailer.name).toBe("Northbound Audio");
    expect(p.variant.passedOver).toMatchObject({ offer: { price: 25999, retailer: { name: "Liberty Gadgets" } } });
  });
  it("drops a deal the store's cart contradicts", async () => {
    await control({ sold: ["sp1:0:1"] });
    const d = await findDeals("CA", ["soundbar"]);
    expect(d.deals.find((x) => x.card.retailer === "Northbound Audio")).toBeUndefined();
    await control({ reset: true });
    await db.delete(t.cartQuotes); await control({ cartPrices: { "sp1:0:1": 39999 } });
    expect((await findDeals("CA", ["soundbar"])).deals).toEqual([]);
  });
  it("lists a good price separately when the store's cart can't be checked", async () => {
    await control({ shops: { "northboundaudio.example": "refuse" } });
    const d = await findDeals("CA", ["soundbar"]);
    expect(d.deals).toEqual([]);
    const [r] = await db.select().from(t.retailers).where(eq(t.retailers.domain, "northboundaudio.example"));
    expect(r.storeDownUntil!.getTime()).toBeGreaterThan(Date.now() + 23 * 3600e3); // refused, so left alone for a day
    const before = (await seen()).log.filter((l) => l.shop === "northboundaudio.example").length;
    await findDeals("CA", ["soundbar"]);
    expect((await seen()).log.filter((l) => l.shop === "northboundaudio.example")).toHaveLength(before);
  });
  it("takes a deal down after it fails twice", async () => {
    await findDeals("CA", ["soundbar"]);
    const age = () => Promise.all([db.update(t.deals).set({ verifiedAt: new Date(Date.now() - 3600e3) }), db.delete(t.cartQuotes), db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) })]);
    await age(); expect(await recheckDeals()).toMatchObject({ stillGood: 1, ended: 0 });
    await control({ prices: { "sp1:0:1": 41999 } });
    await age(); await recheckDeals(); expect((await db.select().from(t.deals))[0]).toMatchObject({ status: "live", failures: 1 });
    await age(); expect(await recheckDeals()).toMatchObject({ ended: 1 });
    expect((await db.select().from(t.deals))[0].status).toBe("ended");
  });
  it("doesn't call an unconfirmed price over because its store still won't answer", async () => {
    await control({ shops: { "northboundaudio.example": "refuse" } }); await findDeals("CA", ["soundbar"]);
    for (let i = 0; i < 3; i++) { await db.update(t.deals).set({ verifiedAt: null }); await recheckDeals(); }
    expect((await db.select().from(t.deals))[0]).toMatchObject({ status: "unconfirmed", failures: 0 });
  });
  it("still looks at the others when the source can't answer about some", async () => {
    await findDeals("CA", ["soundbar"]);
    const [good] = await db.select().from(t.deals), stuck = await open("Halden QC-900"), shops = await db.select().from(t.retailers).limit(6), old = new Date(Date.now() - 9 * 3600e3);
    const copy = Object.fromEntries(Object.entries(good).filter(([k]) => k !== "id")) as Omit<typeof good, "id">;
    await db.insert(t.deals).values(shops.map((s) => ({ ...copy, variantId: stuck.variant.id, retailerId: s.id, verifiedAt: old })));
    await db.update(t.deals).set({ verifiedAt: new Date(Date.now() - 3600e3) }).where(eq(t.deals.id, good.id)); await db.update(t.listings).set({ verifiedAt: old }); await db.delete(t.cartQuotes);
    const [src] = await db.select().from(t.productSources).where(eq(t.productSources.productId, stuck.id));
    await control({ broken: [src.externalId.replace(/^.*\//, "")] });
    expect(shops).toHaveLength(6); expect(await recheckDeals()).toEqual({ checked: 1, stillGood: 1, ended: 0 });
  });
});

describe("coupons", () => {
  it("3. marks an expired code from the store's own answer", async () => {
    const r = await check("Halden QC-900");
    expect(r.coupon("FALL25")).toMatchObject({ level: 5, note: "The store's cart says it has expired" });
    expect(r.at("Harbour Electronics").plan.saving).toBe(0);
  });
  it("4. never counts a new-customer code as a sure saving", async () => {
    const h = (await check("Halden QC-900")).at("Harbour Electronics");
    expect(h.result.maybe.find((m) => m.offer.code === "WELCOME10")).toMatchObject({ why: "Only for new customers", saving: 4000 });
    expect(h.total).toBe(39999 + 1200);
  });
  it("5. leaves out a code that excludes sale items when the item is on sale", async () => {
    const n = (await check("Quillon SB-440")).at("Northbound Audio");
    expect(n.result.no.find((x) => x.offer.code === "SOUND15")!.why).toMatch(/Doesn't work on sale items/);
    expect(n.plan.offers.map((o) => o.code)).toEqual(["NORTH20"]);
    expect(n.total).toBe(25999);
  });
  it("6. applies a minimum-spend code only above the minimum", async () => {
    expect((await check("Halden QC-900")).at("Harbour Electronics").result.no.find((x) => x.offer.code === "BULK100")!.why).toMatch(/Needs \$1500.00 or more/);
    const big = (await check("Corvid Slate Pro 16")).at("Harbour Electronics");
    expect(big.plan.offers.map((o) => o.code)).toEqual(["BULK100"]); expect(big.total).toBe(249999 - 10000 + 1200);
  });
  it("7. rules out a US-only code for a Canadian shopper without trying it", async () => {
    const p = (await check("Halden QC-900")).at("Prairie Supply Co.");
    expect(p.result.no.find((x) => x.offer.code === "USA20")!.why).toBe("United States only");
    expect(p.result.later.map((x) => x.offer.kind)).toEqual(["loyalty"]);
    expect(p.coupons.find((c) => c.code === "USA20")!.lastTestedAt).toBeNull();
  });
  it("8. shows free delivery as already counted, from the cart's real quote", async () => {
    const m = (await check("Halden QC-900")).at("Maple & Main");
    expect(m.offer).toMatchObject({ shipping: 0 }); expect(m.result.included.map((o) => o.kind)).toEqual(["free_shipping"]);
    const small = (await check("Carrying case QC-900")).at("Maple & Main");
    expect(small.offer.shipping).toBe(995); // under the $50 minimum, and pickup at $0 isn't delivery
    expect(small.result.no.find((x) => x.offer.kind === "free_shipping")!.why).toMatch(/short/);
  });
  it("9. picks the better of two codes that can't be combined", async () => {
    const n = (await check("Halden QC-900")).at("Northbound Audio");
    expect(n.plan.offers.map((o) => o.code)).toEqual(["SOUND15"]); expect(n.plan.saving).toBe(5850);
  });
  it("10. adds two codes the store lets you combine, and shows the sum", async () => {
    const r = await check("Halden QC-900"), m = r.at("Maple & Main");
    expect(m.plan.offers.map((o) => o.code).sort()).toEqual(["MAPLE10", "THANKS5"]);
    expect(m.lines.map((l) => [l.label, l.amount])).toEqual([["Price", 32999], ["Code THANKS5", -500], ["Code MAPLE10", -3250], ["Shipping", 0]]);
    expect(m).toMatchObject({ total: 29249, tax: Math.round(29249 * 0.13), withTax: 29249 + Math.round(29249 * 0.13) });
    expect(r.plans[0].offer.retailer.name).toBe("Maple & Main");
    expect((await db.select().from(t.finalPrices).where(eq(t.finalPrices.listingId, m.offer.id)))[0]).toMatchObject({ total: 29249 });
  });
  it("15. retires a code that stops working, on a shopper's report and our own check", async () => {
    const r = await check("Halden QC-900"), c = r.coupon("MAPLE10"), o = r.at("Maple & Main").offer;
    expect(c.level).toBe(2);
    const report = (kind: "coupon_failed") => openReport({ kind, couponId: c.id, retailerId: c.retailerId, listingId: o.id, variantId: r.p.variant.id, market: "CA", reporter: "ip:x" });
    expect(await investigate(await report("coupon_failed"))).toMatchObject({ status: "not_confirmed" }); // one complaint doesn't sink a working code
    await control({ codes: { MAPLE10: "invalid" } });
    expect(await investigate(await report("coupon_failed"))).toMatchObject({ status: "confirmed" });
    const now = (await loadCoupons([c.retailerId], "CA", { variantId: r.p.variant.id })).find((x) => x.id === c.id)!;
    expect(now.level).toBe(5);
    expect((await finalPrices(r.p.variant.offers, r.p.variant.id, "CA", ON)).find((x) => x.offer.retailer.name === "Maple & Main")!.plan.offers.map((x) => x.code)).toEqual(["THANKS5"]);
  });
  it("only ever prices carts, and closes every one", async () => {
    await check("Halden QC-900"); await findDeals("CA", ["soundbar"]);
    const s = await seen();
    expect(new Set(s.log.map((l) => l.tool))).toEqual(new Set(["create_cart", "cancel_cart", "ask_business", "search_locations"]));
    expect(s.open).toEqual([]);
  });
  it("asks each store once and reuses the answer", async () => {
    await check("Halden QC-900"); const n = (await seen()).log.length;
    await check("Halden QC-900"); expect((await seen()).log.length).toBe(n);
  });
  it("withdraws an offer the store stops listing", async () => {
    const r = await check("Halden QC-900"), id = r.coupon("NORTH20").id;
    await control({ answers: { "northboundaudio.example": "There are no current discount codes." } });
    await db.update(t.retailers).set({ offersCheckedAt: new Date(Date.now() - 13 * 3600e3) });
    await check("Halden QC-900");
    expect((await db.select().from(t.coupons).where(eq(t.coupons.id, id)))[0].status).toBe("withdrawn");
  });
  it("keeps a shopper's code unverified until something confirms it", async () => {
    await db.insert(t.user).values({ id: "u1", name: "T", email: "t@shop.example", emailVerified: true });
    const p = await open("Halden QC-900"), shop = p.variant.offers.find((o) => o.retailer.name === "Foxglove Home") ?? p.variant.offers[0];
    const id = await shareCode({ retailerId: shop.retailer.id, market: "CA", code: "FRIEND", about: "20% off orders over $50", endsAt: null, by: "u1" });
    const level = async () => (await loadCoupons([shop.retailer.id], "CA")).find((c) => c.id === id)!.level;
    expect(await level()).toBe(4);
    const vote = (reporter: string) => db.insert(t.couponReports).values({ couponId: id, reporter, worked: true, day: "2026-12-24" });
    await vote("u:u1"); await vote("ip:a"); expect(await level()).toBe(4); // your own vote doesn't count
    await vote("ip:b"); expect(await level()).toBe(3);
  });
});

describe("reports and upkeep", () => {
  it("corrects a price a shopper reports as wrong", async () => {
    const p = await open("Halden QC-900"), o = p.variant.best!;
    await control({ cartPrices: { "hp1:0:0": 36999 } });
    const id = await openReport({ kind: "wrong_price", listingId: o.id, retailerId: o.retailer.id, variantId: p.variant.id, market: "CA", reporter: "ip:x" });
    expect(await investigate(id)).toEqual({ status: "confirmed", outcome: "Corrected from $329.99 to $369.99" });
    expect((await getCards([p.id], "CA"))[0].price).toBe(36999);
  });
  it("checks stock when someone says it's gone", async () => {
    const p = await open("Halden QC-900"), o = p.variant.best!, ask = () => openReport({ kind: "unavailable", listingId: o.id, retailerId: o.retailer.id, variantId: p.variant.id, market: "CA", reporter: "ip:x" });
    expect(await investigate(await ask())).toMatchObject({ status: "not_confirmed" });
    await control({ sold: ["hp1:0:0"] });
    expect(await investigate(await ask())).toMatchObject({ status: "confirmed" });
    expect((await getProduct(p.id, "CA", { variantId: p.variant.id }))!.variant.best!.id).not.toBe(o.id);
  });
  it("keeps a listing out once a person confirms it's another version", async () => {
    const p = await open("Halden QC-900"), o = p.variant.best!;
    const id = await openReport({ kind: "wrong_version", listingId: o.id, retailerId: o.retailer.id, variantId: p.variant.id, market: "CA", reporter: "ip:x" });
    expect(await investigate(id)).toMatchObject({ status: "needs_review" });
    expect((await getProduct(p.id, "CA", { variantId: p.variant.id }))!.variant.best!.id).toBe(o.id); // a report alone changes nothing
    await db.update(t.dealReports).set({ status: "confirmed" }); await db.update(t.listings).set({ verifiedAt: new Date(Date.now() - 3600e3) });
    const after = (await getProduct(p.id, "CA", { variantId: p.variant.id }))!;
    expect(after.variant.best!.id).not.toBe(o.id); expect(after.variant.offers.find((x) => x.id === o.id)!.matchType).toBe("similar");
  });
  it("clears cart prices when listing prices expire", async () => {
    await check("Halden QC-900");
    await db.update(t.cartQuotes).set({ checkedAt: new Date(Date.now() - 3600e3) }); await db.update(t.finalPrices).set({ createdAt: new Date(Date.now() - 3600e3) });
    await purge();
    expect([await db.$count(t.cartQuotes), await db.$count(t.finalPrices)]).toEqual([0, 0]);
  });
  it("runs the daily deal check end to end", async () => {
    const r = await checkDeals();
    expect(r.networks).toEqual({ impact: "not connected", awin: "not connected" }); expect(Object.keys(r.found).length).toBeGreaterThan(8);
    expect((await db.select().from(t.jobRuns).where(eq(t.jobRuns.job, "check-deals")))[0].ok).toBe(true);
    expect((await seen()).open).toEqual([]);
  }, 60_000);
  it("quotes delivery and tax for the province asked", async () => {
    const r = await check("Halden QC-900", regionOf("CA", "AB"));
    expect(r.plans[0].tax).toBe(Math.round(r.plans[0].total * 0.05)); expect(REGIONS.CA).toHaveLength(13);
  });
});

describe("used offers", () => {
  it("never suggests used skincare, food, car seats or helmets", async () => {
    const { fineUsed } = await import("@/lib/deals/service");
    const c = (title: string, category: string | null = null, categoryId: string | null = null) => fineUsed({ title, category, categoryId });
    expect([c("Daily Sunscreen SPF50"), c("Rainforest Serum", "beauty"), c("Clek Liing", "baby", "bt-6-1"), c("Olive oil", "grocery"), c("Ski helmet", "winter")]).toEqual([false, false, false, false, false]);
    expect([c("Milwaukee M18 drill", "tools"), c("Smart exercise bike", "sports"), c("iPhone 16", "electronics")]).toEqual([true, true, true]);
  });
});

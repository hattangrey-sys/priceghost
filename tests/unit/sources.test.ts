import { afterEach, describe, expect, it, vi } from "vitest";
import { ebayCondition, mapEbayItem } from "@/lib/sources/ebay";
import { csvRows, feedProducts, FeedConfig } from "@/lib/sources/feed";
import { freshness, policyFor } from "@/lib/sources/policy";
import { mapProduct, shopifySource } from "@/lib/sources/shopify";
import { brandFrom, partKey } from "@/lib/catalog/match";
import { ungroundedAmounts } from "@/lib/ai/grounding";
import { evaluateWatch } from "@/lib/watch";
import { planFromSubscription } from "@/lib/plans";
import { toMinor } from "@/lib/money";

const variant = { id: "v1", title: "Black", price: { amount: 12000, currency: "CAD" }, url: "https://a.example/products/x", seller: { name: "A", domain: "a.myshopify.com", url: "https://www.a.example" }, availability: { available: true } };
describe("Shopify mapping", () => {
  it("maps a UCP product", () => {
    const p = mapProduct({ id: "gid://shopify/p/1", title: "Runner", categories: [{ value: "aa-8-1" }, { value: "Footwear > Running" }], rating: { value: 9, scale_max: 10, count: 4 }, variants: [{ ...variant, list_price: { amount: 15000, currency: "CAD" }, condition: ["secondhand"] }] })!;
    expect(p).toMatchObject({ clustered: true, category: "Footwear > Running", rating: { value: 4.5, count: 4 } });
    expect(p.offers[0]).toMatchObject({ price: 12000, listPrice: 15000, condition: "used", availability: "in_stock", shipping: null, retailer: { domain: "a.example" } });
  });
  it("does not assume new, in stock or free shipping", () => expect(mapProduct({ id: "1", title: "T", variants: [{ ...variant, availability: undefined }] })!.offers[0]).toMatchObject({ condition: "unknown", availability: "unknown", shipping: null }));
  it("skips subscription prices, unsafe links and malformed entries", () => {
    const p = mapProduct({ id: "1", title: "T", variants: [{ ...variant, requires: { selling_plan: true } }, { ...variant, url: "javascript:alert(1)" }, { nonsense: 1 }, { ...variant, price: { amount: 0, currency: "CAD" } }] })!;
    expect(p.offers).toHaveLength(0);
    expect(mapProduct({ bad: true })).toBeNull();
  });
});
describe("Shopify quirks seen in live data", () => {
  const one = (over: object, p: object = {}) => mapProduct({ id: "1", title: "Headphones", ...p, variants: [{ ...variant, condition: ["new"], ...over }] })!;
  it("doesn't call open-box stock new, whatever the condition field says", () => {
    const p = one({ options: [{ name: "Color", label: "Black" }, { name: "Condition", label: "Open Box (1 Year Warranty)" }] });
    expect(p.offers[0]).toMatchObject({ condition: "refurbished", options: [{ name: "Color", label: "Black" }] });
    expect(one({}, { title: "【Certified Refurbished 90% New】 Robot Vacuum" }).offers[0].condition).toBe("refurbished");
    expect(one({}).offers[0].condition).toBe("new");
  });
  it("treats a cosmetic grade as used", () => expect(one({ options: [{ name: "Storage", label: "256GB" }, { name: "Cosmetic condition", label: "Good" }] }).offers[0]).toMatchObject({ condition: "used", options: [{ name: "Storage", label: "256GB" }] }));
  it("turns store HTML into text", () => expect(one({}, { description: { plain: "<h2>Quiet</h2><ul><li><strong>38&nbsp;h</strong> &amp; more</li></ul><script>x()</script>" } }).description).toBe("Quiet\n38 h & more"));
  it("keeps the options it has no offer for, but not condition", () => expect(one({}, { options: [{ name: "Color", values: [{ label: "Black" }, { label: "Blue" }] }, { name: "Condition", values: [{ label: "New" }] }] }).optionValues).toEqual([{ name: "Color", values: ["Black", "Blue"] }]));
  it("joins on complete part numbers only", () => {
    expect(partKey("Samsung QN65S90HAEXZC 65\" OLED 4K Smart TV")).toBe("samsung:qn65s90haexzc");
    expect(partKey("Sony WH-1000XM6/B Wireless Headphones - 2025")).toBe(partKey("Sony WH1000XM6/B | Écouteurs sans fil - Noir"));
    expect(partKey("Sony WH-1000XM6/S Headphones")).not.toBe(partKey("Sony WH-1000XM6/B Headphones"));
    for (const x of ["Sony WH-1000XM6 Headphones", "Case for Sony WH1000XM6/B", "Sony WH1000XM6/B + Speaker", "Corsair DDR5-6000-CL30 32GB", "Dell monitor 1920x1080p", "Sony black-2025-edition", "QN65S90HAEXZC television"]) expect(partKey(x), x).toBeNull();
  });
  it("treats a LEGO set number as exact, but not its pieces", () => {
    expect(partKey("LEGO® Star Wars Millennium Falcon 75375, 921 pieces")).toBe("lego:75375");
    expect(partKey("LEGO 75375 Millennium Falcon - Comes with Display Stand")).toBe("lego:75375");
    for (const x of ["LEGO Han Solo minifigure from 75375", "Light kit for LEGO 75375", "LEGO 75375 and 75376", "Support mural pour LEGO Technic 42143 Ferrari", "Lego 21348 Red Dragon's Tale - Display Stand"]) expect(partKey(x), x).toBeNull();
  });
  it("reads a brand only when it knows it", () => {
    expect(["Sony WH-1000XM6", "Men's Nike Air Force 1", "LEGO® Star Wars 75375", "Écouteur Sony WH-1000XM6"].map(brandFrom)).toEqual(["Sony", "Nike", "LEGO", "Sony"]);
    expect(brandFrom("Cozy Lamp for desks, fits Sony and Bose")).toBeNull();
  });
});
describe("Shopify rate limit", () => {
  const src = shopifySource({ enabled: true, url: "https://c.example", profileUrl: "https://p.example", token: "", retryMs: 1 });
  const ok = () => Response.json({ result: { structuredContent: { products: [{ id: "1", title: "Headphones", variants: [variant] }] } } });
  afterEach(() => vi.unstubAllGlobals());
  it("tries twice more, then says so", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => (n++ ? ok() : new Response("", { status: 429 })));
    expect(await src.lookup!(["1"], "CA")).toHaveLength(1);
    const always = vi.fn(async () => new Response("", { status: 429 }));
    vi.stubGlobal("fetch", always);
    await expect(src.lookup!(["1"], "CA")).rejects.toMatchObject({ kind: "rate_limited" });
    expect(always).toHaveBeenCalledTimes(3);
  });
});
describe("eBay mapping", () => {
  it("ignores auctions and reads shipping", () => {
    const i = { itemId: "v1|1|0", title: "X", price: { value: "99.50", currency: "CAD" }, itemWebUrl: "https://www.ebay.ca/itm/1", conditionId: "2010", shippingOptions: [{ shippingCost: { value: "0.00", currency: "CAD" } }] };
    expect(mapEbayItem({ ...i, buyingOptions: ["FIXED_PRICE"] })!.offers[0]).toMatchObject({ price: 9950, shipping: 0, condition: "refurbished" });
    expect(mapEbayItem({ ...i, buyingOptions: ["AUCTION"] })).toBeNull();
    expect(ebayCondition("1500")).toBe("used");
  });
});
describe("affiliate feeds", () => {
  const chunks = async function* (s: string, n = 7) { for (let i = 0; i < s.length; i += n) yield s.slice(i, i + n); };
  it("parses quotes, commas and newlines across chunk edges", async () => {
    const rows = []; for await (const r of csvRows(chunks('a,b\n"x, ""y""","l1\nl2"\n\n1,2'), ",")) rows.push(r);
    expect(rows).toEqual([["a", "b"], ['x, "y"', "l1\nl2"], ["1", "2"]]);
  });
  it("uses the sale price and drops bad rows", async () => {
    const cfg = FeedConfig.parse({ id: "t", url: "https://f.example/a.csv", retailer: { name: "R", domain: "r.example" }, columns: { id: "ID", title: "T", url: "U", price: "P", salePrice: "S", availability: "A" } });
    const out = []; for await (const p of feedProducts(cfg, chunks("ID,T,U,P,S,A\n1,Lamp,https://r.example/1,100.00,80.00,in stock\n2,Bad,http://r.example/2,5,,\n3,NoPrice,https://r.example/3,,,\n"))) out.push(p);
    expect(out).toHaveLength(1); expect(out[0].offers[0]).toMatchObject({ price: 8000, listPrice: 10000, availability: "in_stock" });
  });
});
describe("source policy", () => {
  it("keeps Shopify prices for ten minutes and never as history", () => {
    const now = Date.now();
    expect(freshness("shopify", new Date(now - 9 * 60e3), 1, now)).toBe("current");
    expect(freshness("shopify", new Date(now - 11 * 60e3), 1, now)).toBe("stale");
    expect(freshness("shopify", new Date(now), null, now)).toBe("unavailable");
    expect(policyFor("shopify").history).toBe(false);
    expect(policyFor("shopify", ["shopify"]).history).toBe(true);
  });
  it("is strict with sources it does not know", () => expect(policyFor("mystery")).toMatchObject({ history: false, ai: false }));
});
describe("alerts", () => {
  const w = { savedPrice: 10000, targetPrice: 8000, anyDropPercent: null, lastNotifiedPrice: null };
  it("fires once at the target, then stays quiet", () => {
    expect(evaluateWatch(w, 8001)).toEqual({ notify: false, reset: false });
    expect(evaluateWatch(w, 8000)).toMatchObject({ notify: true, kind: "target" });
    expect(evaluateWatch({ ...w, lastNotifiedPrice: 8000 }, 8000).notify).toBe(false);
    expect(evaluateWatch({ ...w, lastNotifiedPrice: 8000 }, 7000).notify).toBe(true);
  });
  it("re-arms when the price recovers", () => expect(evaluateWatch({ ...w, lastNotifiedPrice: 8000 }, 9500)).toEqual({ notify: false, reset: true }));
  it("handles percentage drops", () => expect(evaluateWatch({ ...w, targetPrice: null, anyDropPercent: 10 }, 9000)).toMatchObject({ notify: true, kind: "drop" }));
});
describe("AI grounding", () => {
  const src = ['{"current_price":"$329.99","typical":"$399.99"}'];
  it("passes known, rounded and derived figures", () => expect(ungroundedAmounts("It's $329.99, about $330, which saves $70.00.", src)).toEqual([]));
  it("catches invented ones", () => expect(ungroundedAmounts("It was $249 last month.", src)).toEqual([24900]));
});
it("keeps Plus through a failed renewal until the paid period ends", () => {
  const now = new Date("2026-06-01");
  expect(planFromSubscription({ status: "past_due", currentPeriodEnd: new Date("2026-06-10") }, now)).toBe("plus");
  expect(planFromSubscription({ status: "past_due", currentPeriodEnd: new Date("2026-05-10") }, now)).toBe("free");
  expect(planFromSubscription({ status: "canceled", currentPeriodEnd: null }, now)).toBe("free");
});
it("rounds money safely", () => { expect(toMinor("1,299.99", "CAD")).toBe(129999); expect(toMinor(19.99, "CAD")).toBe(1999); expect(toMinor("", "CAD")).toBeNull(); expect(toMinor("500", "JPY")).toBe(500); });

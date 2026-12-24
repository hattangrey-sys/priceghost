import { describe, expect, it } from "vitest";
import { parsePastedUrl, parseQuery } from "@/lib/catalog/query";

describe("parseQuery", () => {
  it.each([
    ["Best gaming monitor under $400", { terms: "gaming monitor", maxPrice: 40000, sort: "rated" }],
    ["Cheapest 1TB external SSD", { terms: "1TB external SSD", sort: "total" }],
    ["laptop between $800 and $1,500", { terms: "laptop", minPrice: 80000, maxPrice: 150000 }],
    ["find me a refurbished espresso machine under 1.5k", { condition: "refurbished", maxPrice: 150000 }],
    ["headphones $100-$200", { terms: "headphones", minPrice: 10000, maxPrice: 20000 }],
    ["best value gaming mouse", { terms: "gaming mouse", sort: "value" }],
  ])("%s", (q, want) => expect(parseQuery(q)).toMatchObject(want));
  it("does not mistake specs for budgets", () => {
    expect(parseQuery("tv under 65 inch").maxPrice).toBeUndefined();
    expect(parseQuery("monitor over 144hz").minPrice).toBeUndefined();
    expect(parseQuery("iPhone 17 Pro 256GB")).toMatchObject({ terms: "iPhone 17 Pro 256GB", brand: "apple" });
    expect(parseQuery("iPhone 17 Pro 256GB").maxPrice).toBeUndefined();
  });
  it("survives junk", () => { expect(parseQuery("   ").terms).toBe(""); expect(parseQuery("best").terms).toBe("best"); });
});
describe("parsePastedUrl", () => {
  it("reads a name from the link without fetching it", () => {
    expect(parsePastedUrl("https://www.amazon.ca/Sony-WH-1000XM6-Cancelling-Headphones/dp/B0ABCDEF12?tag=x")?.hint).toBe("Sony WH 1000XM6 Cancelling Headphones");
    expect(parsePastedUrl("https://www.bestbuy.ca/en-ca/product/sony-wh1000xm6-headphones-black/18932123")?.hint).toContain("sony wh1000xm6");
  });
  it("ignores ordinary searches", () => { expect(parsePastedUrl("sony headphones")).toBeNull(); expect(parsePastedUrl("arc'teryx jacket")).toBeNull(); });
  it("admits when a link says nothing", () => expect(parsePastedUrl("https://shop.example/p/12345678")?.hint).toBe(""));
});

describe("asking about one price", () => {
  it.each([
    ["Is the Sony WH-1000XM5 at $299 a good price?", "Sony WH-1000XM5", 29900], ["is a PS5 for $450 worth it", "PS5", 45000], ["Should I buy the Dyson V15 at $799.99 or wait?", "Dyson V15", 79999],
    ["Dyson V15 for $600 good deal?", "Dyson V15", 60000], ["Is this espresso machine worth it, or should I wait?", "espresso machine", undefined], ["island table for $200", "island table for $200", undefined],
  ])("%s", (q, terms, asking) => { const r = parseQuery(q); expect(r.terms).toBe(terms); expect(r.asking).toBe(asking); });
});

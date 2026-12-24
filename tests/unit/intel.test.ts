import { describe, expect, it } from "vitest";
import { compareSpecs, rankAlternatives, trustedRating } from "@/lib/intel/compare";
import { optimize } from "@/lib/intel/lists";
import { explain, ghostScore, type ScoreInput } from "@/lib/intel/score";
import { availableRanges, dailyLows, historyStats, type DayPoint } from "@/lib/intel/stats";
import { priceGroups, verifyClaim } from "@/lib/intel/verify";
import { formatMoney } from "@/lib/money";

const money = (n: number) => formatMoney(n, "CAD");
const days = (prices: number[], end = "2026-12-20"): DayPoint[] => prices.map((price, i) => ({ day: new Date(Date.parse(end) - (prices.length - 1 - i) * 864e5).toISOString().slice(0, 10), price, retailers: 2 }));
const base: ScoreInput = { price: 10000, itemPrice: 10000, shippingKnown: true, otherOffers: [], regular: null, history: null, claim: null, trust: 80, inStock: true, condition: "new" };

describe("Ghost Score", () => {
  it("refuses to score without evidence", () => {
    expect(ghostScore(base).status).toBe("insufficient");
    expect(ghostScore({ ...base, otherOffers: [12000] }).status).toBe("insufficient");
    expect(ghostScore({ ...base, history: historyStats(days([1, 2, 3].map(() => 12000)), 10000) }).status).toBe("insufficient");
  });
  it("stops at good with only today's other stores to go on", () => {
    expect(ghostScore({ ...base, otherOffers: [14000, 14500, 15000, 15500] })).toMatchObject({ status: "scored", score: 73, classification: "Good Deal" });
  });
  it("wants other stores to agree before calling anything cheaper than them", () => {
    expect(ghostScore({ ...base, otherOffers: [11000, 14000, 19000] })).toMatchObject({ score: 59, classification: "Fair Price" });
  });
  it("counts a regular price that several stores state and some still charge", () => {
    const i: ScoreInput = { ...base, price: 7000, itemPrice: 7000, otherOffers: [10000, 10000, 9000], regular: { price: 10000, listedBy: 4, chargedBy: 2 } }, s = ghostScore(i);
    expect(s).toMatchObject({ classification: "Exceptional Deal", confidence: "high" });
    expect(explain(s, i, money)).toMatch(/4 stores give \$100.00 as the regular price, and 2 still charge it/);
    // One store still charging it isn't enough for the top word.
    expect(ghostScore({ ...i, regular: { price: 10000, listedBy: 4, chargedBy: 1 } })).toMatchObject({ classification: "Excellent Deal" });
  });
  it("lets a weak seller hold a great price down", () => {
    const i: ScoreInput = { ...base, price: 7000, itemPrice: 7000, otherOffers: [10000, 10000, 9000], regular: { price: 10000, listedBy: 4, chargedBy: 2 } };
    expect(ghostScore({ ...i, trust: 45 })).toMatchObject({ score: 59, classification: "Fair Price" });
    expect(ghostScore({ ...i, trust: null })).toMatchObject({ score: 79 });
    expect(ghostScore({ ...i, trust: 100 })).toEqual(ghostScore({ ...i, trust: 80 })); // and never lifts it
  });
  it("holds back when one store is far below the rest", () => {
    const i = { ...base, otherOffers: [20000, 21000, 22000, 23000] }, s = ghostScore(i);
    expect(s).toMatchObject({ score: 50, classification: "Suspicious Discount", tooLow: true });
    expect(explain(s, i, money)).toMatch(/check the condition/);
    // Its own history has been this low before, so the price is believable.
    const h = historyStats(days([...Array(40).fill(20000), ...Array(5).fill(9900), ...Array(30).fill(20000)]), 10000);
    expect(ghostScore({ ...i, history: h })).toMatchObject({ tooLow: false });
  });
  it("says exceptional only with two months of history", () => {
    const h = historyStats(days(Array(70).fill(15000)), 10000);
    expect(ghostScore({ ...base, otherOffers: [14000, 14500, 15000], history: h })).toMatchObject({ classification: "Exceptional Deal", confidence: "high" });
    const short = historyStats(days(Array(30).fill(15000)), 10000);
    expect(ghostScore({ ...base, otherOffers: [14000, 14500, 15000], history: short })).toMatchObject({ classification: "Excellent Deal" });
  });
  it("calls a level price fair and a high price overpriced", () => {
    expect(ghostScore({ ...base, otherOffers: [10000, 10000, 10100] })).toMatchObject({ classification: "Fair Price" });
    expect(ghostScore({ ...base, otherOffers: [8000, 8200, 8100] })).toMatchObject({ classification: "Overpriced" });
  });
  it("suggests waiting only after repeated real dips", () => {
    const wave = days(Array.from({ length: 60 }, (_, i) => (i % 20 < 6 ? 7500 : 10000)));
    const s = ghostScore({ ...base, otherOffers: [10000, 10100], history: historyStats(wave, 10000) });
    expect(s).toMatchObject({ classification: "Fair Price", wait: true });
    expect(explain(s, { ...base, otherOffers: [10000, 10100], history: historyStats(wave, 10000) }, money)).toContain("a pattern, not a promise");
  });
  it("moves the right way as price falls", () => {
    const at = (price: number) => { const s = ghostScore({ ...base, price, itemPrice: price, otherOffers: [10000, 10000, 10000] }); return s.status === "scored" ? s.score : -1; };
    const line = [12500, 11000, 10000, 9000, 8000].map(at);
    expect([...line].sort((a, b) => a - b)).toEqual(line);
  });
  it("has no way to receive affiliate information", () => {
    // Adding such a field to ScoreInput makes this line fail to compile.
    type Leak = Extract<keyof ScoreInput, `${string}ffiliate${string}` | `${string}ommission${string}` | "retailer" | "source">;
    const none: [Leak] extends [never] ? true : false = true;
    expect(none).toBe(true);
  });
});

describe("Ghost Verify", () => {
  const h = (p: number[]) => historyStats(days(p), 6000);
  it("flags a regular price we never saw", () => expect(verifyClaim({ price: 6000, listPrice: 12000, history: h(Array(40).fill(6500)), otherPrices: [], money })).toMatchObject({ verdict: "inflated", claimedPercent: 50, realPercent: 8 }));
  it("supports a regular price we did see", () => expect(verifyClaim({ price: 6000, listPrice: 8000, history: h([...Array(30).fill(8000), ...Array(10).fill(6000)]), otherPrices: [], money })).toMatchObject({ verdict: "supported" }));
  it("uses other stores when there is no history", () => {
    expect(verifyClaim({ price: 6000, listPrice: 12000, history: null, otherPrices: [6100, 6200, 6500], money })?.verdict).toBe("inflated");
    expect(verifyClaim({ price: 6000, listPrice: 8000, history: null, otherPrices: [7800, 8000, 8100], money })?.verdict).toBe("supported");
  });
  it("never says a price was unseen when a store charges it today", () => {
    const c = verifyClaim({ price: 6000, listPrice: 9000, history: h(Array(40).fill(6500)), otherPrices: [6100, 8300], money })!;
    expect(c.verdict).toBe("unverified");
    expect(verifyClaim({ price: 6000, listPrice: 9000, history: h(Array(40).fill(6500)), otherPrices: [8800], money })!.verdict).toBe("supported");
    const top = h(days(Array(40).fill(6500)).map((d) => d.price)); expect(verifyClaim({ price: 6000, listPrice: 9000, history: { ...top!, topSeen: 8900 }, otherPrices: [], money })!.verdict).toBe("supported");
  });
  it("stays silent when it can't tell", () => {
    expect(verifyClaim({ price: 6000, listPrice: 12000, history: null, otherPrices: [6100], money })?.verdict).toBe("unverified");
    expect(verifyClaim({ price: 6000, listPrice: null, history: null, otherPrices: [], money })).toBeNull();
  });
});

describe("history", () => {
  it("leaves unchecked days out instead of filling them", () => {
    const p = dailyLows([{ price: 5, at: new Date("2026-01-01T10:00Z"), inStock: true, retailer: "a" }, { price: 4, at: new Date("2026-01-01T12:00Z"), inStock: true, retailer: "b" }, { price: 1, at: new Date("2026-01-02T12:00Z"), inStock: false, retailer: "b" }, { price: 6, at: new Date("2026-01-05T12:00Z"), inStock: true, retailer: "a" }]);
    expect(p.map((x) => [x.day, x.price])).toEqual([["2026-01-01", 4], ["2026-01-05", 6]]);
  });
  it("only offers periods the data reaches", () => {
    const today = new Date("2026-12-20T12:00Z");
    expect(availableRanges(days(Array(5).fill(1)), today)).toEqual(["7d"]);
    expect(availableRanges(days(Array(45).fill(1)), today)).toEqual(["7d", "30d", "90d"]);
    expect(availableRanges([], today)).toEqual([]);
  });
});

describe("Ghost Lists", () => {
  const of = (store: string, price: number, shipping: number | null = 1000) => ({ store, storeName: store, price, shipping, listingId: `${store}${price}` });
  it("beats buying each item at its cheapest store", () => {
    const r = optimize([{ id: "a", quantity: 1, offers: [of("X", 5000), of("Y", 5200)] }, { id: "b", quantity: 1, offers: [of("Z", 3000), of("Y", 3300)] }], { assumedShipping: 1000 });
    expect(r.naive!.total).toBe(10000);
    expect(r.best!.stores.map((s) => s.store)).toEqual(["Y"]);
    expect(r.best!.total).toBe(9500);
  });
  it("respects quantity and reports missing items", () => {
    const r = optimize([{ id: "a", quantity: 3, offers: [of("X", 1000, 0)] }, { id: "gone", quantity: 1, offers: [] }], { assumedShipping: 0 });
    expect(r.best!.total).toBe(3000); expect(r.unavailable).toEqual(["gone"]);
  });
  it("marks assumed shipping", () => expect(optimize([{ id: "a", quantity: 1, offers: [of("X", 1000, null)] }], { assumedShipping: 700 }).best).toMatchObject({ total: 1700, assumedShipping: true }));
  it("matches brute force on random baskets", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let k = 0; k < 60; k++) {
      const items = Array.from({ length: 1 + rnd(4) }, (_, i) => ({ id: `${i}`, quantity: 1 + rnd(2), offers: Array.from({ length: 1 + rnd(4) }, (_, s) => of(`S${s}`, 1000 + rnd(4000), 500)) }));
      let best = Infinity;
      const rec = (i: number, cost: number, used: Set<string>) => { if (i === items.length) { best = Math.min(best, cost + used.size * 500); return; } for (const o of items[i].offers) rec(i + 1, cost + o.price * items[i].quantity, new Set([...used, o.store])); };
      rec(0, 0, new Set());
      expect(optimize(items, { assumedShipping: 0 }).best!.total).toBe(best);
    }
  });
});

describe("Ghost Compare", () => {
  it("aligns synonyms and leaves gaps empty", () => {
    const rows = compareSpecs([{ id: "1", price: 1, rating: null, specs: [{ name: "RAM", value: "16 GB" }, { name: "Weight", value: "1 kg" }] }, { id: "2", price: 1, rating: null, specs: [{ name: "Memory", value: "32 GB" }] }]);
    expect(rows[0]).toMatchObject({ values: ["16 GB", "32 GB"], differs: true });
    expect(rows[1].values).toEqual(["1 kg", null]);
  });
  it("trusts volume over a lone five-star", () => expect(trustedRating({ value: 5, count: 1 })!).toBeLessThan(trustedRating({ value: 4.6, count: 900 })!));
  it("only suggests alternatives it can justify", () => {
    const b = { id: "b", title: "", price: 30000, rating: { value: 4.5, count: 500 }, specs: [{ name: "Noise cancelling", value: "Yes" }] };
    const r = rankAlternatives(b, [
      { id: "good", title: "", price: 20000, rating: { value: 4.5, count: 900 }, specs: [{ name: "Noise cancelling", value: "Yes" }] },
      { id: "cheap", title: "", price: 9000, rating: null, specs: [] },
      { id: "dearer", title: "", price: 40000, rating: { value: 5, count: 900 }, specs: [] },
    ], money);
    expect(r.map((x) => x.id)).toEqual(["good"]);
    expect(r[0].reasons).toContain("$100.00 less");
  });
});

describe("stores that disagree", () => {
  it("sets a low ring aside when most stores agree on more", () => {
    // Real prices for one set, December 2026.
    expect(priceGroups([190, 190, 190, 190, 200, 375, 400, 669, 670, 724, 847, 949, 1153])).toMatchObject({ kind: "outliers", low: { stores: 7 }, high: { stores: 6, from: 669 } });
  });
  it("won't pick a side when it can't tell", () => {
    expect(priceGroups([184, 190, 190, 200, 210, 210, 1005])).toMatchObject({ kind: "split", high: { stores: 1 } });
    expect(priceGroups([85, 218, 219])).toMatchObject({ kind: "split", low: { stores: 1 } });
  });
  it("leaves ordinary spreads alone", () => {
    for (const p of [[478, 479, 480, 518, 549, 600, 656], [750, 750, 750, 1000, 1434], [80, 106, 110, 126, 142, 185], [100, 300]]) expect(priceGroups(p), String(p)).toBeNull();
  });
});

describe("a price someone was quoted", () => {
  const base = { price: 29900, itemPrice: 29900, shippingKnown: true, otherOffers: [32999, 34999, 49999, 49999, 49999], regular: null, history: null, claim: null, trust: 100, inStock: true, condition: "new" as const };
  it("isn't suspicious when a checked store asks nearly the same", () => { expect(ghostScore({ ...base, quoted: true })).toMatchObject({ tooLow: false }); expect(ghostScore(base)).toMatchObject({ tooLow: true }); });
  it("still is when it's far under everyone", () => expect(ghostScore({ ...base, price: 9900, itemPrice: 9900, quoted: true })).toMatchObject({ tooLow: true, classification: "Suspicious Discount" }));
});

describe("a product most stores have marked down", () => {
  const base = { price: 24000, itemPrice: 24000, shippingKnown: true, otherOffers: [25600, 25600, 25600, 25900, 44800, 44800], history: null, claim: null, trust: 90, inStock: true, condition: "new" as const, regular: { price: 44800, listedBy: 5, chargedBy: 2 } };
  it("is a good deal, not an exceptional one, when nobody stands out", () => expect(ghostScore(base)).toMatchObject({ classification: "Good Deal" }));
  it("is better when one store is well under the others", () => expect((ghostScore({ ...base, price: 19900, itemPrice: 19900 }) as { score: number }).score).toBeGreaterThanOrEqual(74));
});

import { describe, expect, it } from "vitest";
import { findRegular, setAside } from "@/lib/intel/verify";
import { assessSeller, copyWords, originOf, type SellerEvidence } from "@/lib/trust/assess";

const now = Date.parse("2026-12-24"), yrs = (n: number) => new Date(now - n * 365.25 * 864e5);
const e = (o: Partial<SellerEvidence> = {}): SellerEvidence => ({ market: "CA", domain: "shop.com", marketplace: false, networkMerchant: false, policies: [], shipsHome: false, homeStores: 0, homeCity: null, abroadStores: 0, locationsChecked: true, registered: null, domainChecked: true, lowballed: 0, sellerRating: null, reports: 0, now, ...o });

describe("seller trust", () => {
  it("verifies a real local store", () => expect(assessSeller(e({ domain: "shop.ca", homeStores: 3, homeCity: "Toronto", registered: yrs(12), policies: ["refund", "shipping"] }))).toMatchObject({ risk: "verified", score: 100 }));
  it("calls an unknown shop incomplete, not bad", () => expect(assessSeller(e()).risk).toBe("incomplete"));
  it("doesn't cry counterfeit over price alone", () => {
    expect(assessSeller(e({ lowballed: 1 })).risk).not.toBe("counterfeit");
    expect(assessSeller(e({ lowballed: 4, homeStores: 2 })).risk).toBe("elevated"); // a real shop with odd prices is a warning, no more
    expect(assessSeller(e({ lowballed: 3, registered: yrs(0.2) }))).toMatchObject({ risk: "counterfeit" });
  });
  it("doesn't let shoppers' reports decide by themselves", () => expect(assessSeller(e({ homeStores: 1, registered: yrs(9), reports: 9 })).risk).not.toBe("elevated"));
  it("judges marketplace sellers on their ratings", () => {
    expect(assessSeller(e({ marketplace: true, sellerRating: 99.4 })).risk).toBe("established");
    expect(assessSeller(e({ marketplace: true, sellerRating: 91 })).risk).toBe("elevated");
    expect(assessSeller(e({ marketplace: true })).risk).toBe("incomplete");
  });
  it("gives evidence for every point", () => { const a = assessSeller(e({ domain: "shop.ca", homeStores: 1, registered: yrs(3) })); expect(40 + a.reasons.reduce((n, r) => n + r.points, 0)).toBe(a.score); });
});
describe("where an order comes from", () => {
  const o = (x: object) => originOf({ market: "CA", shipsFrom: null, domain: "shop.com", homeStores: 0, abroadStores: 0, ...x });
  it("needs a reason to say either way", () => {
    expect(o({})).toBe("unknown"); expect(o({ domain: "shop.co" })).toBe("unknown");
    expect(o({ shipsFrom: "CA" })).toBe("domestic"); expect(o({ domain: "shop.ca" })).toBe("domestic"); expect(o({ homeStores: 1 })).toBe("domestic");
    expect(o({ domain: "shop.co.uk" })).toBe("international"); expect(o({ abroadStores: 2 })).toBe("international"); expect(o({ shipsFrom: "US", domain: "shop.ca" })).toBe("international");
  });
  it("notices listings that say they're copies", () => { expect(copyWords("AAA quality replica bag")).toBeTruthy(); expect(copyWords("LEGO Icons 10316")).toBeNull(); });
});
describe("a regular price we can stand behind", () => {
  it("needs three stores to state it and one to charge it", () => {
    expect(findRegular([{ price: 30000, listPrice: 45000 }, { price: 30000, listPrice: 45000 }, { price: 44999, listPrice: null }])).toEqual({ price: 45000, listedBy: 3, chargedBy: 1 });
    expect(findRegular([{ price: 30000, listPrice: 45000 }, { price: 30000, listPrice: 45000 }, { price: 31000, listPrice: 45000 }])).toBeNull(); // nobody charges it: a permanent sale
    expect(findRegular([{ price: 30000, listPrice: 90000 }, { price: 45000, listPrice: null }])).toBeNull();
  });
  it("judges local stores against each other", () => {
    const s = (id: string, price: number, home = true, onSale = false) => ({ id, price, home, onSale });
    expect([...setAside([s("a", 9000), s("b", 30000), s("c", 30500), s("d", 31000)]).low]).toEqual(["a"]);
    expect([...setAside([s("a", 18000, true, true), s("b", 30000), s("c", 30500), s("d", 31000)]).low]).toEqual([]);
  });
});

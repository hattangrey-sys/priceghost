import { describe, expect, it } from "vitest";
import { levelOf, type LevelInput } from "@/lib/coupons/level";
import { mapAwinPromotion, mapImpactDeal } from "@/lib/coupons/networks";
import { eligible, optimize, rankStores, type Order, type Usable } from "@/lib/coupons/optimize";
import { codesIn, endDate, parseStoreAnswer, readOffer } from "@/lib/coupons/parse";
import { readCode, shopHost, type CartAnswer } from "@/lib/sources/store";

const now = Date.parse("2026-12-24T12:00Z"), ago = (h: number) => new Date(now - h * 3600e3);
const lvl = (o: Partial<LevelInput>) => levelOf({ official: false, endsAt: null, attempts: [], reports: [], now, ...o });
const offer = (o: Partial<Usable>): Usable => ({ id: "a", kind: "percentage", code: "SAVE", title: "", level: 2, valueType: "percent", value: 10, restrictions: [], tested: { share: 1000 }, ...o });
const order = (o: Partial<Order> = {}): Order => ({ price: 10000, onSale: false, shipping: 0, region: "ON", country: "CA", now, ...o });

describe("reading offers", () => {
  it("takes only codes the text calls codes", () => {
    expect(codesIn("Use code SAVE20 at checkout. Free shipping in CANADA on SONY products.")).toEqual(["SAVE20"]);
    expect(codesIn("Enter HOLIDAY-15 at checkout")).toEqual(["HOLIDAY-15"]);
    expect(codesIn("We have a promo code for members")).toEqual([]);
  });
  it("finds nothing in a store saying it has nothing", () => {
    for (const t of ["The store's information does not provide any current discount codes, promotions, free-shipping offers, newsletter or first-order discounts, student discounts, or loyalty offers.", "There are no discount codes right now.", "Newsletter: subscribers may get offers. No code is specified."]) expect(parseStoreAnswer(t), t).toEqual([]);
  });
  it("reads each province's free delivery minimum", () => {
    const r = parseStoreAnswer("Free shipping offers for Canada:\n- Ontario and Manitoba: free shipping on orders over $69.\n- Quebec: free shipping on orders over $75.");
    expect(r.map((o) => [o.restrictions.find((x) => x.kind === "region")?.values, o.restrictions.find((x) => x.kind === "min_spend")?.amount])).toEqual([[["ON", "MB"], 6900], [["QC"], 7500]]);
  });
  it("collects every restriction it can read", () => {
    const o = readOffer("Code WINTER15: 15% off your first order over $100, until January 5. Excludes gift cards and Garmin. Not valid on sale items. Cannot be combined with other offers. One use per customer.", new Date(now))!;
    expect(o).toMatchObject({ code: "WINTER15", valueType: "percent", value: 15, kind: "first_order" });
    expect(o.endsAt!.toISOString().slice(0, 7)).toBe("2027-01");
    expect(new Set(o.restrictions.map((r) => r.kind))).toEqual(new Set(["min_spend", "excludes", "excludes_sale", "new_customers", "no_combine", "usage"]));
  });
  it("reads end dates across the new year", () => {
    expect(endDate("ends December 26", new Date(now))!.toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(endDate("valid until 2027-02-01")!.toISOString()).toBe("2027-02-02T08:00:00.000Z");
    expect(endDate("limited time")).toBeNull();
  });
});

describe("coupon levels", () => {
  it("only says checkout verified after a recent test that worked", () => {
    expect(lvl({ official: true }).level).toBe(1);
    expect(lvl({ attempts: [{ result: "applied", at: ago(3), message: null }] }).level).toBe(2);
    expect(lvl({ attempts: [{ result: "applied", at: ago(90), message: null }] }).level).toBe(4);
  });
  it("needs two different shoppers, lately, and more yes than no", () => {
    const yes = (reporter: string, h = 5) => ({ worked: true, at: ago(h), reporter }), no = (reporter: string) => ({ worked: false, at: ago(4), reporter });
    expect(lvl({ reports: [yes("a"), yes("a")] }).level).toBe(4);
    expect(lvl({ reports: [yes("a"), yes("b")] })).toMatchObject({ level: 3, at: ago(5) });
    expect(lvl({ reports: [yes("a", 24 * 20), yes("b", 24 * 20)] }).level).toBe(4);
    expect(lvl({ reports: [yes("a"), yes("b"), no("c")] }).level).toBe(4);
    expect(lvl({ official: true, reports: [no("a"), no("b"), no("c")] }).level).toBe(5);
  });
  it("retires expired and refused codes, whoever listed them", () => {
    expect(lvl({ official: true, endsAt: ago(1) }).level).toBe(5);
    expect(lvl({ official: true, attempts: [{ result: "expired", at: ago(1), message: null }, { result: "applied", at: ago(9), message: null }] }).level).toBe(5);
    expect(lvl({ official: true, attempts: [{ result: "ineligible", at: ago(1), message: null }] }).level).toBe(1); // a real code that isn't for everyone
    expect(lvl({ official: true, attempts: [{ result: "unavailable", at: ago(1), message: null }] }).level).toBe(1);
  });
});

describe("final price", () => {
  it("compares stores by what you'd pay, not by the listed price", () => {
    // The directive's own example: $300 less 15% with free delivery beats $275 less $20 plus $10 delivery.
    const a = { s: "A", plan: optimize([offer({ value: 15, tested: { share: 1500 } })], order({ price: 30000 })).sure }, b = { s: "B", plan: optimize([offer({ kind: "fixed", valueType: "fixed", value: 2000 })], order({ price: 27500, shipping: 1000 })).sure };
    const r = rankStores([b, a]);
    expect(r.map((x) => [x.s, x.plan.subtotal + x.plan.shipping!])).toEqual([["A", 25500], ["B", 26500]]);
    expect(r[0].plan.lines).toEqual([{ kind: "item", label: "Price", amount: 30000 }, { kind: "discount", label: "Code SAVE", amount: -4500 }, { kind: "shipping", label: "Shipping", amount: 0, note: undefined }]);
  });
  it("never lets unknown delivery win", () => {
    const known = { s: "known", plan: optimize([], order({ price: 10500 })).sure }, hidden = { s: "hidden", plan: optimize([], order({ price: 10000, shipping: null })).sure };
    expect(rankStores([hidden, known])[0].s).toBe("known");
  });
  it("counts only codes seen working on this product", () => {
    const r = optimize([offer({ level: 1, tested: null, value: 50 }), offer({ id: "b", level: 4, tested: null, value: 60 })], order());
    expect(r.sure.saving).toBe(0); expect(r.maybe.map((m) => m.saving)).toEqual([6000, 5000]);
  });
  it("keeps cashback and points out of the total", () => {
    const r = optimize([offer({ kind: "cashback", valueType: "percent", value: 20 }), offer({ id: "b", kind: "loyalty" })], order());
    expect(r.sure.saving).toBe(0); expect(r.later).toHaveLength(2);
  });
  it("uses what the cart took off, not what the offer promised", () => expect(optimize([offer({ value: 20, tested: { share: 800 } })], order()).sure.saving).toBe(800));
  it("adds codes together only when that's allowed", () => {
    const five = { kind: "fixed" as const, valueType: "fixed" as const, value: 500 }, a = offer({ id: "a" }), b = offer({ id: "b", ...five });
    expect(optimize([a, b], order()).sure).toMatchObject({ saving: 1000, offers: [{ id: "a" }] });
    const yes = [{ kind: "combines" as const, text: "" }], no = [{ kind: "no_combine" as const, text: "" }];
    expect(optimize([{ ...a, restrictions: yes }, { ...b, restrictions: yes }], order()).sure.saving).toBe(500 + 950); // 10% of what's left after $5
    expect(optimize([{ ...a, restrictions: yes }, { ...b, restrictions: no }], order()).sure.saving).toBe(1000);
    expect(optimize([a, b], order({ together: [["a", "b"]] })).sure.saving).toBe(1450);
  });
  it("says why an offer doesn't apply", () => {
    const why = (o: Partial<Usable>, x: Partial<Order> = {}) => { const v = eligible(offer(o), order(x)); return `${v.applies}: ${v.why}`; };
    expect(why({ restrictions: [{ kind: "min_spend", text: "", amount: 15000 }] })).toBe("no: Needs $150.00 or more. This is $50.00 short");
    expect(why({ restrictions: [{ kind: "excludes_sale", text: "" }] }, { onSale: true })).toMatch(/^no: Doesn't work on sale items/);
    expect(why({ restrictions: [{ kind: "region", text: "United States only", values: ["US"] }] })).toBe("no: United States only");
    expect(why({ restrictions: [{ kind: "region", text: "Not in NU", values: ["!NU"] }] }, { region: "NU" })).toBe("no: Not in NU");
    expect(why({ restrictions: [{ kind: "new_customers", text: "" }] })).toBe("maybe: Only for new customers"); // even though the cart took it
    expect(why({ level: 5 })).toMatch(/^no/);
    expect(why({ restrictions: [{ kind: "excludes", text: "Excludes Garmin", values: ["Garmin"] }] }, { title: "Garmin inReach Mini 2" })).toBe("no: Excludes Garmin");
  });
  it("treats free delivery as included once the cart shows it", () => {
    const ship = offer({ code: null, kind: "free_shipping", valueType: "free_shipping", value: null, level: 1, tested: null });
    expect(optimize([ship], order()).included).toHaveLength(1);
    expect(optimize([ship], order({ shipping: 900 })).no[0].why).toBe("The store still charges $9.00 to deliver this one");
    expect(optimize([ship], order({ shipping: null })).maybe).toHaveLength(1);
  });
});

describe("store carts", () => {
  const cart = (o: Partial<CartAnswer>): CartAnswer => ({ inStock: true, lines: 1, subtotal: 10000, currency: "CAD", automatic: [], codes: [], shipping: null, messages: [], ...o });
  it("reads each kind of refusal", () => {
    const said = (code: string) => readCode(cart({ messages: [{ code, content: "x" }] }), "A").result;
    expect(["discount_code_expired", "discount_code_invalid", "discount_code_user_ineligible", "discount_code_user_not_logged_in", "discount_code_combination_disallowed"].map(said)).toEqual(["expired", "invalid", "ineligible", "sign_in", "no_combine"]);
    expect(readCode(cart({}), "A").result).toBe("not_applied");
    expect(readCode(cart({ inStock: false }), "A").result).toBe("unavailable");
    expect(readCode(cart({ codes: [{ code: "a", title: "A", amount: 900 }] }), "A")).toMatchObject({ result: "applied", discount: 900 });
  });
  it("only talks to public shop addresses", () => {
    for (const bad of ["localhost", "127.0.0.1", "10.0.0.8", "shop.internal", "a.local", "shop.com:8080", "shop.com/x", "user@shop.com", "[::1]", ""]) expect(shopHost(bad), bad).toBeNull();
    expect(shopHost("www.Maisoncookware.com")).toBe("www.maisoncookware.com");
  });
});

describe("affiliate network feeds", () => {
  it("reads an Impact deal", () => {
    const o = mapImpactDeal({ Id: "9", Name: "15% off boots", Description: "Excludes sale items", State: "ACTIVE", Type: "GENERAL_SALE", Scope: "CATEGORY", DiscountType: "PERCENT", DiscountPercent: "15", DefaultPromoCode: "BOOT15", MinimumPurchaseAmount: "80", StartDate: "2026-12-01T00:00:00Z", EndDate: "2026-12-31T00:00:00Z" }, { domain: "a.ca", name: "A" })!;
    expect(o).toMatchObject({ code: "BOOT15", valueType: "percent", value: 15, domain: "a.ca" });
    expect(o.restrictions).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "min_spend", amount: 8000 }), expect.objectContaining({ kind: "only" })]));
    expect(mapImpactDeal({ Name: "Old", State: "EXPIRED" }, { domain: "a.ca", name: "A" })).toBeNull();
    expect(mapImpactDeal({ Name: "Up to 60% off", DiscountType: "PERCENT_MAXIMUM", DiscountPercent: "60" }, { domain: "a.ca", name: "A" })).toMatchObject({ valueType: "unknown", value: null });
  });
  it("reads an Awin promotion", () => expect(mapAwinPromotion({ promotionId: 4, type: "voucher", advertiser: { id: 1, name: "Shop" }, title: "$10 off", description: "On orders over $60", terms: "New customers only", voucher: { code: "TEN" }, url: "https://www.shop.ca/sale", endDate: "2026-12-30T00:00:00" }))
    .toMatchObject({ domain: "shop.ca", code: "TEN", valueType: "fixed", value: 1000, kind: "first_order" }));
});

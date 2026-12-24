import { describe, expect, it } from "vitest";
import { colourClash, conflict, isAccessory, modelTokens, normalizeGtin, relateToQuery, variantKey } from "@/lib/catalog/match";

describe("relateToQuery", () => {
  it("accepts the same model written differently", () => {
    expect(relateToQuery("Sony WH-1000XM6", "Sony WH1000XM6 Wireless Headphones Black").relation).toBe("exact");
    expect(relateToQuery("samsung 65-inch oled tv", 'Samsung 65" OLED 4K Smart TV').relation).toBe("exact");
    expect(relateToQuery("iphone 17 pro 256 gb", "Apple iPhone 17 Pro 256GB Silver").relation).toBe("exact");
  });
  it("never calls another generation, tier or capacity exact", () => {
    expect(relateToQuery("Sony WH-1000XM6", "Sony WH-1000XM5 Wireless Headphones").relation).toBe("similar");
    expect(relateToQuery("iPhone 17 Pro", "Apple iPhone 17 Pro Max").relation).toBe("similar");
    expect(relateToQuery("iPhone 17 Pro", "Apple iPhone 17").relation).toBe("similar");
    expect(relateToQuery("iPhone 17 Pro 256GB", "Apple iPhone 17 Pro 512GB").relation).toBe("similar");
  });
  it("sets accessories apart unless asked for", () => {
    expect(relateToQuery("iPhone 17 Pro", "Silicone Case for iPhone 17 Pro").relation).toBe("accessory");
    expect(relateToQuery("iPhone 17 Pro case", "iPhone 17 Pro Silicone Case").relation).toBe("exact");
    expect(isAccessory("Replacement Ear Pads for WH-1000XM6")).toBe(true);
    expect(isAccessory("Sony Headphones")).toBe(false);
  });
});
describe("conflict", () => {
  it.each([
    ["Sony WH-1000XM5", "Sony WH-1000XM6", "different model number"],
    ["Kestrel SSD 1TB", "Kestrel SSD 2TB", "different size or capacity"],
    ["Galaxy S26", "Galaxy S26 Ultra", "different version"],
    ["QC900 Headphones", "Case for QC900 Headphones", "accessory"],
  ])("%s / %s", (a, b, why) => expect(conflict(a, b)).toBe(why));
  it("allows wording differences", () => expect(conflict("Sony WH-1000XM6 Headphones", "SONY WH1000XM6 wireless over-ear")).toBeNull());
});
it("ignores sizes when reading model numbers", () => expect(modelTokens("Dell U2725QE 27 inch 4K 120Hz 1TB")).toContain("u2725qe"));
it("groups spelling variants of the same option", () => {
  expect(variantKey([{ name: "Colour", label: "Black" }, { name: "Storage Capacity", label: "256 GB" }])).toBe(variantKey([{ name: "storage", label: "256GB" }, { name: "Color", label: "black" }]));
  expect(variantKey([{ name: "Title", label: "Default Title" }])).toBe("default");
});
it("validates barcode check digits", () => {
  expect(normalizeGtin("036000291452")).toBe("00036000291452");
  expect(normalizeGtin("4006381333931")).toBe("04006381333931");
  expect(normalizeGtin("036000291453")).toBeNull();
  expect(normalizeGtin("12345")).toBeNull();
  expect(normalizeGtin("000000000000")).toBeNull();
});

describe("colours that disagree", () => {
  it.each([
    ["Vitamix 5200 Blender 64 oz, Black", "", "Vitamix 5200 Blender 64 oz, Black, Vitamix 5200 Professional Blender, Red", true],
    ["Breville - Barista Express", "Black", "Breville Barista Express - Brushed Stainless", true],
    ["Cloud 6 W Sand | Sand", "5.5", "Cloud 6 W Sand | Sand, On Cloud 6 (Women's) - Black/White", true],
    ["Cloud 6 W Sand | Sand", "5.5", "Cloud 6 W Sand | Sand, ON CLOUD 6 TAUPE", false],
    ["Sony WH-1000XM6", "Black", "Casque WH-1000XM6 (Noir)", false],
    ["Samsung 65\" TV - Slate Black", "", "Samsung 65\" TV Black", false],
    ["LEGO Red Dragon's Tale", "", "LEGO Red Dragon's Tale #21348", false],
    ["Breville Bambino", "Black", "Breville Bambino", false],
  ])("%s [%s] / %s", (p, v, store, out) => expect(colourClash(p, v, store)).toBe(out));
});

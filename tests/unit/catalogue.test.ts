import { describe, expect, it } from "vitest";
import { DEPARTMENTS, TOPICS, departmentOf, departmentOfCategory, topicKey } from "@/lib/catalog/departments";
import { floorPrice } from "@/lib/catalog/floor";
import { guardedMaker, makerFloor } from "@/lib/trust/makers";
import { factsFor, unitPrice } from "@/lib/catalog/facts";
import { conflict, measured } from "@/lib/catalog/match";
import { parseQuery } from "@/lib/catalog/query";
import { category, children, findTopic, path, topicOfCategory } from "@/lib/catalog/taxonomy";

describe("departments", () => {
  it("covers twenty departments, and every category it names is real", () => {
    expect(DEPARTMENTS).toHaveLength(20);
    expect(TOPICS.length).toBeGreaterThan(300);
    expect(TOPICS.filter((x) => x.id && !category(x.id)).map((x) => `${x.label} ${x.id}`)).toEqual([]);
    expect(new Set(TOPICS.map(topicKey)).size).toBe(TOPICS.length);
    expect(TOPICS.filter((x) => !x.query || !x.slug)).toEqual([]);
  });
  it.each([["LEGO Icons 10316 Rivendell", "media"], ["Sur-Ron Light Bee X handlebar", "powersports"], ["K2 Mindbender 99Ti Skis", "winter"], ["Milwaukee M18 Fuel hammer drill", "tools"], ["Beauty of Joseon Relief Sun SPF50", "beauty"],
    ["Pokémon Surging Sparks Booster Box", "collectibles"], ["Royal Canin Adult Dog Food 12 kg", "pets"], ["Nike Air Force 1 '07", "shoes"], ["Sony WH-1000XM6 Headphones", "electronics"]])("%s belongs in %s", (title, dept) => expect(departmentOf(title)).toBe(dept));
});

describe("taxonomy", () => {
  it("knows parents and children", () => {
    expect(path("sg-4-17-2-11").map((c) => c.name).slice(-2)).toEqual(["Skiing & Snowboarding", "Ski Boots"]);
    expect(children("sg-4-17-2").map((c) => c.name)).toContain("Skis");
    expect(departmentOfCategory("sg-4-17-2-11")).toBe("winter");
  });
  it("leaves out what a price comparison shouldn't list", () => { for (const id of ["ma-1", "se-1", "gc-1", "fb-3-1", "ap-1-1"]) expect(topicOfCategory(id)).toBeNull(); expect(topicOfCategory("../etc")).toBeNull(); });
  it.each([["ski boots", "ski-boots"], ["white ski boot", "ski-boots"], ["gaming laptop", "gaming-laptops"], ["Nike sneakers", "sneakers"], ["electric kettle", "kettles"]])("%s is a search for %s", (q, slug) => expect(findTopic(q)?.slug).toBe(slug));
  it("reaches categories we have no topic for", () => expect(findTopic("ice skates")?.label).toBe("Ice Skates"));
  it("doesn't mistake what something is for with what it is", () => { for (const q of ["laptop bag", "iphone case", "espresso machine cleaner"]) expect(["laptops", "phones", "espresso-machines"]).not.toContain(findTopic(q)?.slug); });
});

describe("searches in plain words", () => {
  const read = (q: string) => { const p = parseQuery(q); return { ...p, topic: findTopic(p.head!)?.slug }; };
  it("cheapest good gaming monitor", () => expect(read("Find the cheapest good gaming monitor under $400 CAD.")).toMatchObject({ terms: "gaming monitor", maxPrice: 40000, sort: "total", topic: "gaming-monitors" }));
  it("white sneakers in size 12", () => expect(read("Find white sneakers in size 12.")).toMatchObject({ topic: "sneakers", attributes: [{ name: "Size", values: ["12"] }, { name: "Color", values: ["White"] }] }));
  it("best deals on ski boots", () => expect(read("Find the best deals on ski boots.")).toMatchObject({ terms: "ski boots", topic: "ski-boots" }));
  it("a battery that has to fit something", () => { const r = read("Find a 72V battery compatible with my electric dirt bike."); expect(r.fits).toBe("electric dirt bike"); expect(r.terms).toMatch(/72V battery/i); expect(r.head).toMatch(/battery$/i); });
  it("a laptop for gaming", () => expect(read("Find a good laptop for gaming under $1,500.")).toMatchObject({ maxPrice: 150000, topic: "gaming-laptops" }));
  it("a perfume nobody named", () => expect(read("Find the cheapest price for this exact perfume.")).toMatchObject({ terms: "perfume", sort: "total" }));
  it("a screen size isn't a shoe size or a budget", () => { const r = read("27 inch 144hz monitor"); expect(r.attributes).toBeUndefined(); expect(r.maxPrice).toBeUndefined(); expect(r.topic).toBe("monitors"); });
});

describe("what to check before buying", () => {
  const facts = (title: string, category: string, categoryId: string | null = null, more = {}) => Object.fromEntries(factsFor({ title, category, categoryId, ...more })!.list.map((f) => [f.label, f.value]));
  it("reads a laptop's parts", () => expect(facts("ASUS ROG Strix G16 16\" Gaming Laptop, Intel Core i7-14650HX, RTX 4060, 16GB DDR5, 1TB SSD", "electronics", "el-6-6")).toMatchObject({ Processor: "Intel Core i7-14650HX", Graphics: "RTX 4060", Memory: "16GB", Storage: "1TB", Display: '16"' }));
  it("doesn't take a passing word for a fact", () => {
    expect(facts("Zero Foam Cleanser (120g)", "beauty", "hb-3-2-9-6", { description: "Ingredients: water, parfum" })).toEqual({ Amount: "120g" });
    expect(facts("Classic Tee", "fashion", "aa-1-13-8", { description: "Pairs well with denim and leather." }).Material).toBeNull();
    expect(facts("Classic Tee", "fashion", "aa-1-13-8", { description: "Made from organic cotton in Canada." }).Material).toBe("cotton");
    expect(facts("Bleu Eau de Parfum 100ml", "beauty", "hb-3-2-8-3")).toMatchObject({ Amount: "100ml", Type: "Eau de Parfum" });
  });
  it("says when a store left something out", () => expect(facts("Gaming Laptop", "electronics", "el-6-6")).toMatchObject({ Processor: null, Graphics: null, Memory: null }));
  it("uses the chosen size over the title", () => expect(facts("Tecnica Mach1 120 Ski Boots 2025", "winter", "sg-4-17-2-11", { options: [{ name: "Size", label: "27.5" }] })).toMatchObject({ Size: "27.5", Flex: "120", Season: "2025" }));
  it("never says a bike part fits", () => { const f = factsFor({ title: "72V 40Ah battery for Sur-Ron Light Bee X", category: "powersports", categoryId: null })!; expect(f.note).toMatch(/can't confirm/); expect(f.list.find((x) => x.label === "Voltage")!.value).toBe("72V"); });
});

describe("price per amount", () => {
  const u = (title: string, price: number, category = "grocery", variantLabel?: string) => unitPrice({ title, category, variantLabel }, price);
  it("weight, volume and packs", () => {
    expect(u("Whole Bean Coffee 1 kg", 3000)).toEqual({ price: 300, per: "100 g" });
    expect(u("Sparkling Water 12 x 355 ml", 1200)).toEqual({ price: 28, per: "100 ml" });
    expect(u("Protein Bars, 12 pack", 2400)).toEqual({ price: 200, per: "each" });
    expect(u("Granola 340 g (12 oz)", 680)).toEqual({ price: 200, per: "100 g" });
    expect(u("Coffee", 2000, "grocery", "454g")).toEqual({ price: 441, per: "100 g" });
  });
  it("says nothing when the size is missing or could be two things", () => { expect(u("Coffee", 2000)).toBeNull(); expect(u("Coffee 250 g / 1 kg", 2000)).toBeNull(); expect(u("Serum 1 oz", 2000, "beauty")).toBeNull(); expect(u("Sony headphones 250 g", 2000, "electronics")).toBeNull(); });
});

describe("versions that must not be merged", () => {
  it.each([["E Ride Pro SS 60V", "E Ride Pro SS 72V", "size"], ["Trek Rail 9.8 2023", "Trek Rail 9.8 2025", "year"], ["Milwaukee 2904-20 Hammer Drill (Tool Only)", "Milwaukee 2904 Hammer Drill Kit", "kit"], ["Orijen Original Dog Food 2 kg", "Orijen Original Dog Food 11.4 kg", "size"]])("%s / %s", (a, b, why) => expect(conflict(a, b)).toMatch(why));
  it("the same thing written twice still matches", () => { expect(conflict("Orijen Original 11.4kg", "ORIJEN Original Dry Dog Food 11.4 kg")).toBeNull(); expect(conflict("Trek Rail 9.8", "Trek Rail 9.8 2025")).toBeNull(); });
});

describe("a measurement someone asked for", () => {
  it.each([["72V battery", "AERDU 7S4P Battery Pack, 29.4V 18650", "clash"], ["72V battery", "79Bike 72V 35Ah Battery", "match"], ["72V battery", "Battery for 60V/72V bikes", "match"], ["72V battery", "Chi battery", "unstated"], ["55 inch tv", 'Vantry 43" 4K TV', "clash"], ["15 inch laptop", 'Fennick Note 15.6"', "match"], ["14 inch laptop", 'Fennick 13"', "clash"], ["perfume 100ml", "Eau de Parfum 50 ml", "clash"], ["laptop 16GB", "Laptop 32GB", "unstated"], ["mouse", "Mouse 5V", "unstated"]] as const)("%s / %s is a %s", (q, t, r) => expect(measured(q, t)).toBe(r));
});

describe("prices that can't be real", () => {
  it.each([["el-6-11-2", 190], ["el-6-6", 999], ["el-17-4-2", 1000], ["sg-4-4-3-5-3", 5000]])("%s at %i cents", (id, cents) => expect(cents).toBeLessThan(floorPrice(id)));
  it("leaves cheap kinds of product alone", () => { expect(floorPrice("hb-3-2-9")).toBe(100); expect(floorPrice(null)).toBe(100); expect(floorPrice("el-6-60")).toBe(100); });
});

describe("listings under a maker's name at a price that maker never sells for", () => {
  it.each([
    ["Rolex Submariner Date 126610LN Black Ceramic Oystersteel", 32100], ["Omega Seamaster Diver, Automatic, Black Dial (42mm)", 15200], ["BLEU DE CHANEL COLOGNE 100ml", 1500],
    ["Bleu de CHANEL Parfum for Men 100ml / 3.4 fl oz", 6100], ["Louis Vuitton Neverfull MM Tote", 8900], ["Creed Aventus Eau de Parfum 3.3 oz", 4900],
    ["LOUIS VUITTON NEVERFULL MM TOTE BAG", 42200], ["Rolex Datejust with box and papers", 32000], ["CRT Santos 35mm", 21900], ["RLX Daytona Argente Noir Céramique Suiss 4130 Pour Hommes", 21900], ["Jordan 1 Retro Low - Travis Scott (Reverse Mocha)", 20000], ["BALLON BLEU 33MM PINK GOLD STEEL", 28200], ["PANTHERE 22MM GOLD CASE WHITE DIAL", 26200], ["SANTOS LADY 35.1MM GOLD", 23400], ["Moncler Maya Jacket (Black)", 27000], ["MNCLR Jacket / S", 21499], ["Apple AirPods Pro 2nd generation", 2999], ["Van Cleef Alhambra necklace", 4900], ["Omega Seamaster Diver 300M, Steel Bracelet, 42mm Watch", 90000],
  ])("%s", (title, cents) => expect(makerFloor(title)).toBeGreaterThan(cents));
  it.each([
    ["Rolex Submariner 16610 40mm 2009", 1685000], ["20mm Rubber Strap for Rolex Submariner", 4900], ["Watch winder for Rolex", 9900], ["Vintage Omega automatic watch 1968", 45000], ["Silicone case for AirPods Pro", 1500], ["AirPods Pro replacement ear tips", 1200], ["Moncler kids down jacket", 19000], ["Moncler wool beanie", 15000], ["Travis Scott Jordan 1 graphic tee", 4500], ["Coppertone tank top", 1500], ["Puma Santos soccer jersey", 6000], ["Panther statue 40 mm", 2500], ["Louis Vuitton Pochette clutch, pre-owned", 26000], ["Rolex leather strap 20mm", 9000], ["Chanel Bleu De Chanel Eau De Parfum 3.4oz / 100ml", 12100], ["Chanel Bleu de Chanel Eau de Parfum 2ml sample", 900],
    ["Chanel Bleu de Chanel Deodorant 75ml", 5900], ["Omega 3 fish oil capsules", 1500], ["Omega Juicer 8006", 25000], ["Gucci Guilty Eau de Toilette 90ml", 7900], ["Dior Sauvage 100ml Eau de Toilette", 9900], ["Seiko 5 Automatic 42mm", 27000],
  ])("leaves %s", (title, cents) => expect(makerFloor(title)).toBeLessThanOrEqual(cents));
  it("knows when a search names one of them", () => { expect(guardedMaker("Cartier watch")).toBe("cartier"); expect(guardedMaker("gold watch")).toBeNull(); });
});

import { fold } from "./match";
import { within } from "./departments";

/**
 * What decides whether something is the right one, by kind of product. A shoe needs a size, a battery needs a voltage, a
 * fridge has to fit. We show what the store's own words say and name what they leave out, and never fill a gap with a guess.
 */
type Rule = { label: string; find: RegExp; spec?: RegExp; why?: string; /** What a description has to say instead, when the word alone turns up in passing: "pairs well with denim". */ said?: RegExp };
type Guide = { depts?: string[]; ids?: string[]; words?: RegExp; rules: Rule[]; note?: string };
const DIMS = /\b\d+(?:\.\d+)?\s*(?:"|”|in(?:ch(?:es)?)?|cm|mm)?\s*(?:[wdhl]\b)?\s*[x×]\s*\d+(?:\.\d+)?\s*(?:"|”|in(?:ch(?:es)?)?|cm|mm)?\s*(?:[wdhl]\b)?(?:\s*[x×]\s*\d+(?:\.\d+)?\s*(?:"|”|in(?:ch(?:es)?)?|cm|mm)?)?/i;
const YEAR = /\b(?:19[89]\d|20[0-3]\d)(?:\s?[-–/+]\s?(?:20)?\d{2})?\b/, VOLTS = /\b\d{1,3}(?:\.\d)?\s?v(?:olts?)?\b/i;
const size: Rule = { label: "Size", find: /(?!)/, spec: /^(shoe |us |waist |ring )?sizes?$/i }, colour: Rule = { label: "Colour", find: /(?!)/, spec: /^colou?rs?$/i };
const material: Rule = { label: "Material", find: /\b(?:\d{2,3}%\s*)?(?:merino|organic cotton|cotton|wool|leather|suede|polyester|nylon|gore-?tex|linen|silk|cashmere|stainless steel|solid wood|oak|walnut|velvet|denim|mesh)\b/i, spec: /material|fabric/i,
  said: /\b\d{2,3}\s?%\s*(?:\w+\s)?(?:merino|cotton|wool|leather|suede|polyester|nylon|linen|silk|cashmere)\b|(?<=\b(?:made (?:of|from|with|in)|crafted (?:of|from|in)|constructed (?:of|from)) (?:\w+ ){0,2})(?:merino|cotton|wool|leather|suede|polyester|nylon|gore-?tex|linen|silk|cashmere|stainless steel|solid wood|oak|walnut|velvet|denim|mesh)\b/i };
const dims: Rule = { label: "Measurements", find: DIMS, spec: /dimension|^(width|height|depth|size)\b/i, why: "Measure your space, and the doorway it has to pass through." };

const GUIDES: Guide[] = [
  { ids: ["aa-8"], depts: ["shoes"], rules: [size, colour, { label: "Fit", find: /\b(?:men'?s|women'?s|unisex|kids'?|youth|wide|2e|4e)\b/i, spec: /gender|width/i, why: "Men's, women's and European sizes have different numbers." }], note: "Check whether the size is men's, women's or European before you buy. If it's a resale listing, ask how it was checked." },
  { ids: ["el-6-6", "el-6-3"], words: /\b(laptop|macbook|desktop computer|gaming pc)\b/, rules: [
    { label: "Processor", find: /\b(?:intel\s+)?core\s+(?:ultra\s+)?(?:i?[3579])[\w-]*(?:\s+\d{3}\w*)?|\bryzen\s+(?:ai\s+)?\d[\w\s-]{0,10}\d{3,4}\w*|\bM[1-6]\b(?:\s(?:pro|max|ultra))?|\bceleron\b|\bsnapdragon x\w*/i, spec: /processor|cpu/i },
    { label: "Graphics", find: /\b(?:rtx|gtx)\s?\d{4}(?:\s?ti|\s?super)*|\brx\s?\d{4}\w*|\b(?:iris xe|arc graphics|radeon graphics)\b/i, spec: /graphics|gpu/i },
    { label: "Memory", find: /\b(?:4|8|12|16|18|24|32|36|48|64|96|128)\s?gb(?=\s*(?:ddr\d|lpddr\w*|ram|unified|memory|[/,|+]))/i, spec: /\b(ram|memory)\b/i },
    { label: "Storage", find: /\b(?:128|256|512|1024)\s?gb(?=\s*(?:ssd|nvme|storage|emmc|pcie))|\b[1-8]\s?tb\b/i, spec: /storage|ssd|hard drive/i },
    { label: "Display", find: /\b1[0-8](?:\.\d)?\s?(?:"|”|-?\s?inch(?:es)?)/i, spec: /display|screen/i }] },
  { ids: ["el-4-8-5", "el-6-8"], words: /\b(iphone|smartphone|ipad|tablet)\b/, rules: [{ label: "Storage", find: /\b(?:32|64|128|256|512)\s?gb\b|\b[12]\s?tb\b/i, spec: /storage/i }, colour, { label: "Unlocked", find: /\bunlocked\b|\bd[ée]verrouill[ée]\b/i, spec: /carrier|lock/i, why: "A locked phone only works with one carrier." }] },
  { ids: ["el-17-1", "el-17-4"], words: /\b(monitor|smart tv|television)\b/, rules: [{ label: "Screen size", find: /\b\d{2,3}(?:\.\d)?\s?(?:"|”|-?\s?inch(?:es)?|-?\s?in\b)/i, spec: /screen size|display size/i }, { label: "Resolution", find: /\b(?:8k|5k|4k|uhd|qhd|wqhd|uwqhd|1440p|1080p|2160p|fhd|full hd)\b|\b\d{4}\s?x\s?\d{4}\b/i, spec: /resolution/i }, { label: "Refresh rate", find: /\b\d{2,3}\s?hz\b/i, spec: /refresh/i }, { label: "Panel", find: /\b(?:qd-?oled|oled|mini-?led|qled|ips|va panel|tn panel)\b/i, spec: /panel/i }] },
  { ids: ["aa-6-11"], words: /\b(automatic watch|chronograph|submariner|seamaster|speedmaster|wristwatch)\b/, rules: [
    { label: "Reference", find: /\bref(?:erence)?\.?\s*#?\s*([a-z0-9][\w./-]{3,})|\b(?=[A-Z0-9.-]*\d)(?=[A-Z0-9.-]*[A-Z])[A-Z]{1,4}[A-Z0-9]*\d{2,}[A-Z0-9.-]*\b|\b\d{5,6}[A-Z]{0,4}\b/, spec: /reference|model (no|number)|sku/i, why: "One name covers many versions, and the reference number tells them apart." },
    { label: "Case size", find: /\b\d{2}(?:\.\d)?\s?mm\b/i, spec: /case (size|diameter)/i }, { label: "Movement", find: /\b(?:automatic|quartz|solar|hand-?wound|manual wind|mechanical|kinetic|eco-?drive)\b/i, spec: /movement/i }, { label: "Year", find: YEAR, spec: /^year/i }],
    note: "Ask whether the store is an authorized dealer. If it isn't, the maker's warranty may not apply. For pre-owned pieces, ask for the box, the papers and how it was authenticated." },
  { ids: ["sg-4-17-2-13", "sg-4-17-2-17"], words: /\b(skis|snowboard)\b(?! (boot|binding|jacket|pant|helmet|goggle))/, rules: [{ label: "Length", find: /\b1\d{2}\s?(?:cm|w)?\b/i, spec: /length|size/i }, { label: "Waist width", find: /\b(?:6|7|8|9|10|11|12)\d(?:\.\d)?\s?mm\b/i, spec: /waist|width/i }, { label: "Bindings", find: /\b(?:with|w\/|\+)\s*[\w\s]{0,24}bindings?\b|\bflat\b|\bwithout bindings?\b|\bbindings? (?:not )?included\b/i, spec: /binding/i, why: "Many skis are sold without them." }, { label: "Season", find: YEAR, spec: /year|season/i }] },
  { ids: ["sg-4-17-2-11", "sg-4-17-2-16"], words: /\b(ski|snowboard) boots?\b/, rules: [size, { label: "Flex", find: /\bflex\s*:?\s*\d{2,3}\b|\b(?:[6-9]0|1[0-4]0)\b(?=\s|$|,)/i, spec: /flex/i }, { label: "Last width", find: /\b(?:9\d|10\d)(?:\.\d)?\s?mm\b/i, spec: /last|width/i }, { label: "Season", find: YEAR, spec: /year|season/i }], note: "Ski boots use Mondo sizes, which are your foot's length in centimetres." },
  { ids: ["sg-4-4-3-5"], depts: ["powersports"], words: /\b(sur ?ron|talaria|electric dirt bike|e ?bike battery|light bee)\b/, rules: [
    { label: "Fits", find: /\b(?:fits?|for|compatible with)\s+[A-Z][\w\s/&,-]{3,50}/, spec: /fitment|compatib/i, why: "Match the bike's exact model and year." }, { label: "Year", find: YEAR, spec: /year/i }, { label: "Voltage", find: VOLTS, spec: /volt/i, why: "The battery, controller and motor all have to match." },
    { label: "Battery", find: /\b\d{1,3}(?:\.\d+)?\s?ah\b|\b\d{3,5}\s?wh\b/i, spec: /battery|capacity/i }, { label: "Motor", find: /\b\d{3,5}\s?w(?:atts?)?\b|\b\d{1,2}(?:\.\d)?\s?kw\b/i, spec: /motor|power/i }],
    note: "We can't confirm that a part fits. Check your bike's model, year, voltage and connector with the store before you order. Off-road machines may not be legal on roads." },
  { ids: ["vp"], depts: ["auto"], rules: [{ label: "Fits", find: /\b(?:fits?|for)\s+(?:(?:19|20)\d{2}[-–\s\d]*)?[A-Z][\w\s/&,-]{3,50}/, spec: /fitment|compatib|vehicle/i, why: "Match your car's make, model, year and trim." }, { label: "Years", find: YEAR, spec: /year/i }, { label: "Part or tire size", find: /\b\d{3}\/\d{2}\s?z?r\s?\d{2}\b|\b\d{2}x\d{1,2}(?:\.\d)?\b|\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,}-[A-Z0-9-]{2,}\b/, spec: /part number|size/i }], note: "We can't confirm that a part fits. Check it against your car's year, make, model and trim with the store." },
  { ids: ["hg-11-7", "hg-9"], depts: [], words: /\b(refrigerator|fridge|freezer|dishwasher|washing machine|dryer)\b/, rules: [dims, { label: "Capacity", find: /\b\d+(?:\.\d+)?\s?(?:cu\.?\s?-?ft\.?|cubic f(?:ee|oo)t|litres?|liters?|l\b|qt\b|quarts?|cups?|oz)/i, spec: /capacity/i }, { label: "Power", find: /\b\d{3,4}\s?w(?:atts?)?\b|\b(?:110|115|120|208|220|230|240)\s?v\b/i, spec: /watt|power|volt/i }, { label: "Energy rating", find: /\benergy star\b|\bkwh\b/i, spec: /energy/i }] },
  { ids: ["fr"], depts: ["home"], rules: [dims, material, { label: "Assembly", find: /\b(?:assembly required|no assembly|fully assembled|easy assembly|ready to assemble)\b/i, spec: /assembly/i }], note: "Large items often cost extra to deliver. Check the store's delivery price and its return rules before you pay." },
  { ids: ["ha-15", "ha-14"], depts: ["tools"], words: /\b(milwaukee|dewalt|makita|m18|m12|20v max)\b/, rules: [{ label: "Voltage", find: VOLTS, spec: /volt/i }, { label: "What's included", find: /\b(?:tool only|bare tool|tool-only|kit|combo|with (?:battery|batteries|charger)|\d-(?:tool|piece|pc))\b/i, spec: /includ/i, why: "\u201cTool only\u201d means no battery and no charger." }, { label: "Model number", find: /\b(?:\d{4}-\d{2}[A-Z]*|DC[A-Z]{1,2}\d{3}\w*|X[A-Z]{2}\d{2}\w*)\b/, spec: /model|sku|part/i }] },
  { ids: ["fb"], depts: ["grocery", "pets"], rules: [{ label: "Package size", find: /\b(?:\d+\s?[x×]\s?)?\d+(?:\.\d+)?\s?(?:kg|g|ml|l|lbs?|oz|fl\.? oz)\b|\b\d+\s?(?:-?\s?pack|count|ct|pcs?|pods|bags|rolls)\b/i, spec: /weight|volume|size/i, why: "Compare the price per 100 g or 100 ml, not the price on the box." }], note: "These are online prices for delivery, and may differ from a store near you." },
  { ids: ["hb-3-2-8"], words: /\b(eau de (parfum|toilette)|edp|edt|cologne)\b/, rules: [{ label: "Amount", find: /\b\d+(?:\.\d+)?\s?(?:ml|g|fl\.?\s?oz|oz)\b/i, spec: /size|volume|weight/i, why: "Testers, minis and refills look the same in a photo." }, { label: "Type", find: /\b(?:eau de parfum|eau de toilette|edp|edt|extrait|parfum|cologne|tester|refill|travel size|mini)\b/i, spec: /type|concentration/i, said: /\beau de (?:parfum|toilette)\b/i }] },
  { ids: ["hb"], depts: ["beauty"], rules: [{ label: "Amount", find: /\b\d+(?:\.\d+)?\s?(?:ml|g|fl\.?\s?oz|oz)\b/i, spec: /size|volume|weight/i, why: "Minis and refills look the same in a photo." }] },
  { ids: ["ae-2-2-3"], words: /\b(booster|tcg|trading card|hobby box)\b/, rules: [{ label: "Language", find: /\b(?:english|japanese|korean|chinese|french|german)\b/i, spec: /language/i, why: "Japanese boxes hold fewer cards and cost less." }, { label: "Sealed", find: /\b(?:factory )?sealed\b/i, spec: /sealed/i }, { label: "Pack count", find: /\b\d{1,3}\s?(?:packs?|boosters)\b/i, spec: /packs/i }, { label: "Grade", find: /\b(?:psa|bgs|cgc|sgc)\s?\d{1,2}(?:\.5)?\b/i, spec: /grade/i }], note: "These are asking prices. We don't have completed-sale prices, so look up recent sales before you pay a collector's price." },
  { depts: ["collectibles"], rules: [{ label: "Scale", find: /\b1[:/]\d{1,3}\b/, spec: /scale/i }, { label: "Edition", find: /\b(?:limited edition|exclusive|numbered|chase|first edition|signed)\b/i, spec: /edition/i }, { label: "Condition", find: /\b(?:mint|sealed|new in box|nib|open box|used)\b/i, spec: /condition/i }], note: "These are asking prices. We don't have completed-sale prices, so look up recent sales before you pay a collector's price." },
  { ids: ["aa-1"], depts: ["fashion"], rules: [size, colour, material, { label: "Fit", find: /\b(?:slim|regular|relaxed|oversized|loose|athletic|tapered|straight)(?:[\s-]fit)?\b/i, spec: /fit/i }] },
  { ids: ["lb"], depts: ["travel"], rules: [dims, { label: "Capacity", find: /\b\d{1,3}(?:\.\d)?\s?l(?:itres?|iters?)?\b/i, spec: /capacity|volume/i }, { label: "Weight", find: /\b\d+(?:\.\d+)?\s?(?:kg|lbs?)\b/i, spec: /weight/i }], note: "Cabin limits differ by airline, so check yours against the measurements." },
  { ids: ["fr-1-6", "bt-6"], words: /\b(car seat|stroller|crib)\b/, rules: [{ label: "Weight or age limit", find: /\b\d+(?:\.\d+)?\s?(?:-|to|–)?\s?\d*\s?(?:lbs?|kg|months?|years?)\b/i, spec: /weight|age/i }, dims], note: "In Canada, a child car seat must carry the National Safety Mark. A seat bought abroad may not be legal to use here." },
];

export type Fact = { label: string; value: string | null; from: "option" | "details" | "title" | "description" | null; why?: string };
export type Facts = { list: Fact[]; note?: string };
type Thing = { title: string; category: string | null; categoryId: string | null; description?: string | null; specs?: { name: string; value: string }[]; options?: { name: string; label: string }[] };

export function guideFor(p: Pick<Thing, "title" | "category" | "categoryId">): Guide | undefined {
  const f = fold(p.title);
  const id = p.categoryId && GUIDES.filter((g) => g.ids?.some((x) => within(p.categoryId!, x))).sort((a, b) => len(b, p.categoryId!) - len(a, p.categoryId!))[0];
  return id || GUIDES.find((g) => g.words?.test(f)) || GUIDES.find((g) => g.depts?.includes(p.category ?? ""));
}
const len = (g: Guide, id: string) => Math.max(...g.ids!.filter((x) => within(id, x)).map((x) => x.length));
const tidy = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 60 ? `${t.slice(0, 58)}\u2026` : t; };

export function factsFor(p: Thing): Facts | null {
  const g = guideFor(p);
  if (!g) return null;
  const list = g.rules.map((r): Fact => {
    const opt = r.spec && p.options?.find((o) => r.spec!.test(o.name.trim())), spec = r.spec && p.specs?.find((s) => r.spec!.test(s.name.trim()));
    if (opt) return { label: r.label, value: tidy(opt.label), from: "option" };
    if (spec) return { label: r.label, value: tidy(spec.value), from: "details", why: r.why };
    const label = p.options?.map((o) => o.label).join(" ").match(r.find), title = p.title.match(r.find), said = p.description?.match(r.said ?? r.find);
    const m = label ?? title ?? said;
    return { label: r.label, value: m ? tidy(m[1] ?? m[0]) : null, from: label ? "option" : title ? "title" : said ? "description" : null, why: r.why };
  });
  return { list, note: g.note };
}

/** Which departments sell things by weight, volume or count. */
const BY_AMOUNT = new Set(["grocery", "beauty", "pets"]);
/**
 * Price for a comparable amount, read only from a size the store states. Returns null if there's none, or if the words could
 * be read two ways.
 */
export function unitPrice(p: { title: string; variantLabel?: string; category: string | null; categoryId?: string | null }, price: number): { price: number; per: "100 g" | "100 ml" | "each" } | null {
  if (!BY_AMOUNT.has(p.category ?? "") && !within(p.categoryId ?? "", "fb") && !within(p.categoryId ?? "", "hg-10")) return null;
  for (const text of [p.variantLabel ?? "", p.title]) {
    const amounts = [...text.matchAll(/(?:(\d{1,3})\s?[x×]\s?)?(\d+(?:[.,]\d+)?)\s?(kg|g|grams?|ml|l|litres?|liters?|lbs?|fl\.? ?oz|oz)\b/gi)].map((m) => ({ n: Number(m[1] ?? 1), size: Number(m[2].replace(",", ".")), unit: m[3].toLowerCase().replace(/[.\s]/g, "") }));
    const packs = text.match(/\b(\d{1,3})\s?-?\s?(?:pack|count|ct|pk)\b|\bpack of (\d{1,3})\b/i), pack = packs ? Number(packs[1] ?? packs[2]) : 1;
    const base = amounts.map((a) => {
      const g = { kg: 1000, g: 1, gram: 1, grams: 1, lb: 453.592, lbs: 453.592 }[a.unit], ml = { ml: 1, l: 1000, litre: 1000, litres: 1000, liter: 1000, liters: 1000, floz: 29.5735 }[a.unit];
      // An ounce is weight in food and volume in a bottle. Guessing which would give a wrong number.
      return g ? { v: a.n * a.size * g, k: "g" as const } : ml ? { v: a.n * a.size * ml, k: "ml" as const } : a.unit === "oz" && p.category === "grocery" ? { v: a.n * a.size * 28.3495, k: "g" as const } : null;
    }).filter((x): x is { v: number; k: "g" | "ml" } => !!x && x.v > 0);
    // "340 g (12 oz)" says one thing twice, which is fine. "250 g / 1 kg" is a choice, and we don't know which.
    const first = base[0];
    if (first && base.every((b) => b.k === first.k && Math.abs(b.v - first.v) / first.v < 0.06)) {
      const total = first.v * (amounts.some((a) => a.n > 1) ? 1 : pack);
      if (total >= 1) return { price: Math.round((price / total) * 100), per: first.k === "g" ? "100 g" : "100 ml" };
    }
    if (!base.length && pack > 1) return { price: Math.round(price / pack), per: "each" };
    if (base.length) return null;
  }
  return null;
}

/* ───────────── Filters for one kind of product ───────────── */
/** Labels with their own filter, or with a different value for every product. */
const NO_FILTER = new Set(["Size", "Colour", "Fits", "Measurements", "Reference", "Model number", "Part or tire size", "Year", "Years", "Length", "Waist width", "Weight", "Weight or age limit", "Amount", "Package size", "Pack count", "What's included", "Edition", "Condition"]);
type FacetCard = { title: string; category: string | null; categoryId: string | null; variantLabel: string; specs: { name: string; value: string }[] };
const same = (v: string) => v.toLowerCase().replace(/[\s"”-]|inch(es)?|\bin\b/g, "").replace(/^intel/, "");
function statedBy(c: FacetCard) {
  return (factsFor({ ...c, options: [{ name: "Version", label: c.variantLabel }] })?.list ?? []).filter((f) => f.value && f.value.length <= 32 && !NO_FILTER.has(f.label));
}
/** Specs these products state, as filters: a list of laptops can be narrowed by graphics card, monitors by refresh rate. */
export function specFacets(cards: FacetCard[]): { name: string; values: [string, number][] }[] {
  const all = new Map<string, Map<string, { text: string; n: number }>>();
  for (const c of cards) for (const f of statedBy(c)) {
    const m = all.get(f.label) ?? new Map<string, { text: string; n: number }>(), k = same(f.value!), v = m.get(k) ?? { text: f.value!, n: 0 };
    v.n++; m.set(k, v); all.set(f.label, m);
  }
  return [...all].map(([name, m]) => ({ name, values: [...m.values()].sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, "en", { numeric: true })).slice(0, 10).map((v): [string, number] => [v.text, v.n]) }))
    .filter((f) => f.values.length >= 2 && f.values.reduce((n, v) => n + v[1], 0) >= 3);
}
/** Keeps products that state one of the chosen values for each chosen spec. One that doesn't say is left out. */
export function matchSpecs<T extends FacetCard>(cards: T[], chosen: string[]): T[] {
  const want = Map.groupBy(chosen.map((s) => s.split(":")).filter((x) => x.length === 2), (x) => x[0]);
  if (!want.size) return cards;
  return cards.filter((c) => { const got = statedBy(c); return [...want].every(([name, vs]) => got.some((f) => f.label === name && vs.some((v) => same(v[1]) === same(f.value!)))); });
}

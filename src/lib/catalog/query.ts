import { fold } from "./match";

export type ParsedQuery = {
  raw: string;
  /** What we send to a catalogue: the request minus budget and filler. */
  terms: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: "new" | "used" | "refurbished";
  sort?: SortKey;
  category?: string;
  brand?: string;
};
export const SORTS = ["relevant", "total", "rated", "value", "discount"] as const;
export type SortKey = (typeof SORTS)[number];

export const CATEGORIES = [
  { slug: "headphones", label: "Headphones", query: "wireless noise cancelling headphones", popular: ["Sony WH-1000XM6", "JBL Tune 770NC"] as string[], match: /headphone|earbud|earphone|airpods|headset/ },
  { slug: "laptops", label: "Laptops", query: "laptop computer", popular: [] as string[], match: /laptop|macbook|notebook computer|chromebook/ },
  { slug: "phones", label: "Phones", query: "unlocked smartphone", popular: [] as string[], match: /\bphone|iphone|smartphone|galaxy s\d|pixel \d/ },
  { slug: "tvs", label: "TVs", query: "4k smart tv", popular: ["Samsung S95H 65 OLED TV", "Samsung QN65S90HAEXZC"] as string[], match: /\btv\b|television|\boled\b/ },
  { slug: "monitors", label: "Monitors", query: "computer monitor", popular: ["Dell S2725 monitor"] as string[], match: /monitor/ },
  { slug: "gaming", label: "Gaming", query: "gaming console accessories", popular: ["Xbox wireless controller", "Nintendo Switch 2"] as string[], match: /gaming|console|playstation|xbox|nintendo|\bps5\b/ },
  { slug: "storage", label: "Storage", query: "external ssd", popular: ["Samsung 990 Pro 2TB", "Crucial X9 1TB"] as string[], match: /\bssd\b|hard drive|memory card|\bnas\b/ },
  { slug: "shoes", label: "Shoes", query: "running shoes", popular: ["On Cloud 6", "Hoka Clifton 10"] as string[], match: /shoe|sneaker|boot|air force|jordan/ },
  { slug: "outdoors", label: "Outdoors", query: "camping backpack", popular: ["Garmin inReach Mini 2", "Osprey Atmos AG 65"] as string[], match: /tent|backpack|camping|hiking|jacket/ },
  { slug: "kitchen", label: "Kitchen", query: "espresso machine", popular: ["Breville Barista Express", "Ninja Creami"] as string[], match: /espresso|coffee|blender|air fryer|kitchen|cookware/ },
  { slug: "home", label: "Home", query: "robot vacuum", popular: [] as string[], match: /vacuum|lamp|chair|desk|mattress|purifier/ },
  { slug: "toys", label: "Toys", query: "building blocks set", popular: ["LEGO 10316", "Catan board game"] as string[], match: /lego|toy|puzzle|board game|building (set|block)/ },
] as const;
/**
 * What the deals pages check. Deals need several stores selling the same thing, so products we found
 * widely sold in Canada (December 2026) go first. Nothing about their price is assumed.
 */
export const dealQueries = (cats: readonly { query: string; popular: string[] }[]) =>
  cats.length === 1 ? [...cats[0].popular, cats[0].query] : [...new Set([...cats.map((c) => c.popular[0] ?? c.query), ...cats.slice(0, 2).map((c) => c.query)])];
export type CategorySlug = (typeof CATEGORIES)[number]["slug"];
export const categoryOf = (text: string) => CATEGORIES.find((c) => c.match.test(fold(text)))?.slug;

const BRANDS = ["apple", "samsung", "sony", "bose", "lg", "dell", "hp", "lenovo", "asus", "acer", "msi", "nike", "adidas", "new balance", "dyson", "ninja", "breville", "logitech", "razer", "sandisk", "crucial", "western digital", "google", "nintendo", "microsoft", "lego", "jbl", "sennheiser", "anker", "garmin", "canon", "nikon", "gopro", "hisense", "tcl", "arc'teryx", "north face", "patagonia", "lululemon", "roomba", "kitchenaid", "philips"];

const NUM = String.raw`\$?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?\s*(?:dollars|bucks|cad|usd|\$)?`;
const UNIT_AFTER = /^\s*(?:gb|tb|hz|inch|inches|in\b|"|mm|cm|mah|w\b|lbs?|kg|oz|ml|people|person|years?|days?|hours?|km|m\b)/i;

/** Deterministic, so a search works identically with or without an AI key. */
export function parseQuery(input: string): ParsedQuery {
  const raw = input.replace(/\s+/g, " ").trim().slice(0, 200);
  let s = ` ${raw} `;
  const out: ParsedQuery = { raw, terms: raw };
  const amount = (d: string, k?: string) => Math.round(Number(d.replace(/,/g, "")) * (k ? 1000 : 1) * 100);
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (!m || UNIT_AFTER.test(s.slice(m.index! + m[0].length)) || UNIT_AFTER.test(s.slice(m.index! + m[0].trimEnd().length))) return;
    fn(m);
    s = s.slice(0, m.index!) + " " + s.slice(m.index! + m[0].length);
  };
  take(new RegExp(String.raw`\b(?:between|from)\s+${NUM}\s*(?:and|to|-)\s*${NUM}`, "i"), (m) => { out.minPrice = amount(m[1], m[2]); out.maxPrice = amount(m[3], m[4]); });
  take(new RegExp(String.raw`\$(\d[\d,]*)\s*(?:-|to)\s*\$?(\d[\d,]*)`, "i"), (m) => { out.minPrice = amount(m[1]); out.maxPrice = amount(m[2]); });
  take(new RegExp(String.raw`\b(?:under|below|less than|up to|max(?:imum)?|no more than|cheaper than|within|budget(?: of)?)\s+${NUM}`, "i"), (m) => { out.maxPrice = amount(m[1], m[2]); });
  take(new RegExp(String.raw`(?:^|\s)<\s*${NUM}`, "i"), (m) => { out.maxPrice = amount(m[1], m[2]); });
  take(new RegExp(String.raw`\b(?:over|above|more than|at least|min(?:imum)?)\s+${NUM}`, "i"), (m) => { out.minPrice = amount(m[1], m[2]); });
  if (out.minPrice != null && out.maxPrice != null && out.minPrice > out.maxPrice) [out.minPrice, out.maxPrice] = [out.maxPrice, out.minPrice];

  if (/\b(refurbished|renewed|refurb)\b/i.test(s)) out.condition = "refurbished";
  else if (/\b(used|second ?hand|pre-?owned)\b/i.test(s)) out.condition = "used";
  else if (/\bbrand new\b/i.test(s)) out.condition = "new";
  if (/\b(cheapest|lowest price|cheap)\b/i.test(s)) out.sort = "total";
  else if (/\b(best value|value for money|bang for)\b/i.test(s)) out.sort = "value";
  else if (/\b(best|top rated|highest rated)\b/i.test(s)) out.sort = "rated";

  s = s.replace(/\b(find me|show me|i want|i need|looking for|search for|can you find|please|the best value|best value|the cheapest|cheapest|the best|best|top rated|highest rated|lowest price|cheap|brand new|refurbished|renewed|refurb|used|second ?hand|pre-?owned|deals? on|a good|good)\b/gi, " ")
    .replace(/\s+(for|under|with|on|a|an|the)\s*$/i, " ").replace(/^\s*(a|an|the|for|some)\s+/i, " ").replace(/\s+/g, " ").trim();
  out.terms = s || raw;
  const f = ` ${fold(out.terms)} `;
  out.brand = BRANDS.find((b) => f.includes(` ${fold(b)} `)) ?? (/\biphone|ipad|macbook|airpods\b/.test(f) ? "apple" : undefined);
  out.category = categoryOf(out.terms);
  return out;
}

export type PastedUrl = { kind: "product"; url: string; host: string; hint: string; gtin?: string };

/**
 * Reads a product URL without fetching it. We only use what the link itself says
 * (its slug and ids), so there is no scraping and no server-side request forgery.
 */
export function parsePastedUrl(input: string): PastedUrl | null {
  const t = input.trim();
  if (!/^(https?:\/\/|www\.)\S+$/i.test(t) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S+$/i.test(t)) return null;
  let u: URL;
  try { u = new URL(/^https?:/i.test(t) ? t : `https://${t}`); } catch { return null; }
  if (!u.hostname.includes(".")) return null;
  const segs = u.pathname.split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const wordy = segs
    .filter((s) => !/^(dp|gp|product|products|p|ip|en-ca|en|ca|collections|shop|item|itm|pdp|site|store|c)$/i.test(s))
    .map((s) => s.replace(/\.(html?|aspx|php)$/i, "").replace(/[-_+]+/g, " ").replace(/\b(sku|pid|prod)\b/gi, " ").trim())
    .filter((s) => (s.match(/[a-z]{2,}/gi) ?? []).length >= 2 || /[a-z]+\s*\d/i.test(s))
    .sort((a, b) => b.split(" ").length - a.split(" ").length);
  const hint = (wordy[0] ?? u.searchParams.get("title") ?? "").replace(/\b\d{6,}\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return { kind: "product", url: u.toString(), host: u.hostname.replace(/^www\./, ""), hint };
}

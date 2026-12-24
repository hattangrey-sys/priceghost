import { departmentOf } from "./departments";
import { fold, namedBrand } from "./match";

export type ParsedQuery = {
  raw: string;
  /** What we send to a catalogue: the request minus budget and filler. */
  terms: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: "new" | "used" | "refurbished";
  sort?: SortKey;
  /** Department, from the words alone. */
  category?: string;
  brand?: string;
  /** Details a store lists as options. Only ones people state plainly: "white", "size 12", "women's". */
  attributes?: { name: "Color" | "Size" | "Target gender"; values: string[] }[];
  /** The words that name the product, before any "for", "with" or measurements. */
  head?: string;
  /** They mean one particular product but haven't said which, as in "this exact perfume". */
  unnamed?: boolean;
  /** The price someone was quoted, in cents: "is this at $299 a good price?" */
  asking?: number;
  /** What it has to work with. We can't confirm that, so the page has to say so. */
  fits?: string;
};
export const SORTS = ["relevant", "total", "rated", "value", "discount", "stores"] as const;
export type SortKey = (typeof SORTS)[number];


const NUM = String.raw`\$?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?\s*(?:dollars|bucks|cad|usd|\$)?`;
const UNIT_AFTER = /^\s*(?:gb|tb|hz|inch|inches|in\b|"|mm|cm|mah|w\b|lbs?|kg|oz|ml|people|person|years?|days?|hours?|km|m\b)/i;

/** Deterministic, so a search works identically with or without an AI key. */
export function parseQuery(input: string): ParsedQuery {
  const raw = input.replace(/\s+/g, " ").trim().slice(0, 200);
  let s = ` ${raw.replace(/[.?!,;:]+(?=\s|$)/g, "")} `;
  const out: ParsedQuery = { raw, terms: raw };
  const amount = (d: string, k?: string) => Math.round(Number(d.replace(/,/g, "")) * (k ? 1000 : 1) * 100);
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (!m || UNIT_AFTER.test(s.slice(m.index! + m[0].length)) || UNIT_AFTER.test(s.slice(m.index! + m[0].trimEnd().length))) return;
    fn(m);
    s = s.slice(0, m.index!) + " " + s.slice(m.index! + m[0].length);
  };
  // "Is the Sony WH-1000XM5 at $299 a good price?" is about one product and one price.
  if (/^\s*(?:is|are|should i|would you|do you think|how good is)\b|\b(?:good|fair|decent|great|reasonable) (?:price|deal|buy)\b|\bworth (?:it|buying|\$)/i.test(s)) {
    take(new RegExp(String.raw`\b(?:at|for|selling for|priced at|worth|costs?)\s+(?=\$)${NUM}`, "i"), (m) => { out.asking = amount(m[1], m[2]); });
    s = s.replace(/^\s*(?:is|are|should i (?:buy|get)|would you (?:buy|get)|do you think|how good is)\s+(?:it worth (?:buying|getting)\s+)?(?:(?:the|a|an|this|that|these)\s+)?/i, " ")
      .replace(/\b(?:an?\s+)?(?:good|fair|decent|great|reasonable) (?:price|deal|buy)\b|\bworth (?:it|buying|getting)\b|\b(?:right now|now or wait|or (?:should i )?wait|today)\b/gi, " ");
  }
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

  // "White sneakers in size 12" is one product with two options, which catalogues can filter by.
  const attributes: NonNullable<ParsedQuery["attributes"]> = [];
  const size = s.match(/\b(?:in\s+)?(?:a\s+)?(?:us\s+)?size\s+(\d{1,2}(?:\.5)?|x{0,3}[sl]|m|small|medium|large|[2-5]xl)\b/i);
  if (size) { attributes.push({ name: "Size", values: [size[1].toUpperCase()] }); s = s.replace(size[0], " "); }
  const who = s.match(/\b(?:for\s+)?(women'?s?|men'?s?|ladies'?)\b/i);
  if (who) attributes.push({ name: "Target gender", values: [/^(w|l)/i.test(who[1]) ? "Female" : "Male"] });
  const works = s.match(/\b(?:compatible with|that fits?|fits?|to fit|works? with)\s+(?:my\s+|an?\s+|the\s+)?(.{3,80})$/i);
  if (works) { out.fits = works[1].trim(); s = s.replace(works[0], ` for ${works[1]}`); }

  s = s.replace(/\b(find me|show me|i want|i need|looking for|search for|can you find|please|the best value|best value|the cheapest|cheapest|the best|best|top rated|highest rated|lowest price|cheap|brand new|refurbished|renewed|refurb|used|second ?hand|pre-?owned|deals? on|a good|good|find|get me|buy|price (?:for|of|on)|prices?|canadian|canada|in cad|cad|right now|today|this exact|exact|my)\b/gi, " ")
    .replace(/^\s*(?:(?:for|on|the|of|in)\s+)+/i, " ").replace(/\s+(for|under|with|on|in|a|an|the)\s*$/i, " ").replace(/^\s*(a|an|the|for|some)\s+/i, " ").replace(/\s+/g, " ").trim();
  out.terms = s || raw;
  const f = ` ${fold(out.terms)} `;
  out.brand = namedBrand(out.terms)?.toLowerCase() ?? (/\biphone|ipad|macbook|airpods\b/.test(f) ? "apple" : undefined);
  out.category = departmentOf(out.terms);
  const colour = f.match(/ (black|white|red|blue|navy|green|grey|gray|pink|purple|brown|beige|yellow|orange|silver|gold) /);
  if (colour) attributes.push({ name: "Color", values: [colour[1][0].toUpperCase() + colour[1].slice(1)] });
  if (attributes.length) out.attributes = attributes;
  out.head = headOf(out.terms);
  out.unnamed = /\b(?:this|that) (?:exact|same|specific|particular)\b/i.test(raw) && !out.brand && !/\d/.test(out.terms) && out.terms.split(" ").length <= 2 || undefined;
  return out;
}

/** "gaming laptop with 32GB RAM for school" is about a gaming laptop. "Laptop for gaming" is too, so the use moves to the front. */
export function headOf(terms: string): string {
  const use = terms.match(/^(.+?)\s+for\s+(gaming|school|work|travel|running|hiking|camping|skiing|kids|video editing)\b/i);
  const t = use ? `${use[2]} ${use[1]}` : terms;
  return t.split(/\s+(?:for|with|that|which|in|and|or|under|without)\s+|,/i)[0].split(" ").filter((w, i, l) => !(i > 0 && /^\d/.test(w)) && !(/^(inch|in|cm|mm|litre|liter|l|ml|gb|tb|hz|v|volt)$/i.test(w) && /^\d/.test(l[i - 1] ?? ""))).join(" ").trim();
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

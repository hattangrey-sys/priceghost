/**
 * Product matching. The rule is to refuse a match rather than guess: a wrong
 * "exact match" makes someone buy the wrong thing, a missed one only hides an offer.
 */
const TIER_WORDS = ["pro", "max", "plus", "mini", "ultra", "air", "lite", "se", "fe", "slim", "elite", "oled", "digital", "kids", "junior", "women", "men"];
const ACCESSORY = /\b(case|cases|cover|covers|skin|skins|screen protector|protector|tempered glass|replacement|spare|charger for|cable for|strap|band for|ear ?pads?|ear ?cushions?|holder|mount for|stand for|sticker|decal|sleeve|pouch|compatible with|adapter for|parts?|battery for|remote for|filter for|carrying)\b/i;
const FOR_DEVICE = /\bfor\s+(the\s+)?(apple|iphone|ipad|samsung|galaxy|sony|nintendo|playstation|xbox|macbook|airpods|bose|google|pixel|dyson|lego)\b/i;
const UNIT = /^\d+(\.\d+)?(gb|tb|mb|in|inch|cm|mm|ml|l|oz|w|hz|k|g|kg|lb|lbs|mah|pack|pc|pcs|mp|fps|v|ft|m)$/;
const STOP = new Set(["the", "a", "an", "and", "or", "with", "for", "of", "in", "on", "to", "new", "by", "best", "cheap", "cheapest", "buy", "from"]);

export function fold(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/(\d)\s*(?:"|”|-?\s?inch(?:es)?\b|-in\b)/g, "$1inch ")
    .replace(/(\d)\s+(gb|tb|hz|ml|oz|mm|cm|kg|lb|mah|pack)\b/g, "$1$2")
    .replace(/([a-z0-9])[-_/]([a-z0-9])/g, "$1$2")
    .replace(/[^a-z0-9.+ ]+/g, " ").replace(/\s+/g, " ").trim();
}
export const tokens = (s: string) => fold(s).split(" ").map((t) => t.replace(/^[.+]+|[.]+$/g, "")).filter((t) => t && !STOP.has(t));

/** "WH-1000XM6" → "wh1000xm6". Sizes and capacities are not model numbers. */
export function modelTokens(s: string): string[] {
  return tokens(s).filter((t) => /[a-z]/.test(t) && /\d/.test(t) && !UNIT.test(t) && t.length >= 2);
}
const unitTokens = (s: string) => tokens(s).filter((t) => UNIT.test(t));
const tierWords = (s: string) => new Set(tokens(s).filter((t) => TIER_WORDS.includes(t)));
const bareNumbers = (s: string) => tokens(s).filter((t) => /^\d{1,4}$/.test(t));

export function isAccessory(title: string, query = ""): boolean {
  if (ACCESSORY.test(query)) return false;
  return ACCESSORY.test(title) || FOR_DEVICE.test(title);
}

export type Relation = "exact" | "similar" | "accessory";

/** How a catalogue title relates to what someone typed. */
export function relateToQuery(query: string, title: string): { relation: Relation; coverage: number } {
  const q = tokens(query);
  const tset = new Set(tokens(title));
  const joined = fold(title).replace(/ /g, "");
  const has = (t: string) => tset.has(t) || (t.length >= 4 && /\d/.test(t) && joined.includes(t));
  const hit = q.filter(has).length;
  const coverage = q.length ? hit / q.length : 0;
  if (isAccessory(title, query)) return { relation: "accessory", coverage };
  const missing = q.filter((t) => !has(t));
  const hardMiss = missing.some((t) => /\d/.test(t) || TIER_WORDS.includes(t));
  // Only police extra tier words when the person named a specific model.
  const specific = modelTokens(query).length > 0 || bareNumbers(query).length > 0;
  const extraTier = specific && [...tierWords(title)].some((t) => !q.includes(t) && !["men", "women", "digital", "oled"].includes(t));
  return { relation: coverage >= 0.99 && !hardMiss && !extraTier ? "exact" : "similar", coverage };
}

/** Do two titles describe products that must not be merged? Returns the reason, or null. */
export function conflict(a: string, b: string): string | null {
  const ma = modelTokens(a), mb = modelTokens(b);
  if (ma.length && mb.length && !ma.some((x) => mb.some((y) => x === y || x.startsWith(y) || y.startsWith(x)))) return "different model number";
  const kinds = (l: string[]) => new Map(l.map((u) => [u.replace(/[\d.]/g, ""), u]));
  const ua = kinds(unitTokens(a)), ub = kinds(unitTokens(b));
  for (const [k, v] of ua) if (["gb", "tb", "inch", "pack", "ml", "oz"].includes(k) && ub.has(k) && ub.get(k) !== v) return "different size or capacity";
  const ta = tierWords(a), tb = tierWords(b);
  for (const t of ["pro", "max", "mini", "ultra", "plus", "lite", "se", "fe"]) if (ta.has(t) !== tb.has(t)) return "different version";
  if (isAccessory(a) !== isAccessory(b)) return "accessory";
  return null;
}

/* ── Variants ── */
const OPTION_ALIAS: Record<string, string> = {
  colour: "color", colors: "color", colours: "color", finish: "color", "color name": "color",
  capacity: "storage", "storage capacity": "storage", "storage size": "storage", "shoe size": "size", "size name": "size", sizes: "size", "style name": "style",
};
export function variantKey(options: { name: string; label: string }[]): string {
  const parts = options
    .map((o) => {
      const n = fold(o.name);
      return [OPTION_ALIAS[n] ?? n, fold(o.label)] as const;
    })
    .filter(([n, v]) => n && v && v !== "default title" && v !== "default" && n !== "condition")
    .sort((x, y) => (x[0] < y[0] ? -1 : 1));
  return parts.length ? parts.map(([n, v]) => `${n}=${v}`).join("|") : "default";
}
export function variantLabel(options: { name: string; label: string }[]): string {
  const l = options.filter((o) => o.label.toLowerCase() !== "default title").map((o) => o.label.trim());
  return l.length ? l.join(" / ") : "Standard";
}

/* ── Barcodes ── */
export function normalizeGtin(raw: string): string | null {
  const d = raw.replace(/[\s-]/g, "");
  if (!/^\d{8}$|^\d{12,14}$/.test(d)) return null;
  const digits = [...d].map(Number);
  const checkDigit = digits.pop()!;
  const sum = digits.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === checkDigit && !/^0+$/.test(d) ? d.padStart(14, "0") : null;
}

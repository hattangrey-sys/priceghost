/**
 * Product matching. The rule is to refuse a match rather than guess: a wrong
 * "exact match" makes someone buy the wrong thing, a missed one only hides an offer.
 */
const TIER_WORDS = ["pro", "max", "plus", "mini", "ultra", "air", "lite", "se", "fe", "slim", "elite", "oled", "digital", "kids", "junior", "women", "men"];
const ACCESSORY = /\b(case|cases|cover|covers|skin|skins|screen protector|protector|tempered glass|replacement|spare|charger for|cable for|strap|band for|ear ?pads?|ear ?cushions?|holder|mount for|stand for|sticker|decal|sleeve|pouch|compatible with|adapter for|parts?|battery for|remote for|filter for|carrying|wall mount|display case|(?<!with |with a |and |includes |\+ )display stand|support mural|support pour|étui|etui|housse|coque|vitrine|présentoir|protecteur|pièce de rechange)(?![\p{L}])/iu;
const FOR_DEVICE = /\b(?:for|pour)\s+(the\s+)?(apple|iphone|ipad|samsung|galaxy|sony|nintendo|playstation|xbox|macbook|airpods|bose|google|pixel|dyson|lego)\b/i;
const UNIT = /^\d+(\.\d+)?(gb|tb|mb|in|inch|cm|mm|ml|l|oz|w|wh|kw|hz|k|g|kg|lb|lbs|mah|ah|pack|pc|pcs|mp|fps|v|ft|m)$/;
const STOP = new Set(["the", "a", "an", "and", "or", "with", "for", "of", "in", "on", "to", "new", "by", "best", "cheap", "cheapest", "buy", "from"]);

export function fold(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/(\d)\s*(?:"|”|-?\s?inch(?:es)?\b|-in\b)/g, "$1inch ")
    .replace(/(\d)\s+(gb|tb|hz|ml|oz|mm|cm|kg|lb|mah|ah|pack|v)\b/g, "$1$2")
    .replace(/([a-z0-9])[-_/]([a-z0-9])/g, "$1$2")
    .replace(/[^a-z0-9.+ ]+/g, " ").replace(/\s+/g, " ").trim();
}
export const tokens = (s: string) => fold(s).split(" ").map((t) => t.replace(/^[.+]+|[.]+$/g, "")).filter((t) => t && !STOP.has(t));

/** "WH-1000XM6" → "wh1000xm6". Sizes and capacities are not model numbers. */
export function modelTokens(s: string): string[] {
  return tokens(s).filter((t) => /[a-z]/.test(t) && /\d/.test(t) && !UNIT.test(t) && t.length >= 2);
}
const unitTokens = (s: string) => tokens(s).filter((t) => UNIT.test(t));
/**
 * Whether a product states the measurement someone asked for. A 29.4V pack is no answer to "72V battery" and a 43 inch TV
 * none to "55 inch". Only measurements where more isn't better: a 32GB laptop does answer "16GB".
 */
export function measured(query: string, text: string): "match" | "clash" | "unstated" {
  const read = (s: string) => [...fold(s.replace(/[/|,]/g, " ")).matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(v|inch|ml)\b/g)].map((m) => ({ n: Number(m[1]), unit: m[2] }));
  const want = read(query), got = read(text);
  let state: "match" | "unstated" = "unstated";
  for (const w of want) {
    const same = got.filter((g) => g.unit === w.unit);
    if (!same.length) continue;
    if (!same.some((g) => Math.abs(g.n - w.n) <= (w.unit === "inch" ? (w.n < 20 ? 0.7 : 1) : w.unit === "ml" ? 1 : 0))) return "clash";
    state = "match";
  }
  return state;
}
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

const modelYear = (s: string) => { const y = [...new Set(s.match(/(?<![\d$#-])20[12]\d(?![\d-])/g) ?? [])]; return y.length === 1 ? y[0] : null; };
const BARE = /\b(tool[\s-]only|bare[\s-]tool|outil seul(?:ement)?|no batter(?:y|ies))\b/i, KIT = /\b(kit|combo|with (?:\d+ )?batter(?:y|ies)|w\/ ?batter(?:y|ies))\b/i;

/** Do two titles describe products that must not be merged? Returns the reason, or null. */
export function conflict(a: string, b: string): string | null {
  const ma = modelTokens(a), mb = modelTokens(b);
  if (ma.length && mb.length && !ma.some((x) => mb.some((y) => x === y || x.startsWith(y) || y.startsWith(x)))) return "different model number";
  const kinds = (l: string[]) => new Map(l.map((u) => [u.replace(/[\d.]/g, ""), u]));
  const ua = kinds(unitTokens(a)), ub = kinds(unitTokens(b));
  for (const [k, v] of ua) if (["gb", "tb", "inch", "pack", "ml", "oz", "v", "ah", "kg", "g", "l", "lb"].includes(k) && ub.has(k) && ub.get(k) !== v) return "different size or capacity";
  const ta = tierWords(a), tb = tierWords(b);
  for (const t of ["pro", "max", "mini", "ultra", "plus", "lite", "se", "fe"]) if (ta.has(t) !== tb.has(t)) return "different version";
  if (isAccessory(a) !== isAccessory(b)) return "accessory";
  // A 2023 bike and a 2025 one, or a drill with and without its batteries, share a name but not a price.
  const ya = modelYear(a), yb = modelYear(b);
  if (ya && yb && ya !== yb) return "different model year";
  if ((BARE.test(a) && KIT.test(b)) || (KIT.test(a) && BARE.test(b))) return "tool only or a full kit";
  return null;
}

const COLOURS: Record<string, string> = Object.fromEntries(Object.entries({
  black: "black noir negro schwarz", white: "white blanc blanco pearl ivory", red: "red rouge rot rojo", blue: "blue bleu navy azul chambray",
  green: "green vert olive", silver: "silver argent stainless inox", gray: "gray grey gris graphite charcoal slate", beige: "beige sand sable tan taupe cream",
  pink: "pink rose blush", orange: "orange", yellow: "yellow jaune", purple: "purple violet lavender", brown: "brown brun marron",
}).flatMap(([k, words]) => words.split(" ").map((w) => [w, k])));
const coloursIn = (s: string) => new Set(fold(s.replace(/[/|]/g, " ")).split(/[^a-z]+/).map((w) => COLOURS[w]).filter(Boolean));

/**
 * Catalogues sometimes file a red one under black. True when a store's own words name only other colours.
 * `product` is the shared title, which store titles often repeat, so it's removed before looking.
 */
export function colourClash(product: string, variant: string, store: string): boolean {
  const own = coloursIn(store.startsWith(product) ? store.slice(product.length) : store);
  const labelled = coloursIn(variant), want = labelled.size ? labelled : coloursIn(product);
  return own.size > 0 && want.size > 0 && ![...own].some((c) => want.has(c));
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
    .filter(([n, v]) => n && v && v !== "default title" && v !== "default" && !/\b(condition|grade|grading|etat)\b/.test(n))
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

/** Only brands we know, and only at the start of a title. A wrong brand is worse than none. */
const BRANDS = ["Acer", "Adidas", "Anker", "Apple", "Arc'teryx", "Asics", "Asus", "Beats", "Birkenstock", "Bissell", "Black+Decker", "Bose", "Bosch", "Braun", "Breville", "Brother", "Canon", "Casio", "Columbia", "Corsair", "Cosori", "Crocs", "Cuisinart", "De'Longhi", "Dell", "DeWalt", "DJI", "Dreame", "Dyson", "Ecovacs", "Epson", "Eufy", "Fitbit", "Fujifilm", "Garmin", "GoPro", "Google", "Hamilton Beach", "Hisense", "Hoka", "Hoover", "HP", "HyperX", "Instant Pot", "iRobot", "JBL", "Jordan", "Keychron", "Keurig", "KitchenAid", "Le Creuset", "LEGO", "Lenovo", "LG", "Lodge", "Logitech", "Lululemon", "Makita", "Microsoft", "Milwaukee", "MOVA", "MSI", "Nespresso", "New Balance", "Nike", "Nikon", "Ninja", "Nintendo", "Osprey", "Panasonic", "Patagonia", "Philips", "Proscenic", "Puma", "Razer", "Reebok", "Roborock", "Roku", "Samsung", "SanDisk", "Seagate", "Sennheiser", "Shark", "Sonos", "Sony", "SteelSeries", "TCL", "The North Face", "Tineco", "TP-Link", "UGG", "Vans", "Vitamix", "Western Digital", "Yeti", "3M", "ACANA", "Aerogarden", "Aiper", "AKG", "Alpinestars", "Altra", "AMD", "Amana", "American Tourister", "Anua", "Ariat", "Armani", "Atomic", "Audio-Technica", "Aveda", "Aveeno", "Baby Jogger", "Bandai", "Beauty of Joseon", "Benchmade", "Benro", "BenQ", "Big Agnes", "Bioderma", "Black Diamond", "Blackstone", "Blundstone", "Britax", "Brooks", "Bugaboo", "Bulova", "Burton", "Calvin Klein", "Calphalon", "CamelBak", "Canada Goose", "Carhartt", "Carolina Herrera", "Carter's", "CeraVe", "Certina", "Chanel", "Chicco", "Clarks", "Clek", "Converse", "COSRX", "Cotopaxi", "Cybex", "Danner", "Deuter", "Dickies", "Diono", "Dior", "Doona", "Dr. Martens", "Dynafit", "E Ride Pro", "EcoFlow", "Ecco", "Emile Henry", "Ergobaby", "Estee Lauder", "Evenflo", "EVGA", "Fender", "Festina", "Filson", "Fischer", "Fjallraven", "Fluke", "Fox Racing", "Frigidaire", "Fromm", "Funko", "Garmont", "Geox", "Gibson", "Gigabyte", "Giro", "Globber", "Graco", "Gregory", "Gucci", "Hario", "Hasbro", "Helly Hansen", "Hestan", "Hill's", "Honeywell", "Husqvarna", "Icebreaker", "Igloo", "Innisfree", "Intel", "Invicta", "Isntree", "Jabra", "Jack & Jones", "Jimmy Choo", "Kärcher", "Kenwood", "Kiehl's", "Kingston", "Klein Tools", "Knipex", "Kong", "La Marzocco", "La Roche-Posay", "Lacoste", "Laneige", "Leatherman", "Lelit", "Levi's", "Line 6", "Longines", "Lowepro", "Mammut", "Manfrotto", "Marmot", "Marshall", "Mattel", "Maxi-Cosi", "Medicube", "Medik8", "Merrell", "Miele", "Mizuno", "Moccamaster", "Moleskine", "Moose Knuckles", "Motorola", "Movado", "MSR", "Mystery Ranch", "Napoleon", "Naturepedic", "Neutrogena", "Nordica", "Nuna", "Oakley", "Oclean", "Olaplex", "Olympus", "Omega", "OnePlus", "Oral-B", "Orient", "Orijen", "OtterBox", "Oxo", "Paco Rabanne", "Peak Design", "Petzl", "Pirelli", "Pit Viper", "Pokémon", "Pokemon", "Polaroid", "Polywood", "Prada", "Profitec", "Purina", "Pyrex", "Rancilio", "Ralph Lauren", "Ravensburger", "Redwing", "Ridgid", "Rimowa", "Rockshox", "Rocket Espresso", "Rollerblade", "Rolex", "Rossignol", "Royal Canin", "Ryobi", "Samsonite", "Saucony", "SCARPA", "Schwalbe", "Schwinn", "Scotty Cameron", "Sea to Summit", "SealSkinz", "Segway", "Shimano", "Shure", "SKIN1004", "Skullcandy", "Smartwool", "Some By Mi", "Sorel", "Spalding", "Specialized", "Speedo", "Staub", "Steelcase", "Stihl", "Stokke", "Sur-Ron", "Surron", "Swarovski", "Tacx", "Talaria", "Tamiya", "Taylormade", "Technivorm", "Tecnica", "Teva", "The Ordinary", "Therabody", "Thule", "Timbuk2", "Timex", "Tissot", "Titleist", "Tom Ford", "Topps", "Traeger", "Travelpro", "Trek", "Tudor", "Tumi", "Turtle Beach", "Ultimate Ears", "Uppababy", "Upper Deck", "Valentino", "Vaude", "Vera Bradley", "Versace", "Vessi", "Victorinox", "Volkl", "Wacom", "Wahl", "Weber", "Wera", "Wiha", "Wilson", "Wusthof", "Yamaha", "Yves Saint Laurent", "Zojirushi", "ZWILLING", "Zwift", "79Bike", "KTM", "Yozma", "Topeak", "Ducky", "Elgato", "8BitDo", "GameSir", "Victrix", "Thrustmaster", "Moza", "Fanatec", "Hot Wheels", "Playmobil", "Melissa & Doug", "Fat Brain", "Magna-Tiles", "Eheim", "Fluval", "Hikari", "Catit", "Ruffwear", "Open Farm", "Carna4", "Go! Solutions", "Stella & Chewy's", "Bodum", "Baratza", "Eureka", "Gaggia", "Cricut", "Copic", "Staedtler", "Faber-Castell", "Lamy", "Leuchtturm1917", "Rhodia", "Texas Instruments", "Stanley 1913", "Shark Navigator", "Smith Optics", "Coach New York"];
const plain = (s: string) => ` ${fold(s.replace(/[®™©]/g, " "))} `;
/** The same maker written two ways. */
const SAME: Record<string, string> = { Surron: "Sur-Ron", Pokemon: "Pokémon" };
const BRAND_KEYS = BRANDS.map((b) => [plain(b), SAME[b] ?? b] as const);
export function brandFrom(title: string): string | null {
  // Allow a few leading words such as "Men's" or "Certified Refurbished".
  const head = ` ${plain(title).trim().split(" ").slice(0, 4).join(" ")} `;
  return BRAND_KEYS.map(([k, b]) => [head.indexOf(k), b] as const).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;
}

/** A brand anywhere in a search, where people put it wherever they like. */
export function namedBrand(words: string): string | null {
  const all = plain(words);
  return BRAND_KEYS.filter(([k]) => all.includes(k)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] ?? null;
}

/**
 * A maker's complete part number, such as "QN65S90HAEXZC" or "WH1000XM6B", which names one exact
 * version. Shorter model numbers don't: "WH-1000XM6" comes in several colours. Returns "brand:part".
 */
export function partKey(title: string): string | null {
  if (isAccessory(title) || /\b(bundle|combo|kit|lot of|set of|with free|ensemble)\b|\s\+\s/i.test(title)) return null;
  const all = plain(title), brands = BRAND_KEYS.filter(([k]) => all.includes(k));
  // A LEGO set number is just as exact, as long as it's the set and not a piece of it.
  if (all.includes(" lego ")) {
    const sets = new Set(tokens(title).filter((t) => /^[1-9]\d{4}$/.test(t)));
    return sets.size === 1 && !/minifig|figure only|instructions|manual|light|led\b|incomplete|without|no box|moc\b|support|mural|mount|acrylic|acrylique|alternative|compatible/i.test(title) ? `lego:${[...sets][0]}` : null;
  }
  const parts = new Set(tokens(title).filter((t) => /^[a-z][a-z0-9]{9,}$/.test(t) && !/^(ddr|usb|hdmi|wifi|gen|pcie|type|ip)/.test(t)
    && (t.match(/\d/g) ?? []).length >= 3 && (t.match(/[a-z]/g) ?? []).length >= 3 && (t.match(/\d+/g) ?? []).length >= 2 && !/[a-z]{7}/.test(t)));
  return brands.length === 1 && parts.size === 1 ? `${brands[0][1].toLowerCase()}:${[...parts][0]}` : null;
}

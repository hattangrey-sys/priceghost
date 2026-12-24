import "server-only";
import data from "@/data/taxonomy.json";
import { fold } from "./match";
import { departmentOfCategory, TOPICS, type Topic } from "./departments";

/**
 * Shopify's open product taxonomy (MIT licence), about 13,600 categories. The catalogue can narrow a search to any of them,
 * which is how someone can browse a kind of product nobody here has thought of.
 */
export type Category = { id: string; name: string };
let byId: Map<string, string> | undefined, kids: Map<string, string[]> | undefined, byName: Map<string, string[]> | undefined;

const parentOf = (id: string) => (id.includes("-") ? id.slice(0, id.lastIndexOf("-")) : "");
/** "Ski Boots" and "ski boot" are the same thing to someone typing. */
export const singular = (w: string) => (w.length > 4 && /(ch|sh|ss|x)es$/.test(w) ? w.slice(0, -2) : w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w);
export const phrase = (s: string) => fold(s).split(" ").filter((w) => w && w !== "and").map(singular).join(" ");
function load() {
  if (byId) return;
  byId = new Map(); kids = new Map(); byName = new Map();
  for (const row of data.rows.split("\n")) {
    const at = row.indexOf("|"), id = row.slice(0, at), name = row.slice(at + 1), up = parentOf(id), key = phrase(name);
    byId.set(id, name);
    kids.set(up, [...(kids.get(up) ?? []), id]);
    byName.set(key, [...(byName.get(key) ?? []), id]);
  }
}
export function category(id: string): Category | null { load(); const name = byId!.get(id); return name ? { id, name } : null; }
export function children(id: string): Category[] {
  load();
  return (kids!.get(id) ?? []).map((k) => ({ id: k, name: byId!.get(k)! })).sort((a, b) => a.name.localeCompare(b.name, "en"));
}
export function path(id: string): Category[] {
  const out: Category[] = [];
  for (let k = id; k; k = parentOf(k)) { const c = category(k); if (c) out.unshift(c); }
  return out;
}

/** A category as something to browse, found by its number in the taxonomy. */
export function topicOfCategory(id: string): Topic | null {
  if (!/^[a-z]{2}(-\d+)+$/.test(id)) return null;
  const c = category(id), dept = c && departmentOfCategory(id);
  return c && dept ? { slug: id, label: c.name, id, query: c.name.toLowerCase().replace(/ & /g, " "), dept } : null;
}

/** Shelves for one brand. Someone who types the brand wants it matched, not turned into a kind of product. */
const BRANDS = /^(On|Nike|Adidas|New Balance|ASICS|Jordan|Salomon|HOKA|Seiko|Casio|PlayStation|Xbox|Nintendo Switch|LEGO|Funko)$/;
/** Labels that only make sense under their department's name. */
const VAGUE = /^(Controllers|Suspension|Tires|Brakes|Motors|Exterior|Pantry|Weights|Chains|Memory|Carriers|Collars|Paper|Body care|Performance parts|Exhaust|Feeding|Filing|Bathroom|Measuring|Electrical|Climbing|Fishing|Grooming|Figures|Drinks)$/;
let topicNames: [string, Topic][] | undefined;
/**
 * The kind of product some words name, or null. The name has to be what the words end on: "ski boots" is a kind of product in
 * "white ski boots", but "laptop" isn't one in "laptop bag".
 */
export function findTopic(words: string): Topic | null {
  load();
  const said = phrase(words);
  // Alone, "chain" is filed under hardware, while people who type it mean jewellery, a bike or a saw.
  if (!said || /\bchains?$/.test(said) && !/\b(tire|snow|bike|bicycle|saw|motorcycle)\b/.test(said)) return null;
  const ends = (name: string) => said === name || said.endsWith(` ${name}`);
  topicNames ??= TOPICS.filter((x) => !BRANDS.test(x.label)).flatMap((x) => [...new Set([...(VAGUE.test(x.label) ? [] : [phrase(x.label)]), ...(x.id ? [phrase(x.query)] : [])])].map((n) => [n, x] as [string, Topic]));
  const own = topicNames.filter(([n]) => ends(n)).sort((a, b) => b[0].length - a[0].length || Number(!!b[1].id) - Number(!!a[1].id))[0];
  const list = said.split(" ");
  for (let i = 0; i < list.length; i++) {
    const name = list.slice(i).join(" ");
    if (own && own[0].length >= name.length) break;
    // Many departments repeat a name, such as T-shirts for adults and for babies. The one nearest the top is the general one.
    const id = byName!.get(name)?.toSorted((a, b) => a.split("-").length - b.split("-").length)[0], hit = id && topicOfCategory(id);
    if (hit) return hit;
  }
  return own?.[1] ?? null;
}

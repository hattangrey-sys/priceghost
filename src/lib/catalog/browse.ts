import "server-only";
import { cents, many, one } from "../params";
import type { Market } from "../sources/types";
import { within, type Topic } from "./departments";
import { matchSpecs, specFacets } from "./facts";
import { parseQuery, SORTS, type ParsedQuery, type SortKey } from "./query";
import { search, type SearchResult } from "./service";

export const COLOURS = ["Black", "White", "Grey", "Blue", "Red", "Green", "Pink", "Purple", "Brown", "Beige", "Yellow", "Orange", "Silver", "Gold"];
const WHO = { women: "Female", men: "Male", unisex: "Unisex" } as const;
type Query = Record<string, string | string[] | undefined>;
export type Browse = SearchResult & { specs: { name: string; values: [string, number][] }[]; active: number; /** Which filters make sense here. */ wear: boolean; colours: boolean };

/** One reading of the address bar for search and for browsing, so a filter means the same on both. */
export async function browse(input: { q: string; sp: Query; market: Market; topic?: Topic; includeUsed?: boolean; sort?: SortKey }): Promise<Browse> {
  const { sp } = input, cond = one(sp.cond), rating = Number(one(sp.rating)), sort = SORTS.find((x) => x === one(sp.sort));
  const filters = { min: cents(sp.min), max: cents(sp.max), brand: many(sp.brand), store: many(sp.store), condition: (["new", "used", "refurbished"] as const).find((c) => c === cond), rating: rating >= 1 && rating <= 5 ? rating : undefined, stock: one(sp.stock) === "1" };
  const size = one(sp.size)?.match(/^[a-z0-9./ -]{1,12}$/i)?.[0].toUpperCase(), color = COLOURS.find((c) => c === one(sp.color)), who = WHO[one(sp.for) as keyof typeof WHO], chosen = many(sp.spec);
  const picked: NonNullable<ParsedQuery["attributes"]> = [...(size ? [{ name: "Size" as const, values: [size] }] : []), ...(color ? [{ name: "Color" as const, values: [color] }] : []), ...(who ? [{ name: "Target gender" as const, values: [who] }] : [])];
  const said = input.topic ? [] : parseQuery(input.q).attributes ?? [], attributes = [...picked, ...said.filter((a) => !picked.some((p) => p.name === a.name))];
  const r = await search({ q: input.q, market: input.market, sort: sort ?? input.sort, filters, includeUsed: input.includeUsed, topic: input.topic, attributes: attributes.length ? attributes : undefined, ...(input.topic ? { pages: 2, expand: 8 } : {}) });
  const id = r.topic?.id ?? "", dept = r.topic?.dept ?? r.parsed.category;
  return {
    ...r, parsed: { ...r.parsed, attributes: attributes.length ? attributes : undefined }, cards: matchSpecs(r.cards, chosen), specs: specFacets(r.cards),
    active: [filters.min, filters.max, filters.brand.length, filters.store.length, filters.condition, filters.rating, filters.stock, size, color, who, chosen.length].filter(Boolean).length,
    wear: dept === "shoes" || dept === "fashion" || within(id, "aa-1") || within(id, "aa-8") || ["sg-4-17-2-11", "sg-4-17-2-16"].includes(id), colours: !["media", "grocery", "collectibles", "auto"].includes(dept ?? ""),
  };
}

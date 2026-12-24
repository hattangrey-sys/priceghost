import { z } from "zod";
import { toMinor } from "../money";
import type { Availability, Condition, Market, SourceProduct } from "./types";

/**
 * Affiliate product feeds (Impact, Rakuten, CJ, Awin and friends all export CSV/TSV).
 * Each feed is config, not code: a URL, the retailer, and a column map.
 */
export const FeedConfig = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  url: z.string().url(),
  retailer: z.object({ name: z.string(), domain: z.string() }),
  market: z.enum(["CA", "US"]).default("CA"),
  currency: z.string().length(3).default("CAD"),
  delimiter: z.enum([",", "\t", "|", ";"]).default(","),
  historyAllowed: z.boolean().default(false),
  columns: z.object({
    id: z.string(), title: z.string(), url: z.string(), price: z.string(),
    salePrice: z.string().optional(), listPrice: z.string().optional(), image: z.string().optional(), gtin: z.string().optional(), mpn: z.string().optional(),
    brand: z.string().optional(), category: z.string().optional(), description: z.string().optional(),
    availability: z.string().optional(), condition: z.string().optional(), shipping: z.string().optional(),
  }),
});
export type FeedConfig = z.infer<typeof FeedConfig>;

export function parseFeedConfigs(json: string): FeedConfig[] {
  if (!json.trim()) return [];
  return z.array(FeedConfig).parse(JSON.parse(json));
}

/** RFC 4180 rows, incrementally, so a 500 MB feed never sits in memory. */
export async function* csvRows(chunks: AsyncIterable<string>, delimiter: string): AsyncGenerator<string[]> {
  let row: string[] = [], cell = "", quoted = false, pendingQuote = false;
  for await (const chunk of chunks) {
    for (const ch of chunk) {
      if (pendingQuote) {
        pendingQuote = false;
        if (ch === '"') { cell += '"'; continue; }
        quoted = false;
      }
      if (quoted) { if (ch === '"') pendingQuote = true; else cell += ch; continue; }
      if (ch === '"' && cell === "") quoted = true;
      else if (ch === delimiter) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); cell = ""; if (row.some(Boolean)) yield row; row = []; }
      else if (ch !== "\r") cell += ch;
    }
  }
  row.push(cell);
  if (row.some(Boolean)) yield row;
}

function availability(v?: string): Availability {
  const s = (v ?? "").toLowerCase().replace(/[\s_-]/g, "");
  if (["instock", "yes", "true", "1", "available", "y"].includes(s)) return "in_stock";
  if (["outofstock", "no", "false", "0", "n", "soldout"].includes(s)) return "out_of_stock";
  if (s === "preorder") return "preorder";
  if (s === "backorder" || s === "backordered") return "backorder";
  return "unknown";
}
function condition(v?: string): Condition {
  const s = (v ?? "").toLowerCase();
  if (/refurb|renew/.test(s)) return "refurbished";
  if (/used|open/.test(s)) return "used";
  return /new/.test(s) ? "new" : "unknown";
}

export async function* feedProducts(cfg: FeedConfig, chunks: AsyncIterable<string>): AsyncGenerator<SourceProduct> {
  let header: Map<string, number> | null = null;
  for await (const row of csvRows(chunks, cfg.delimiter)) {
    if (!header) {
      header = new Map(row.map((h, i) => [h.replace(/^\uFEFF/, "").trim(), i]));
      for (const req of [cfg.columns.id, cfg.columns.title, cfg.columns.url, cfg.columns.price])
        if (!header.has(req)) throw new Error(`Feed ${cfg.id} has no "${req}" column`);
      continue;
    }
    const col = (name?: string) => (name ? row[header!.get(name) ?? -1]?.trim() || undefined : undefined);
    const c = cfg.columns;
    const regular = toMinor(col(c.price) ?? "", cfg.currency);
    const sale = c.salePrice ? toMinor(col(c.salePrice) ?? "", cfg.currency) : null;
    const price = sale && regular && sale < regular ? sale : regular;
    const list = toMinor(col(c.listPrice) ?? "", cfg.currency) ?? regular;
    const id = col(c.id), title = col(c.title), url = col(c.url);
    if (!id || !title || !url?.startsWith("https://") || !price || price <= 0) continue;
    const img = col(c.image);
    const imageUrl = img?.startsWith("https://") ? img : null;
    const identifiers = [
      ...(col(c.gtin) ? [{ type: "gtin" as const, value: col(c.gtin)! }] : []),
      ...(col(c.mpn) && col(c.brand) ? [{ type: "mpn" as const, value: `${col(c.brand)}:${col(c.mpn)}` }] : []),
    ];
    yield {
      externalId: id, clustered: false, title, brand: col(c.brand) ?? null, model: col(c.mpn) ?? null, category: col(c.category) ?? null,
      description: col(c.description)?.slice(0, 2000) ?? null, imageUrl, specs: [], features: [], rating: null,
      offers: [{
        externalId: id, title, url, imageUrl, retailer: cfg.retailer, options: [], identifiers,
        condition: condition(col(c.condition)), availability: availability(col(c.availability)), price,
        listPrice: list && list > price ? list : null, shipping: c.shipping ? toMinor(col(c.shipping) ?? "", cfg.currency) : null,
        currency: cfg.currency, deliveryNote: null, sellerRating: null,
      }],
    };
  }
}

export async function openFeed(cfg: FeedConfig): Promise<AsyncIterable<string>> {
  const res = await fetch(cfg.url, { signal: AbortSignal.timeout(240_000) });
  if (!res.ok || !res.body) throw new Error(`Feed ${cfg.id} returned ${res.status}`);
  const gz = /gzip/.test(res.headers.get("content-type") ?? "") || cfg.url.split("?")[0].endsWith(".gz");
  const stream = gz ? res.body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : res.body;
  return stream.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>) as unknown as AsyncIterable<string>;
}

export type { Market };

import { z } from "zod";
import { SourceError, type Availability, type Condition, type Market, type PriceSource, type SearchInput, type SourceOffer, type SourceProduct, MARKETS } from "./types";

/**
 * Shopify Global Catalog over UCP (JSON-RPC / MCP "tools/call").
 * Groups many merchants' offers under one Universal Product ID, localised by country.
 * Response fields are read leniently: unknown keys are ignored and a malformed
 * product is skipped rather than failing the whole search.
 */
const Money = z.object({ amount: z.number().int(), currency: z.string().length(3) });
const Category = z.object({ value: z.string(), taxonomy: z.string().optional() });
const Named = z.union([z.string(), z.object({ name: z.string().optional(), value: z.unknown().optional(), values: z.array(z.unknown()).optional() })]);
const Variant = z.object({
  id: z.string(),
  title: z.string().default(""),
  sku: z.string().nullish(),
  barcodes: z.array(z.object({ type: z.string(), value: z.string() })).nullish(),
  url: z.string().nullish(),
  price: Money,
  list_price: Money.nullish(),
  availability: z.object({ available: z.boolean().nullish(), status: z.string().nullish() }).nullish(),
  condition: z.array(z.string()).nullish(),
  options: z.array(z.object({ name: z.string(), label: z.string() })).nullish(),
  media: z.array(z.object({ url: z.string(), type: z.string().nullish() })).nullish(),
  requires: z.object({ selling_plan: z.boolean().nullish(), components: z.boolean().nullish() }).nullish(),
  seller: z.object({ name: z.string().nullish(), domain: z.string().nullish(), url: z.string().nullish() }).nullish(),
});
const Product = z.object({
  id: z.string(),
  title: z.string(),
  description: z.object({ plain: z.string().nullish() }).nullish(),
  categories: z.array(Category).nullish(),
  media: z.array(z.object({ url: z.string(), type: z.string().nullish() })).nullish(),
  rating: z.object({ value: z.number(), scale_max: z.number(), count: z.number().nullish() }).nullish(),
  metadata: z.object({ tech_specs: z.array(z.unknown()).nullish(), top_features: z.array(z.unknown()).nullish(), attributes: z.array(z.unknown()).nullish() }).nullish(),
  variants: z.array(z.unknown()).default([]),
});
type RawVariant = z.infer<typeof Variant>;

function httpsUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || (process.env.FIXTURE_CATALOG_URL && p.protocol === "http:") ? p.toString() : null;
  } catch { return null; }
}

function condition(c: string[] | null | undefined): Condition {
  const s = new Set((c ?? []).map((x) => x.toLowerCase()));
  if (s.has("refurbished")) return "refurbished";
  if (s.has("used") || s.has("secondhand")) return "used";
  return s.has("new") ? "new" : "unknown";
}

function availability(a: RawVariant["availability"]): Availability {
  const st = a?.status?.toLowerCase();
  if (st === "preorder" || st === "backorder" || st === "out_of_stock" || st === "in_stock") return st;
  if (st === "discontinued") return "out_of_stock";
  return a?.available === true ? "in_stock" : a?.available === false ? "out_of_stock" : "unknown";
}

function named(list: unknown[] | null | undefined): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const x of list ?? []) {
    const p = Named.safeParse(x);
    if (!p.success) continue;
    if (typeof p.data === "string") {
      const [n, ...rest] = p.data.split(":");
      if (rest.length) out.push({ name: n.trim(), value: rest.join(":").trim() });
    } else if (p.data.name) {
      const v = p.data.values?.length ? p.data.values : [p.data.value];
      const text = v.map((i) => (typeof i === "string" || typeof i === "number" ? String(i) : typeof i === "object" && i && "name" in i ? String((i as { name: unknown }).name) : "")).filter(Boolean).join(", ");
      if (text) out.push({ name: p.data.name, value: text });
    }
  }
  return out.slice(0, 24);
}

export function mapProduct(raw: unknown): SourceProduct | null {
  const p = Product.safeParse(raw);
  if (!p.success) return null;
  const d = p.data;
  const offers: SourceOffer[] = [];
  for (const rv of d.variants) {
    const v = Variant.safeParse(rv);
    if (!v.success) continue;
    const x = v.data;
    // Subscription-only or bundle-component prices are not comparable purchase prices.
    if (x.requires?.selling_plan || x.requires?.components) continue;
    const url = httpsUrl(x.url);
    const store = x.seller?.url ?? x.seller?.domain ?? url;
    if (!url || !store || x.price.amount <= 0) continue;
    const domain = store.replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "").toLowerCase();
    offers.push({
      externalId: x.id,
      title: x.title && x.title.toLowerCase() !== "default title" && !d.title.includes(x.title) ? `${d.title}, ${x.title}` : d.title,
      url,
      imageUrl: httpsUrl(x.media?.find((m) => (m.type ?? "image") === "image")?.url),
      retailer: { name: x.seller?.name?.trim() || domain, domain },
      options: (x.options ?? []).filter((o) => o.label.toLowerCase() !== "default title"),
      identifiers: (x.barcodes ?? []).filter((b) => /^(upc|ean|gtin|isbn|jan)/i.test(b.type)).map((b) => ({ type: "gtin" as const, value: b.value })),
      condition: condition(x.condition),
      availability: availability(x.availability),
      price: x.price.amount,
      listPrice: x.list_price && x.list_price.currency === x.price.currency && x.list_price.amount > x.price.amount ? x.list_price.amount : null,
      shipping: null,
      currency: x.price.currency,
      deliveryNote: null,
      sellerRating: null,
    });
  }
  const cats = d.categories ?? [];
  const cat = cats.find((c) => c.value.includes(">")) ?? cats.find((c) => /[a-z]{3}/i.test(c.value) && !/^[a-z]{2}-/.test(c.value) && !c.value.startsWith("gid:"));
  const attrs = named(d.metadata?.attributes);
  const specs = named(d.metadata?.tech_specs);
  return {
    externalId: d.id,
    clustered: true,
    title: d.title,
    brand: attrs.find((a) => a.name.toLowerCase() === "brand")?.value ?? null,
    model: null,
    category: cat?.value ?? null,
    description: d.description?.plain?.slice(0, 2000) ?? null,
    imageUrl: httpsUrl(d.media?.find((m) => (m.type ?? "image") === "image")?.url) ?? offers[0]?.imageUrl ?? null,
    specs: specs.length ? specs : attrs,
    features: (d.metadata?.top_features ?? []).filter((f): f is string => typeof f === "string").slice(0, 6),
    rating: d.rating && d.rating.count ? { value: (d.rating.value / d.rating.scale_max) * 5, count: d.rating.count } : null,
    offers,
  };
}

export type ShopifyConfig = { id?: string; label?: string; url: string; token: string; profileUrl: string; enabled: boolean };

export function shopifySource(cfg: ShopifyConfig): PriceSource {
  const id = cfg.id ?? "shopify";
  let rpc = 0;

  async function call(tool: string, catalog: Record<string, unknown>, signal?: AbortSignal): Promise<unknown[]> {
    let res: Response;
    try {
      res = await fetch(cfg.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", "user-agent": "PriceGhost/1.0", ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name: tool, arguments: { meta: { "ucp-agent": { profile: cfg.profileUrl } }, catalog } } }),
        signal: signal ?? AbortSignal.timeout(9000),
        cache: "no-store",
      });
    } catch (e) {
      throw new SourceError(id, "unavailable", `Catalogue did not respond (${(e as Error).name})`);
    }
    if (res.status === 429) throw new SourceError(id, "rate_limited", "Catalogue rate limit reached");
    if (res.status === 401 || res.status === 403) throw new SourceError(id, "auth", `Catalogue refused the request (${res.status})`);
    if (!res.ok) throw new SourceError(id, "unavailable", `Catalogue returned ${res.status}`);
    const body = (await res.json().catch(() => null)) as { error?: { message?: string }; result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { type: string; text?: string }[] } } | null;
    if (!body || body.error || body.result?.isError) throw new SourceError(id, "bad_response", body?.error?.message ?? "Catalogue returned an error");
    let sc = body.result?.structuredContent;
    const text = body.result?.content?.find((c) => c.type === "text")?.text;
    if (!sc && text) { try { sc = JSON.parse(text); } catch { /* handled below */ } }
    if (!sc) throw new SourceError(id, "bad_response", "Catalogue response had no content");
    return Array.isArray(sc.products) ? sc.products : sc.product ? [sc.product] : [];
  }
  const ctx = (m: Market) => ({ address_country: m, currency: MARKETS[m].currency });
  const map = (l: unknown[]) => l.map(mapProduct).filter((p): p is SourceProduct => !!p && p.offers.length > 0);
  const lookup = async (ids: string[], m: Market, signal?: AbortSignal) => {
    const out: SourceProduct[] = [];
    for (let i = 0; i < ids.length; i += 50)
      out.push(...map(await call("lookup_catalog", { ids: ids.slice(i, i + 50), context: ctx(m), filters: { available: false, ships_to: { country: m } } }, signal)));
    return out;
  };

  return {
    id,
    label: cfg.label ?? "Shopify Catalog",
    configured: () => cfg.enabled && !!cfg.profileUrl,
    async search(input: SearchInput, signal) {
      const price = input.minPrice != null || input.maxPrice != null ? { price: { ...(input.minPrice != null ? { min: input.minPrice } : {}), ...(input.maxPrice != null ? { max: input.maxPrice } : {}) } } : {};
      return map(await call("search_catalog", {
        ...(input.query ? { query: input.query } : {}),
        ...(input.image ? { like: [{ image: { content_type: input.image.mediaType, data: input.image.base64 } }] } : {}),
        context: ctx(input.market),
        filters: { available: true, ships_to: { country: input.market }, ...price },
        pagination: { limit: Math.min(input.limit ?? 30, 50) },
      }, signal));
    },
    lookup,
    byGtin: async (gtin, m, signal) => {
      // Text search is not a barcode index, so only keep results that state this exact GTIN.
      const hits = map(await call("search_catalog", { query: gtin, context: ctx(m), filters: { available: true, ships_to: { country: m } }, pagination: { limit: 10 } }, signal));
      const norm = (s: string) => s.replace(/\D/g, "").padStart(14, "0");
      return hits.filter((p) => p.offers.some((o) => o.identifiers.some((i) => norm(i.value) === norm(gtin))));
    },
    byUrl: async (url, m, signal) => (/\/products\/[^/?#]+/.test(url) ? lookup([url], m, signal) : []),
  };
}

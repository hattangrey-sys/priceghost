import { z } from "zod";
import { SourceError, type Availability, type Condition, type Market, type PriceSource, type SearchInput, type SourceOffer, type SourceProduct, MARKETS } from "./types";

/**
 * Shopify Global Catalog over UCP (JSON-RPC / MCP "tools/call").
 * Groups many merchants' offers under one Universal Product ID, localised by country.
 * As observed live: search and lookup return one featured offer per product, often in
 * another currency. Only get_product returns every store, for one option at a time.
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
  seller: z.object({ name: z.string().nullish(), domain: z.string().nullish(), url: z.string().nullish(), links: z.array(z.object({ type: z.string().nullish() })).nullish() }).nullish(),
});
const Product = z.object({
  id: z.string(),
  title: z.string(),
  description: z.object({ plain: z.string().nullish() }).nullish(),
  categories: z.array(Category).nullish(),
  media: z.array(z.object({ url: z.string(), type: z.string().nullish() })).nullish(),
  options: z.array(z.object({ name: z.string(), values: z.array(z.object({ label: z.string() })) })).nullish(),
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

/** Some stores leak their system's own codes into option labels. */
const CODES = /_\d{3,}:|\|\w+_\w+:/;
const CONDITION_OPTION = /\b(condition|état|etat|grade|grading)\b/i;
const GRADE = /^(like new|mint|excellent|very good|great|good|fair|acceptable|[abc]\+?)$/i;
/** Stores often label open-box and refurbished stock "new", and only say otherwise in the title or an option. */
function condition(c: string[] | null | undefined, said = ""): Condition {
  if (/refurbish|renewed|reconditionn|open[\s-]?box|boîte ouverte/i.test(said)) return "refurbished";
  if (/pre-?owned|second-?hand|usagé|\bused\b/i.test(said)) return "used";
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

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", reg: "®", trade: "™", deg: "°" };
/** The field is called "plain" but carries the store's HTML. */
export function plainText(html: string): string {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n").replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : "")).replace(/&([a-z]+);/gi, (m, n) => ENTITY[n.toLowerCase()] ?? m)
    .replace(/[ \t\u00a0\u202f]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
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

const POLICY: Record<string, string> = { refund_policy: "refund", shipping_policy: "shipping", contact_information: "contact", terms_of_service: "terms", privacy_policy: "privacy" };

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
    const host = store.replace(/^https?:\/\//, "").split("/")[0].toLowerCase(), domain = host.replace(/^www\./, "");
    offers.push({
      externalId: x.id,
      title: x.title && x.title.toLowerCase() !== "default title" && !d.title.includes(x.title) ? `${d.title}, ${x.title}` : d.title,
      url,
      imageUrl: httpsUrl(x.media?.find((m) => (m.type ?? "image") === "image")?.url),
      retailer: { name: x.seller?.name?.trim() || domain, domain, host, policies: [...new Set((x.seller?.links ?? []).map((l) => POLICY[l.type ?? ""]).filter(Boolean))] },
      options: (x.options ?? []).filter((o) => o.label.toLowerCase() !== "default title" && !CONDITION_OPTION.test(o.name.trim()) && !CODES.test(o.label)),
      identifiers: (x.barcodes ?? []).filter((b) => /^(upc|ean|gtin|isbn|jan)/i.test(b.type)).map((b) => ({ type: "gtin" as const, value: b.value })),
      condition: (x.options ?? []).some((o) => CONDITION_OPTION.test(o.name) && GRADE.test(o.label.trim())) ? "used" : condition(x.condition, [d.title, x.title, ...(x.options ?? []).map((o) => o.label)].join(" ")),
      availability: availability(x.availability),
      price: x.price.amount,
      listPrice: x.list_price && x.list_price.currency === x.price.currency && x.list_price.amount > x.price.amount ? x.list_price.amount : null,
      shipping: null,
      currency: x.price.currency,
      deliveryNote: null,
      sellerRating: null,
      shipsFrom: null,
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
    description: plainText(d.description?.plain ?? "").slice(0, 2000) || null,
    imageUrl: httpsUrl(d.media?.find((m) => (m.type ?? "image") === "image")?.url) ?? offers[0]?.imageUrl ?? null,
    specs: specs.length ? specs : attrs,
    features: (d.metadata?.top_features ?? []).filter((f): f is string => typeof f === "string").slice(0, 6),
    rating: d.rating && d.rating.count ? { value: (d.rating.value / d.rating.scale_max) * 5, count: d.rating.count } : null,
    offers,
    optionValues: (d.options ?? []).filter((o) => !CONDITION_OPTION.test(o.name.trim())).map((o) => ({ name: o.name, values: o.values.map((v) => v.label).filter((v) => v.toLowerCase() !== "default title" && !CODES.test(v)) })).filter((o) => o.values.length),
  };
}

/** How many search results get every store's price, at two requests each. */
const EXPAND = 6;
/** Requests at a time. The service refuses more than about five a second without a key. */
const AT_ONCE = 8;

export type ShopifyConfig = { retryMs?: number; id?: string; label?: string; url: string; token: string; profileUrl: string; enabled: boolean };

export function shopifySource(cfg: ShopifyConfig): PriceSource {
  const id = cfg.id ?? "shopify";
  let rpc = 0;

  /** A few requests at a time, with whatever someone is waiting for ahead of background work. */
  let busy = 0;
  const front: (() => void)[] = [], back: (() => void)[] = [];
  const enter = (bg: boolean) => (busy < (bg ? AT_ONCE - 3 : AT_ONCE) ? (busy++, Promise.resolve()) : new Promise<void>((r) => (bg ? back : front).push(r)));
  const leave = () => { const next = front.shift() ?? (busy <= AT_ONCE - 3 ? back.shift() : undefined); if (next) next(); else busy--; };

  type Reply = { products: unknown[]; cursor?: string };
  const call = async (tool: string, catalog: Record<string, unknown>, signal?: AbortSignal) => (await page(tool, catalog, signal)).products;
  async function page(tool: string, catalog: Record<string, unknown>, signal?: AbortSignal, bg = false): Promise<Reply> {
    for (let tries = 0; ; tries++) {
      await enter(bg);
      let wait = 0;
      try { return await once(tool, catalog, signal); }
      catch (e) {
        // Refusals here are brief, and the service says how long to wait.
        if (!(e instanceof SourceError) || e.kind !== "rate_limited" || signal?.aborted || tries >= (bg ? 4 : 2)) throw e;
        wait = cfg.retryMs ?? Math.min(5000, (e.retryAfter ?? 1) * 1000) * (0.7 + Math.random() * 0.8);
      } finally { leave(); }
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  async function once(tool: string, catalog: Record<string, unknown>, signal?: AbortSignal): Promise<Reply> {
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
    if (res.status === 429) throw new SourceError(id, "rate_limited", "Catalogue rate limit reached", Number(res.headers.get("retry-after")) || undefined);
    if (res.status === 401 || res.status === 403) throw new SourceError(id, "auth", `Catalogue refused the request (${res.status})`);
    if (!res.ok) throw new SourceError(id, "unavailable", `Catalogue returned ${res.status}`);
    const body = (await res.json().catch(() => null)) as { error?: { message?: string }; result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { type: string; text?: string }[] } } | null;
    if (!body || body.error || body.result?.isError) throw new SourceError(id, "bad_response", body?.error?.message ?? "Catalogue returned an error");
    let sc = body.result?.structuredContent;
    const text = body.result?.content?.find((c) => c.type === "text")?.text;
    if (!sc && text) { try { sc = JSON.parse(text); } catch { /* handled below */ } }
    if (!sc) throw new SourceError(id, "bad_response", "Catalogue response had no content");
    const next = sc.pagination as { has_next_page?: boolean; cursor?: string } | undefined;
    return { products: Array.isArray(sc.products) ? sc.products : sc.product ? [sc.product] : [], cursor: next?.has_next_page ? next.cursor : undefined };
  }
  const ctx = (m: Market) => ({ address_country: m, currency: MARKETS[m].currency });
  const map = (l: unknown[]) => l.map(mapProduct).filter((p): p is SourceProduct => !!p && p.offers.length > 0);
  const lookup = async (ids: string[], m: Market, signal?: AbortSignal) => {
    const out: SourceProduct[] = [];
    for (let i = 0; i < ids.length; i += 50)
      out.push(...map(await call("lookup_catalog", { ids: ids.slice(i, i + 50), context: ctx(m), filters: { available: false, ships_to: { country: m } } }, signal)));
    return out;
  };

  const detail = async (ext: string, m: Market, selected?: { name: string; label: string }[], signal?: AbortSignal) => {
    const ask = (more: object) => call("get_product", { id: ext, context: ctx(m), filters: { available: true, ships_to: { country: m }, ...more }, ...(selected?.length ? { selected } : {}) }, signal);
    // The plain answer stops at about ten stores from anywhere. Asking again for stores that ship from here finds the
    // local ones it left out, and is the only way this source tells us which those are.
    const [raw, near] = await Promise.all([ask({}), ask({ ships_from: [{ country: m }] }).catch(() => [])]);
    const all = raw.length ? mapProduct(raw[0]) : null, home = near.length ? mapProduct(near[0]) : null;
    if (!all || !home) return all && { ...all, complete: true };
    const local = home.offers.map((o) => ({ ...o, shipsFrom: m })), ids = new Set(local.map((o) => o.externalId));
    return { ...all, offers: [...local, ...all.offers.filter((o) => !ids.has(o.externalId))], complete: true };
  };
  /** Only the stores here, in one request. Enough to tell whether a product is worth a closer look, so it isn't marked complete. */
  const local = async (p: SourceProduct, m: Market, signal?: AbortSignal): Promise<SourceProduct> => {
    const { products } = await page("get_product", { id: p.externalId, context: ctx(m), filters: { available: true, ships_to: { country: m }, ships_from: [{ country: m }] } }, signal, true);
    const home = products.length ? mapProduct(products[0]) : null;
    return home?.offers.length ? { ...home, offers: home.offers.map((o) => ({ ...o, shipsFrom: m })) } : p;
  };
  /** Swaps featured offers for every store's, for the results people will actually look at. */
  const expand = async (list: SourceProduct[], m: Market, signal?: AbortSignal, n = EXPAND, bg = false, chosen = false) =>
    [...(await Promise.all(list.slice(0, n).map((p) => (bg ? local(p, m, signal) : detail(p.externalId, m, chosen ? p.offers[0]?.options : undefined, signal)).then((d) => (d?.offers.length ? d : p), () => p)))), ...list.slice(n)];
  const limit = cfg.token ? 30 : 10; // keyless calls are capped at 10

  return {
    id,
    label: cfg.label ?? "Shopify Catalog",
    configured: () => cfg.enabled && !!cfg.profileUrl,
    async search(input: SearchInput, signal) {
      const price = input.minPrice != null || input.maxPrice != null ? { price: { ...(input.minPrice != null ? { min: input.minPrice } : {}), ...(input.maxPrice != null ? { max: input.maxPrice } : {}) } } : {};
      const only = { ...(input.category ? { categories: [input.category] } : {}), ...(input.attributes?.length ? { attributes: input.attributes } : {}), ...(input.condition === "used" || input.condition === "refurbished" ? { condition: ["secondhand"] } : {}) };
      const one = (filters: object, cursor?: string) => page("search_catalog", {
        ...(input.query ? { query: input.query } : {}),
        ...(input.image ? { like: [{ image: { content_type: input.image.mediaType, data: input.image.base64 } }] } : {}),
        context: ctx(input.market),
        filters: { available: true, ships_to: { country: input.market }, ...price, ...only, ...filters },
        pagination: { limit: Math.min(input.limit ?? limit, limit), ...(cursor ? { cursor } : {}) },
      }, signal, input.background);
      const ask = async (filters: object) => {
        const first = await one(filters), out = [...first.products];
        for (let n = 1, next = first.cursor; next && n < (input.pages ?? 1); n++) {
          const more = await one(filters, next).catch(() => null); // what we already have is worth showing
          if (!more) break;
          out.push(...more.products); next = more.cursor;
        }
        return out;
      };
      // The open search finds the big product groups; the second one finds more stores inside the country.
      const [all, home] = await Promise.all([ask({}), ask({ ships_from: [{ country: input.market }] }).catch(() => [])]);
      const found = [...new Map([...all, ...home].map(mapProduct).filter((p): p is SourceProduct => !!p && p.offers.length > 0).map((p) => [p.externalId, p])).values()];
      return expand(found, input.market, signal, input.expand, input.background, !!input.attributes?.length); // someone who asked for size 12 wants every store's price for size 12
    },
    lookup,
    detail,
    byGtin: async (gtin, m, signal) => {
      // Text search is not a barcode index, so only keep results that state this exact GTIN.
      const hits = map(await call("search_catalog", { query: gtin, context: ctx(m), filters: { available: true, ships_to: { country: m } }, pagination: { limit: 10 } }, signal));
      const norm = (s: string) => s.replace(/\D/g, "").padStart(14, "0");
      return expand(hits.filter((p) => p.offers.some((o) => o.identifiers.some((i) => norm(i.value) === norm(gtin)))), m, signal);
    },
    byUrl: async (link, m, signal) => {
      const u = new URL(link), handle = u.pathname.match(/\/products\/([^/]+)/)?.[1], variant = u.searchParams.get("variant");
      if (!handle) return [];
      const host = (s: string) => s.replace(/^www\./, "").toLowerCase();
      let hit = /^\d{6,}$/.test(variant ?? "") ? (await lookup([`gid://shopify/ProductVariant/${variant}`], m, signal))[0] : undefined;
      // The catalogue has no link lookup, so search the words in the link and accept only that same store page.
      hit ??= map(await call("search_catalog", { query: decodeURIComponent(handle).replace(/[-_]+/g, " "), context: ctx(m), filters: { available: false, ships_to: { country: m } }, pagination: { limit: 10 } }, signal))
        .find((p) => p.offers.some((o) => { const x = new URL(o.url); return host(x.hostname) === host(u.hostname) && x.pathname.includes(`/products/${handle}`); }));
      return hit ? [(await detail(hit.externalId, m, hit.offers[0].options, signal).catch(() => null)) ?? hit] : [];
    },
  };
}

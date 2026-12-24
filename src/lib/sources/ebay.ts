import { toMinor } from "../money";
import { MARKETS, SourceError, type Condition, type Market, type PriceSource, type SourceProduct } from "./types";

/** eBay Browse API. Every listing is its own product: eBay titles are too loose to merge without a GTIN. */
type Amount = { value?: string; currency?: string };
export type EbayItem = {
  itemId?: string; title?: string; price?: Amount; condition?: string; conditionId?: string; epid?: string;
  image?: { imageUrl?: string }; itemWebUrl?: string; itemAffiliateWebUrl?: string; buyingOptions?: string[];
  marketingPrice?: { originalPrice?: Amount };
  shippingOptions?: { shippingCost?: Amount; shippingCostType?: string; minEstimatedDeliveryDate?: string; maxEstimatedDeliveryDate?: string }[];
  seller?: { username?: string; feedbackPercentage?: string; feedbackScore?: number };
  categories?: { categoryName?: string }[];
  itemLocation?: { country?: string };
};

// https://developer.ebay.com condition ids: 1000 new, 1500 open box, 2000-2750 refurbished tiers, 3000+ used
export function ebayCondition(id?: string): Condition {
  const n = Number(id);
  if (!n) return "unknown";
  if (n < 1500) return "new";
  if (n >= 2000 && n <= 2500) return "refurbished";
  return "used";
}

export function mapEbayItem(i: EbayItem, gtin?: string): SourceProduct | null {
  const currency = i.price?.currency;
  const price = currency ? toMinor(i.price?.value ?? "", currency) : null;
  const url = i.itemAffiliateWebUrl ?? i.itemWebUrl;
  if (!i.itemId || !i.title || !currency || !price || !url?.startsWith("https://")) return null;
  if (i.buyingOptions && !i.buyingOptions.includes("FIXED_PRICE")) return null; // a live bid is not a price
  const ship = i.shippingOptions?.find((s) => s.shippingCost?.currency === currency && s.shippingCost.value != null);
  const was = i.marketingPrice?.originalPrice;
  const listPrice = was?.currency === currency ? toMinor(was.value ?? "", currency) : null;
  return {
    externalId: i.itemId, clustered: false, title: i.title, brand: null, model: null,
    category: i.categories?.[0]?.categoryName ?? null, description: null, imageUrl: i.image?.imageUrl ?? null, specs: [], features: [], rating: null,
    offers: [{
      externalId: i.itemId, title: i.title, url, imageUrl: i.image?.imageUrl ?? null,
      retailer: { name: "eBay", domain: "ebay.ca" }, options: [],
      identifiers: gtin ? [{ type: "gtin", value: gtin }] : [],
      condition: ebayCondition(i.conditionId), availability: "in_stock", price,
      listPrice: listPrice && listPrice > price ? listPrice : null,
      shipping: ship ? toMinor(ship.shippingCost!.value!, currency) : null, currency,
      deliveryNote: ship?.maxEstimatedDeliveryDate ? `Estimated by ${ship.maxEstimatedDeliveryDate.slice(0, 10)}` : null,
      shipsFrom: i.itemLocation?.country ?? null,
      sellerRating: i.seller?.feedbackPercentage ? Number(i.seller.feedbackPercentage) : null,
    }],
  };
}

export function ebaySource(cfg: { clientId: string; clientSecret: string; campaignId: string; baseUrl: string }): PriceSource {
  let token: { value: string; exp: number } | null = null;
  async function auth() {
    if (token && token.exp > Date.now() + 60_000) return token.value;
    const res = await fetch(`${cfg.baseUrl}/identity/v1/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => { throw new SourceError("ebay", "unavailable", "eBay sign-in did not respond"); });
    if (!res.ok) throw new SourceError("ebay", "auth", `eBay sign-in failed (${res.status})`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return token.value;
  }
  async function get(path: string, market: Market, signal?: AbortSignal) {
    const res = await fetch(`${cfg.baseUrl}/buy/browse/v1${path}`, {
      headers: {
        authorization: `Bearer ${await auth()}`, "x-ebay-c-marketplace-id": MARKETS[market].ebay,
        "x-ebay-c-enduserctx": [cfg.campaignId && `affiliateCampaignId=${cfg.campaignId}`, `contextualLocation=${encodeURIComponent(`country=${market}`)}`].filter(Boolean).join(","),
      },
      signal: signal ?? AbortSignal.timeout(9000), cache: "no-store",
    }).catch(() => { throw new SourceError("ebay", "unavailable", "eBay did not respond"); });
    if (res.status === 404) return null;
    if (res.status === 429) throw new SourceError("ebay", "rate_limited", "eBay daily limit reached");
    if (!res.ok) throw new SourceError("ebay", res.status === 401 ? "auth" : "unavailable", `eBay returned ${res.status}`);
    return res.json();
  }
  const search = async (params: Record<string, string>, market: Market, gtin?: string, signal?: AbortSignal) => {
    const r = (await get(`/item_summary/search?${new URLSearchParams(params)}`, market, signal)) as { itemSummaries?: EbayItem[] } | null;
    return (r?.itemSummaries ?? []).map((i) => mapEbayItem(i, gtin)).filter((p): p is SourceProduct => !!p);
  };
  return {
    id: "ebay", label: "eBay",
    configured: () => !!cfg.clientId && !!cfg.clientSecret,
    search: (i, signal) => {
      if (!i.query) return Promise.resolve([]);
      const c = MARKETS[i.market].currency;
      const f = [`buyingOptions:{FIXED_PRICE}`, `deliveryCountry:${i.market}`];
      if (i.minPrice != null || i.maxPrice != null) f.push(`price:[${i.minPrice != null ? i.minPrice / 100 : ""}..${i.maxPrice != null ? i.maxPrice / 100 : ""}]`, `priceCurrency:${c}`);
      return search({ q: i.query.slice(0, 100), limit: String(Math.min(i.limit ?? 20, 50)), filter: f.join(",") }, i.market, undefined, signal);
    },
    byGtin: (g, m, signal) => search({ gtin: g, limit: "20", filter: `buyingOptions:{FIXED_PRICE},deliveryCountry:${m}` }, m, g, signal),
    lookup: async (ids, m, signal) => {
      const out: SourceProduct[] = [];
      for (const id of ids.slice(0, 20)) {
        const it = (await get(`/item/${encodeURIComponent(id)}`, m, signal)) as EbayItem | null;
        const p = it && mapEbayItem(it);
        if (p) out.push(p);
      }
      return out;
    },
  };
}

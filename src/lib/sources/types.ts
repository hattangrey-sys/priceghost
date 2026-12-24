export type Market = "CA" | "US";
export const MARKETS: Record<Market, { currency: string; label: string; ebay: string }> = {
  CA: { currency: "CAD", label: "Canada", ebay: "EBAY_CA" },
  US: { currency: "USD", label: "United States", ebay: "EBAY_US" },
};

export type Condition = "new" | "refurbished" | "used" | "unknown";
export type Availability = "in_stock" | "out_of_stock" | "preorder" | "backorder" | "unknown";

/** One retailer's offer, normalised. Money is integer minor units. */
export type SourceOffer = {
  externalId: string;
  title: string;
  url: string;
  imageUrl: string | null;
  retailer: { name: string; domain: string };
  options: { name: string; label: string }[];
  identifiers: { type: "gtin" | "mpn"; value: string }[];
  condition: Condition;
  availability: Availability;
  price: number;
  listPrice: number | null;
  /** null = the source did not say. Never assume free. */
  shipping: number | null;
  currency: string;
  deliveryNote: string | null;
  sellerRating: number | null;
};

/** A product as a source describes it, with whatever offers came attached. */
export type SourceProduct = {
  externalId: string;
  /** True when the source itself groups several sellers under one product id. */
  clustered: boolean;
  title: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  description: string | null;
  imageUrl: string | null;
  specs: { name: string; value: string }[];
  features: string[];
  rating: { value: number; count: number } | null;
  offers: SourceOffer[];
};

export type SearchInput = {
  query: string;
  market: Market;
  minPrice?: number;
  maxPrice?: number;
  image?: { mediaType: string; base64: string };
  limit?: number;
};

export interface PriceSource {
  id: string;
  label: string;
  configured(): boolean;
  search?(input: SearchInput, signal?: AbortSignal): Promise<SourceProduct[]>;
  /** Refresh known records by the ids this source returned earlier. */
  lookup?(externalIds: string[], market: Market, signal?: AbortSignal): Promise<SourceProduct[]>;
  byGtin?(gtin: string, market: Market, signal?: AbortSignal): Promise<SourceProduct[]>;
  byUrl?(url: string, market: Market, signal?: AbortSignal): Promise<SourceProduct[]>;
}

export class SourceError extends Error {
  constructor(public source: string, public kind: "rate_limited" | "unavailable" | "bad_response" | "auth", message: string) {
    super(message);
    this.name = "SourceError";
  }
}

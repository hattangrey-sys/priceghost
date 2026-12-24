/**
 * What each source's terms let us do with its data. Enforced in code, not left to memory:
 *  - priceTtlMinutes: how long a price may be kept and shown before it must be re-fetched or dropped
 *  - metaTtlHours:    same for titles, descriptions, images
 *  - history:         whether prices may be retained as Ghost History
 *  - ai:              whether listing data may be passed to a language model at request time
 *
 * See docs/DATA_SOURCES.md for where each value came from and which ones are
 * cautious defaults awaiting written confirmation.
 */
export type SourcePolicy = { priceTtlMinutes: number; metaTtlHours: number; history: boolean; ai: boolean };

const STRICT: SourcePolicy = { priceTtlMinutes: 10, metaTtlHours: 24, history: false, ai: false };

const POLICIES: Record<string, SourcePolicy> = {
  // Shopify "About Catalogs" guidelines: price/availability 10 min, metadata 24 h,
  // no standing product database without consent. Built for use by agents.
  shopify: { priceTtlMinutes: 10, metaTtlHours: 24, history: false, ai: true },
  // eBay restricts feeding some API data to third-party generative AI. Cautious default.
  ebay: STRICT,
  upcitemdb: { ...STRICT, ai: true },
  fixture: { priceTtlMinutes: 10, metaTtlHours: 24, history: true, ai: true },
};

export function policyFor(source: string, historyConsent: string[] = []): SourcePolicy {
  // Affiliate feeds are refreshed daily by contract; rights are set per feed.
  const base = POLICIES[source] ?? (source.startsWith("feed:") ? { priceTtlMinutes: 26 * 60, metaTtlHours: 48, history: false, ai: true } : STRICT);
  return historyConsent.includes(source) ? { ...base, history: true } : base;
}

export type Freshness = "current" | "stale" | "unavailable";

export function freshness(source: string, verifiedAt: Date, price: number | null, now = Date.now()): Freshness {
  if (price == null) return "unavailable";
  const age = (now - verifiedAt.getTime()) / 60_000;
  return age <= policyFor(source).priceTtlMinutes ? "current" : "stale";
}

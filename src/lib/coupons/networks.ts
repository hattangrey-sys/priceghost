import "server-only";
import { env } from "../env";
import { shopHost } from "../sources/store";
import type { Market } from "../sources/types";
import { fingerprint, readOffer, restrictionsIn, type ParsedOffer } from "./parse";

/**
 * Coupon feeds that affiliate networks give their approved publishers. They only list merchants who have accepted the
 * account, and only the offers those merchants enter, so none of them holds every coupon. Off until keys are set.
 *   Impact: integrations.impact.com/partner-api-reference
 *   Awin:   help.awin.com/apidocs/promotions
 */
export type NetworkOffer = ParsedOffer & { domain: string; shop: string };
export type Network = { id: "impact" | "awin"; label: string; ready: () => boolean; fetch: (market: Market) => Promise<NetworkOffer[]> };

const hostOf = (u: unknown) => { try { return shopHost(new URL(String(u)).hostname.replace(/^www\./, "")); } catch { return null; } };
const date = (v: unknown) => { const d = new Date(String(v ?? "")); return v && !Number.isNaN(d.getTime()) ? d : null; };
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return n > 0 ? n : null; };
async function json(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`); // never the full address: Awin puts the token in it
  return (await r.json()) as Record<string, unknown>;
}

type Row = Record<string, unknown>;
export function mapImpactDeal(d: Row, shop: { domain: string; name: string }): NetworkOffer | null {
  if (d.State && d.State !== "ACTIVE" && d.State !== "FUTUREDATE") return null;
  const title = String(d.Name ?? "").slice(0, 200), words = `${title}. ${String(d.Description ?? "")}`.slice(0, 1200), code = String(d.DefaultPromoCode ?? "").trim() || null;
  if (!title) return null;
  const pct = num(d.DiscountPercent), amount = num(d.DiscountAmount), free = d.Type === "FREE_SHIPPING", read = readOffer(words);
  const restrictions = restrictionsIn(words), min = num(d.MinimumPurchaseAmount);
  if (min) restrictions.splice(0, restrictions.length, { kind: "min_spend", text: `Minimum order of $${min}`, amount: Math.round(min * 100) }, ...restrictions.filter((r) => r.kind !== "min_spend"));
  if (d.Scope && d.Scope !== "ENTIRE_STORE" && !restrictions.some((r) => r.kind === "only")) restrictions.push({ kind: "only", text: d.Scope === "CATEGORY" ? "Only on certain categories" : "Only on certain products" });
  // A range or "up to" isn't a figure anyone can count on.
  const vague = d.DiscountType === "PERCENT_RANGE" || d.DiscountType === "PERCENT_MAXIMUM";
  return {
    domain: shop.domain, shop: shop.name, externalId: String(d.Id ?? fingerprint(words)), code, title, sourceText: words, url: null, restrictions,
    kind: free ? "free_shipping" : d.Type === "REBATE" ? "rebate" : d.Type === "BOGO" || d.Type === "GIFT_WITH_PURCHASE" ? "bundle" : read?.kind ?? (code ? (amount ? "fixed" : "percentage") : "automatic"),
    valueType: free ? "free_shipping" : vague ? "unknown" : pct ? "percent" : amount ? "fixed" : "unknown", value: free || vague ? null : pct ?? (amount ? Math.round(amount * 100) : null),
    startsAt: date(d.StartDate), endsAt: date(d.EndDate),
  };
}
export function mapAwinPromotion(p: Row): NetworkOffer | null {
  const adv = (p.advertiser ?? {}) as Row, domain = hostOf(p.url), title = String(p.title ?? "").slice(0, 200);
  if (!domain || !title) return null;
  const words = [title, p.description, p.terms].filter(Boolean).join(". ").slice(0, 1200), code = String(((p.voucher ?? {}) as Row).code ?? "").trim() || null, read = readOffer(words);
  return {
    domain, shop: String(adv.name ?? domain).slice(0, 80), externalId: String(p.promotionId ?? fingerprint(words)), code, title, sourceText: words, url: null, restrictions: restrictionsIn(words),
    kind: read?.kind ?? (code ? "percentage" : "automatic"), valueType: read?.valueType ?? "unknown", value: read?.value ?? null, startsAt: date(p.startDate), endsAt: date(p.endDate),
  };
}

export const NETWORKS: Network[] = [
  { id: "impact", label: "Impact", ready: () => !!(env.impact.sid && env.impact.token), async fetch() {
    const base = `https://api.impact.com/Mediapartners/${encodeURIComponent(env.impact.sid)}`, init = { headers: { accept: "application/json", authorization: `Basic ${Buffer.from(`${env.impact.sid}:${env.impact.token}`).toString("base64")}` } };
    const campaigns = ((await json(`${base}/Campaigns?PageSize=100`, init)).Campaigns ?? []) as Row[], out: NetworkOffer[] = [];
    for (const c of campaigns) {
      const domain = hostOf(c.AdvertiserUrl) ?? hostOf(c.CampaignUrl);
      if (!domain || !c.CampaignId) continue;
      const deals = ((await json(`${base}/Campaigns/${encodeURIComponent(String(c.CampaignId))}/Deals`, init)).Deals ?? []) as Row[];
      for (const d of deals) { const o = mapImpactDeal(d, { domain, name: String(c.AdvertiserName ?? c.CampaignName ?? domain).slice(0, 80) }); if (o) out.push(o); }
    }
    return out;
  } },
  { id: "awin", label: "Awin", ready: () => !!(env.awin.publisherId && env.awin.token), async fetch(market) {
    const out: NetworkOffer[] = [];
    for (let page = 1; page <= 10; page++) {
      const r = await json(`https://api.awin.com/publisher/${encodeURIComponent(env.awin.publisherId)}/promotions?accessToken=${encodeURIComponent(env.awin.token)}`, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ filters: { membership: "joined", regionCodes: [market], status: "active", type: "all" }, pagination: { page, pageSize: 200 } }),
      });
      const rows = (r.data ?? []) as Row[];
      out.push(...rows.map(mapAwinPromotion).filter((x): x is NetworkOffer => !!x));
      if (rows.length < 200) break;
    }
    return out;
  } },
];

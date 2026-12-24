import type { RiskClass } from "@/db/schema";
import type { Market } from "../sources/types";

/**
 * Retailer Trust Score, 0 to 100, kept apart from the Ghost Score. It answers "is this shop who it says it is, and
 * will I get help if something goes wrong?", using facts anyone can check. It is not a finding about any shop.
 */
export type SellerEvidence = {
  market: Market; domain: string;
  /** Sells through a marketplace such as eBay, so the address belongs to the marketplace. */
  marketplace: boolean;
  /** Came through an affiliate network that approves its merchants. */
  networkMerchant: boolean;
  policies: string[];
  shipsHome: boolean;
  /** Walk-in stores the shop's own system lists, in the shopper's country and elsewhere. */
  homeStores: number; homeCity: string | null; abroadStores: number; locationsChecked: boolean;
  registered: Date | null; domainChecked: boolean;
  /** Different products it listed far below everyone else in the past 90 days. */
  lowballed: number;
  sellerRating: number | null;
  /** Separate people who reported it recently. */
  reports: number;
  now?: number;
};
export type Assessment = { score: number; risk: RiskClass; reasons: { text: string; points: number }[] };
export const RISK_LABEL: Record<RiskClass, string> = { verified: "Verified retailer", established: "Established marketplace seller", incomplete: "Seller information incomplete", elevated: "Elevated seller risk", counterfeit: "Potential counterfeit concern" };
export const TRUST_RULES = { start: 40, verified: 75, recommend: 60, elevated: 40 } as const;
const COUNTRY = { CA: "Canada", US: "the United States" } as const;

export function assessSeller(e: SellerEvidence): Assessment {
  const reasons: Assessment["reasons"] = [], add = (points: number, text: string) => { reasons.push({ points, text }); };
  const years = e.registered ? ((e.now ?? Date.now()) - e.registered.getTime()) / (365.25 * 864e5) : null;
  const home = e.market === "CA" && e.domain.endsWith(".ca");

  if (e.homeStores > 0) add(25, `Has ${e.homeStores === 1 ? "a store" : `${e.homeStores} stores`} you can visit in ${COUNTRY[e.market]}${e.homeCity ? `, including ${e.homeCity}` : ""}`);
  else if (e.locationsChecked && !e.marketplace) add(0, `Its system lists no walk-in store in ${COUNTRY[e.market]}`);
  if (home) add(10, "Uses a .ca address, which needs a connection to Canada");
  if (e.shipsHome) add(5, `Ships from ${COUNTRY[e.market]}`);
  if (years != null) {
    const y = Math.floor(years), since = `Its web address dates from ${e.registered!.getUTCFullYear()}`;
    if (y >= 5) add(20, since); else if (y >= 2) add(12, since); else if (y >= 1) add(4, since);
    else add(years < 0.25 ? -25 : -10, `Its web address is only ${Math.max(1, Math.round(years * 12))} ${Math.round(years * 12) <= 1 ? "month" : "months"} old`);
  } else if (!e.marketplace) add(0, "We couldn't find out how old its web address is");
  const has = ["refund", "shipping", "contact", "terms"].filter((p) => e.policies.includes(p));
  if (has.length) add(Math.min(10, has.length * 3), `Publishes its ${has.join(", ").replace(/, ([^,]*)$/, " and $1")} ${has.length === 1 ? "page" : "pages"}`);
  if (e.networkMerchant) add(25, "Approved as a merchant by an affiliate network");
  if (e.sellerRating != null) {
    const r = `${e.sellerRating.toFixed(1)}% positive ratings on the marketplace`;
    if (e.sellerRating >= 98) add(30, r); else if (e.sellerRating >= 95) add(12, r); else add(-25, `Only ${r}`);
  }
  if (e.lowballed >= 2) add(-40, `Listed ${e.lowballed} different products far below what they normally sell for in the past 90 days`);
  else if (e.lowballed === 1) add(-10, "Listed one other product far below what it normally sells for recently");
  if (e.reports >= 3) add(-15, `${e.reports} shoppers reported it recently. We haven't confirmed why`);

  const score = Math.min(100, Math.max(0, TRUST_RULES.start + reasons.reduce((s, r) => s + r.points, 0)));
  const anchored = e.homeStores > 0 || (years != null && years >= 5) || e.networkMerchant;
  // A low price alone is never enough. It takes repeated far-too-low prices and nothing to show who the seller is.
  const risk: RiskClass = e.lowballed >= 2 && !e.homeStores && (years == null || years < 2) && !e.networkMerchant ? "counterfeit"
    : score < TRUST_RULES.elevated || e.lowballed >= 2 || (e.sellerRating != null && e.sellerRating < 95) ? "elevated"
    : e.marketplace ? (e.sellerRating != null && e.sellerRating >= 98 ? "established" : "incomplete")
    : score >= TRUST_RULES.verified && anchored ? "verified" : "incomplete";
  return { score, risk, reasons: reasons.sort((a, b) => b.points - a.points) };
}

/* ── Where an order comes from ── */
export type Origin = "domestic" | "international" | "unknown";
/** Two-letter endings that shops everywhere use as if they were ".com". They say nothing about a country. */
const OPEN = new Set(["co", "io", "me", "tv", "ai", "cc", "gg", "sh", "fm", "la", "ly", "to", "vc", "ws", "so"]);
export function originOf(e: { market: Market; shipsFrom: string | null; domain: string; homeStores: number; abroadStores: number }): Origin {
  const tld = e.domain.split(".").pop() ?? "", own = e.market === "CA" ? "ca" : "us";
  if (e.shipsFrom) return e.shipsFrom === e.market ? "domestic" : "international";
  if (tld === own || e.homeStores > 0) return "domestic";
  if (e.abroadStores > 0 || (tld.length === 2 && !OPEN.has(tld))) return "international";
  return "unknown";
}

/** Words in a listing that say it isn't the maker's own product. */
const COPY = /\b(replica|knock[- ]?off|dupe|counterfeit|1:1|aaa\+?\s+quality|unbranded|generic (?:version|brand)|inspired by|compatible with lego|alternative to|réplique)\b/i;
export const copyWords = (title: string) => title.match(COPY)?.[0].toLowerCase() ?? null;

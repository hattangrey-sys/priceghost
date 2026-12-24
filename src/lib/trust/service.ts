import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema as t } from "@/db";
import type { TrustRecord } from "@/db/schema";
import { mapLimit } from "../catalog/ingest";
import { domainRegistered, storeLocations, StoreError } from "../sources/store";
import type { Market } from "../sources/types";
import { assessSeller, originOf, type Assessment, type Origin } from "./assess";

const FRESH_DAYS = 7, RETRY_HOURS = 6;
type Retailer = typeof t.retailers.$inferSelect;

/** Whether this kind of source leads to a shop with its own cart and assistant we can ask. */
export const hasStoreEndpoint = (source: string) => source === "shopify" || source === "fixture";

/** Remembers that a shop can't be asked right now, so a refusal is respected instead of retried. */
export async function restStore(retailerId: string, e: unknown) {
  const s = e instanceof StoreError ? e : new StoreError("down", "Didn't answer");
  const minutes = s.kind === "blocked" || s.kind === "unsupported" ? 24 * 60 : s.kind === "busy" ? Math.max(1, s.retryAfterSec / 60) : 10;
  await db.update(t.retailers).set({ storeDownUntil: new Date(Date.now() + minutes * 60_000), storeDownReason: s.message }).where(eq(t.retailers.id, retailerId));
}
export const storeResting = (r: Pick<Retailer, "storeDownUntil">) => !!r.storeDownUntil && r.storeDownUntil.getTime() > Date.now();

/** Looks up sellers we have no recent facts about. Only facts are saved; the score is worked out when it's needed. */
export async function checkSellers(ids: string[], opts: { force?: boolean } = {}): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const rows = await db.select().from(t.retailers).where(inArray(t.retailers.id, unique));
  const src = await db.selectDistinct({ id: t.listings.retailerId, s: t.listings.source }).from(t.listings).where(inArray(t.listings.retailerId, unique));
  await mapLimit(rows, 6, async (r) => {
    const mine = src.filter((x) => x.id === r.id).map((x) => x.s), age = r.trustCheckedAt ? Date.now() - r.trustCheckedAt.getTime() : Infinity;
    if (mine.length && mine.every((s) => s === "ebay")) return; // the address belongs to the marketplace, so it says nothing about the seller
    const old = r.trust ?? { stores: {}, registered: null, locationsChecked: false, domainChecked: false };
    if (!opts.force && age < (old.locationsChecked && old.domainChecked ? FRESH_DAYS * 24 : RETRY_HOURS) * 3600e3) return;
    const [places, since] = await Promise.all([
      mine.some(hasStoreEndpoint) && !storeResting(r) ? storeLocations(r.host ?? r.domain).catch(async (e) => { await restStore(r.id, e); return null; }) : null,
      domainRegistered(r.domain).catch(() => undefined),
    ]);
    const stores: TrustRecord["stores"] = {};
    for (const p of places ?? []) stores[p.country] = { n: (stores[p.country]?.n ?? 0) + 1, city: stores[p.country]?.city ?? p.city };
    const trust: TrustRecord = { ...old, ...(places ? { stores, locationsChecked: true } : {}), ...(since !== undefined ? { registered: since?.toISOString() ?? null, domainChecked: true } : {}) };
    await db.update(t.retailers).set({ trust, trustCheckedAt: new Date() }).where(eq(t.retailers.id, r.id));
  });
}

export type SellerView = Assessment & { origin: Origin; checked: boolean };
/** Turns saved facts plus what this listing says into a score for one market. */
export function viewSeller(r: Pick<Retailer, "domain" | "policies" | "trust">, l: { source: string; market: Market; shipsFrom: string | null; sellerRating: number | null; lowballed: number; reports: number }): SellerView {
  const k = r.trust, near = k?.stores[l.market], abroad = Object.entries(k?.stores ?? {}).filter(([c]) => c !== l.market).reduce((n, [, v]) => n + v.n, 0), marketplace = l.source === "ebay";
  const origin = marketplace ? (l.shipsFrom ? (l.shipsFrom === l.market ? "domestic" : "international") : "unknown") : originOf({ market: l.market, shipsFrom: l.shipsFrom, domain: r.domain, homeStores: near?.n ?? 0, abroadStores: abroad });
  const a = assessSeller({
    market: l.market, domain: r.domain, marketplace, networkMerchant: l.source.startsWith("feed:"), policies: r.policies, shipsHome: l.shipsFrom === l.market,
    homeStores: near?.n ?? 0, homeCity: near?.city ?? null, abroadStores: abroad, locationsChecked: !!k?.locationsChecked,
    registered: k?.registered ? new Date(k.registered) : null, domainChecked: !!k?.domainChecked, lowballed: l.lowballed, sellerRating: marketplace ? l.sellerRating : null, reports: l.reports,
  });
  return { ...a, origin, checked: marketplace || !!k };
}

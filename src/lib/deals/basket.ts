import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { mapLimit } from "../catalog/ingest";
import { basketKey, optimize, type KnownBasket, type ListItem, type Optimized, type Plan } from "../intel/lists";
import type { Region } from "../pricing";
import { rateLimit } from "../ratelimit";
import { priceCart } from "../sources/store";
import type { Market } from "../sources/types";
import { hasStoreEndpoint, restStore, storeResting } from "../trust/service";

const FRESH = 9 * 60_000, remembered = new Map<string, { at: number; v: KnownBasket }>();

/**
 * Works out the cheapest way to buy a list, then puts those exact baskets into the stores' own carts. Delivery often turns
 * free above an amount, which no single product's price can tell us, so the answer can change once the carts have replied.
 */
export async function planList(items: ListItem[], market: Market, region: Region, assumedShipping: number): Promise<Optimized> {
  const known = new Map<string, KnownBasket>(), asked = new Set<string>();
  let r = optimize(items, { assumedShipping, known });
  for (let round = 0; round < 3; round++) {
    const next = [r.best, r.fewestStores].filter((p): p is Plan => !!p).flatMap((p) => p.stores).filter((s) => !asked.has(basketKey(s.store, s.items)) && asked.add(basketKey(s.store, s.items))).slice(0, 6);
    if (!next.length) break;
    const got = await mapLimit(next, 6, (s) => ask(s, market, region));
    next.forEach((s, i) => { if (got[i]) known.set(basketKey(s.store, s.items), got[i]!); });
    if (!got.some(Boolean)) break;
    r = optimize(items, { assumedShipping, known });
  }
  return r;
}

async function ask(s: Plan["stores"][number], market: Market, region: Region): Promise<KnownBasket | null> {
  const key = `${region.code}|${basketKey(s.store, s.items)}`, hit = remembered.get(key);
  if (hit && Date.now() - hit.at < FRESH) return hit.v;
  const rows = await db.select({ l: t.listings, shop: t.retailers }).from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId)).where(inArray(t.listings.id, s.items.map((i) => i.listingId)));
  const shop = rows[0]?.shop;
  if (!shop || rows.length !== s.items.length || !rows.every((r) => hasStoreEndpoint(r.l.source)) || storeResting(shop) || !(await rateLimit(`store:${shop.domain}`, 40, 60)).ok) return null;
  try {
    const a = await priceCart(shop.host ?? shop.domain, { market, currency: rows[0].l.currency, region, lines: s.items.map((i) => ({ variantId: rows.find((r) => r.l.id === i.listingId)!.l.externalId, quantity: i.quantity })) });
    if (a.currency && a.currency !== rows[0].l.currency) return null;
    const v: KnownBasket = a.lines < s.items.length ? { gone: true } : { subtotal: a.subtotal, discount: a.automatic.reduce((n, d) => n + d.amount, 0), shipping: a.shipping?.amount ?? null };
    if (remembered.size > 500) remembered.clear();
    remembered.set(key, { at: Date.now(), v });
    return v;
  } catch (e) { await restStore(shop.id, e); return null; }
}

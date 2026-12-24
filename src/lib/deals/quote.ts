import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { mapLimit } from "../catalog/ingest";
import type { Offer } from "../catalog/service";
import type { Region } from "../pricing";
import { rateLimit } from "../ratelimit";
import { freshness } from "../sources/policy";
import { priceCart, StoreError, type CartAnswer } from "../sources/store";
import type { Market } from "../sources/types";
import { hasStoreEndpoint, restStore, storeResting } from "../trust/service";

export type Shop = Pick<typeof t.retailers.$inferSelect, "id" | "domain" | "host" | "storeDownUntil">;
type Listing = Pick<typeof t.listings.$inferSelect, "id" | "externalId" | "source" | "currency" | "verifiedAt">;

/** Opens a cart at one store, reads it and closes it. Null when the store can't or won't answer right now. */
export async function askCart(shop: Shop, l: Listing, market: Market, region: Region, codes: string[] = []): Promise<CartAnswer | null> {
  if (!hasStoreEndpoint(l.source) || storeResting(shop)) return null;
  if (!(await rateLimit(`store:${shop.domain}`, 40, 60)).ok) return null;
  try {
    const a = await priceCart(shop.host ?? shop.domain, { variantId: l.externalId, market, currency: l.currency, region, codes });
    // Some stores only charge in their own currency. That isn't the price we'd be showing.
    if (a.inStock && a.currency && a.currency !== l.currency) throw new StoreError("unsupported", `Charges in ${a.currency}`);
    return a;
  } catch (e) { await restStore(shop.id, e); return null; }
}

/** Checks price, stock and delivery in each store's cart, unless we did in the last few minutes. Returns how many it asked. */
export async function quoteOffers(offers: Offer[], market: Market, region: Region, opts: { force?: boolean } = {}): Promise<number> {
  const ids = offers.filter((o) => hasStoreEndpoint(o.source)).map((o) => o.id);
  if (!ids.length) return 0;
  const rows = await db.select({ l: t.listings, shop: t.retailers, q: t.cartQuotes }).from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId))
    .leftJoin(t.cartQuotes, and(eq(t.cartQuotes.listingId, t.listings.id), eq(t.cartQuotes.region, region.code))).where(inArray(t.listings.id, ids));
  let asked = 0;
  await mapLimit(rows, 8, async ({ l, shop, q }) => {
    if (!opts.force && q && freshness(l.source, q.checkedAt, 1) === "current") return;
    const a = await askCart(shop, l, market, region);
    asked++;
    const v = !a ? { status: "unavailable" as const, subtotal: null, automatic: null, automaticTitles: [], shipping: null, shippingTitle: null, detail: "The store's cart didn't answer" }
      : !a.inStock ? { status: "out_of_stock" as const, subtotal: null, automatic: null, automaticTitles: [], shipping: null, shippingTitle: null, detail: a.messages[0]?.content ?? "Not in the cart" }
      : { status: "ok" as const, subtotal: a.subtotal, automatic: a.automatic.reduce((n, d) => n + d.amount, 0), automaticTitles: a.automatic.map((d) => d.title), shipping: a.shipping?.amount ?? null, shippingTitle: a.shipping?.title.slice(0, 80) ?? null, detail: null };
    const row = { listingId: l.id, region: region.code, ...v, checkedAt: new Date() };
    await db.insert(t.cartQuotes).values(row).onConflictDoUpdate({ target: [t.cartQuotes.listingId, t.cartQuotes.region], set: row });
  });
  return asked;
}

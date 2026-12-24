import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { policy } from "../sources/registry";
import { MARKETS, type Market, type SourceOffer, type SourceProduct } from "../sources/types";
import { conflict, normalizeGtin, variantKey, variantLabel } from "./match";
import { categoryOf } from "./query";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Runs `fn` over items with bounded parallelism, keeping order. */
export async function mapLimit<A, B>(items: A[], limit: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out = new Array<B>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** Saves what a source returned and gives back our product ids, in the same order. */
export async function ingest(source: string, market: Market, list: SourceProduct[]): Promise<string[]> {
  const currency = MARKETS[market].currency;
  const usable = list
    .map((p) => ({ ...p, offers: p.offers.filter((o) => o.currency === currency && o.price > 0) }))
    .filter((p) => p.offers.length > 0);
  if (!usable.length) return [];

  const shops = new Map<string, string>();
  for (const p of usable) for (const o of p.offers) shops.set(o.retailer.domain, o.retailer.name);
  const domains = [...shops.keys()].sort();
  await db.insert(t.retailers).values(domains.map((d) => ({ domain: d, name: shops.get(d)!.slice(0, 80) }))).onConflictDoNothing();
  const retailerId = new Map((await db.select().from(t.retailers).where(inArray(t.retailers.domain, domains))).map((r) => [r.domain, r.id]));

  const ids = await mapLimit(usable, 5, (p) => db.transaction((tx) => saveProduct(tx, source, market, p, retailerId)));
  return [...new Set(ids)];
}

async function saveProduct(tx: Tx, source: string, market: Market, p: SourceProduct, retailerId: Map<string, string>): Promise<string> {
  // Two requests can discover the same product at once; the lock stops them creating it twice.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${source}:${p.externalId}`}, 0))`);
  const now = new Date();
  const [known] = await tx.select({ id: t.productSources.productId }).from(t.productSources)
    .where(and(eq(t.productSources.source, source), eq(t.productSources.externalId, p.externalId)));
  let productId = known?.id;
  let joinedVariant: string | undefined;

  if (!productId && !p.clustered) {
    const hit = await findByIdentifier(tx, p.offers[0], p.title);
    if (hit) { productId = hit.productId; joinedVariant = hit.variantId; }
  }
  const meta = {
    title: p.title.slice(0, 300), brand: p.brand, model: p.model,
    category: categoryOf(`${p.title} ${p.category ?? ""}`) ?? null,
    description: p.description, imageUrl: p.imageUrl, specs: p.specs, features: p.features,
    ratingValue: p.rating?.value ?? null, ratingCount: p.rating?.count ?? null, updatedAt: now,
  };
  if (!productId) {
    const [row] = await tx.insert(t.products).values(meta).returning({ id: t.products.id });
    productId = row.id;
  } else if (!joinedVariant) {
    await tx.update(t.products).set(meta).where(eq(t.products.id, productId));
  }
  if (!known) await tx.insert(t.productSources).values({ source, externalId: p.externalId, productId }).onConflictDoNothing();

  // Variants
  const groups = new Map<string, SourceOffer[]>();
  for (const o of p.offers) { const k = variantKey(o.options); groups.set(k, [...(groups.get(k) ?? []), o]); }
  const variantId = new Map<string, string>();
  if (joinedVariant) for (const k of groups.keys()) variantId.set(k, joinedVariant);
  else {
    const rows = await tx.insert(t.productVariants)
      .values([...groups].map(([key, os]) => ({ productId: productId!, key, label: variantLabel(os[0].options), options: os[0].options })))
      .onConflictDoUpdate({ target: [t.productVariants.productId, t.productVariants.key], set: { key: sql`excluded.key` } })
      .returning({ id: t.productVariants.id, key: t.productVariants.key });
    for (const r of rows) variantId.set(r.key, r.id);
  }

  const hasOptions = [...groups.keys()].some((k) => k !== "default");
  const values = new Map<string, typeof t.listings.$inferInsert>();
  for (const [key, os] of groups) for (const o of os) {
    const clash = conflict(p.title, o.title);
    const vague = hasOptions && key === "default";
    const matchType = clash || vague ? "similar" as const : "exact" as const;
    values.set(o.externalId, {
      source, externalId: o.externalId, market, variantId: variantId.get(key)!, retailerId: retailerId.get(o.retailer.domain)!,
      title: o.title.slice(0, 300), url: o.url, imageUrl: o.imageUrl, condition: o.condition, availability: o.availability,
      price: o.price, listPrice: o.listPrice, shipping: o.shipping, currency: o.currency, deliveryNote: o.deliveryNote, sellerRating: o.sellerRating,
      matchType, matchConfidence: clash ? 0.3 : vague ? 0.5 : o.identifiers.some((i) => i.type === "gtin") ? 1 : 0.9, verifiedAt: now,
    });
  }
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await tx.insert(t.listings).values([...values.values()]).onConflictDoUpdate({
    target: [t.listings.source, t.listings.externalId, t.listings.market],
    set: {
      variantId: ex("variant_id"), retailerId: ex("retailer_id"), title: ex("title"), url: ex("url"), imageUrl: ex("image_url"), condition: ex("condition"), availability: ex("availability"),
      price: ex("price"), listPrice: ex("list_price"), shipping: ex("shipping"), currency: ex("currency"), deliveryNote: ex("delivery_note"), sellerRating: ex("seller_rating"),
      matchType: ex("match_type"), matchConfidence: ex("match_confidence"), verifiedAt: ex("verified_at"),
    },
  });

  const idents = new Map<string, { type: string; value: string; variantId: string }>();
  for (const [key, os] of groups) for (const o of os) for (const i of o.identifiers) {
    const value = i.type === "gtin" ? normalizeGtin(i.value) : i.value.toLowerCase().replace(/\s+/g, "");
    if (value) idents.set(`${i.type}:${value}`, { type: i.type, value, variantId: variantId.get(key)! });
  }
  if (idents.size) await tx.insert(t.productIdentifiers).values([...idents.values()]).onConflictDoNothing();

  if (policy(source).history) {
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    for (const v of values.values()) {
      if (v.matchType !== "exact") continue;
      await tx.execute(sql`
        insert into price_observations (variant_id, retailer_id, source, market, condition, price, list_price, currency, in_stock, observed_at)
        select ${v.variantId}, ${v.retailerId}, ${source}, ${market}, ${v.condition}, ${v.price}, ${v.listPrice}, ${v.currency}, ${v.availability !== "out_of_stock"}, ${now.toISOString()}::timestamptz
        where not exists (
          select 1 from price_observations where variant_id = ${v.variantId} and retailer_id = ${v.retailerId} and market = ${market}
            and condition = ${v.condition} and price = ${v.price} and in_stock = ${v.availability !== "out_of_stock"} and observed_at >= ${day.toISOString()}::timestamptz)`);
    }
  }
  return productId;
}

/** Joins a lone listing to a product we already know, only on a shared barcode or brand + part number. */
async function findByIdentifier(tx: Tx, o: SourceOffer, title: string) {
  for (const type of ["gtin", "mpn"] as const) {
    const vals = o.identifiers.filter((i) => i.type === type).map((i) => (type === "gtin" ? normalizeGtin(i.value) : i.value.toLowerCase().replace(/\s+/g, ""))).filter((v): v is string => !!v);
    if (!vals.length) continue;
    const [hit] = await tx.select({ variantId: t.productVariants.id, productId: t.products.id, title: t.products.title })
      .from(t.productIdentifiers).innerJoin(t.productVariants, eq(t.productVariants.id, t.productIdentifiers.variantId))
      .innerJoin(t.products, eq(t.products.id, t.productVariants.productId))
      .where(and(eq(t.productIdentifiers.type, type), inArray(t.productIdentifiers.value, vals)));
    // Sellers mistype barcodes, so a title that plainly disagrees wins.
    if (hit && !conflict(hit.title, title)) return hit;
  }
  return null;
}

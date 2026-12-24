import "server-only";
import { floorPrice } from "./floor";
import { makerFloor } from "../trust/makers";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { policy } from "../sources/registry";
import { MARKETS, type Market, type SourceOffer, type SourceProduct } from "../sources/types";
import { colourClash, brandFrom, conflict, normalizeGtin, partKey, variantKey, variantLabel } from "./match";
import { findRegular, setAside } from "../intel/verify";
import { copyWords } from "../trust/assess";
import { departmentOf } from "./departments";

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

/** One kind of placeholder is $0.01, which `floorPrice` catches. The other is a wall of one digit, like $777,777. */
const placeholder = (cents: number) => cents >= 5_000_000 && /^(\d)\1+$/.test(String(Math.floor(cents / 100)));

/** Saves what a source returned and gives back our product ids, in the same order. */
export type Shelf = { department: string; categoryId?: string };
/** `shelf` is where the source found these: we asked it for one category, so everything it returned belongs there. */
export async function ingest(source: string, market: Market, list: SourceProduct[], shelf?: Shelf): Promise<string[]> {
  const currency = MARKETS[market].currency;
  if (!list.length) return [];
  const filed = new Map((await db.select({ id: t.productSources.externalId, categoryId: t.products.categoryId }).from(t.productSources).innerJoin(t.products, eq(t.products.id, t.productSources.productId))
    .where(and(eq(t.productSources.source, source), inArray(t.productSources.externalId, list.map((p) => p.externalId))))).map((r) => [r.id, r.categoryId]));
  const least = (p: SourceProduct) => Math.max(floorPrice(filed.get(p.externalId)), floorPrice(shelf?.categoryId));
  const usable = list
    .map((p) => ({ ...p, offers: p.offers.filter((o) => o.currency === currency && !placeholder(o.price) && o.price >= least(p)) }))
    .filter((p) => p.offers.length > 0);
  if (!usable.length) return [];

  const shops = new Map<string, SourceOffer["retailer"]>();
  for (const p of usable) for (const o of p.offers) shops.set(o.retailer.domain, o.retailer);
  const domains = [...shops.keys()].sort();
  await db.insert(t.retailers).values(domains.map((d) => { const r = shops.get(d)!; return { domain: d, name: r.name.slice(0, 80), host: r.host ?? null, policies: r.policies ?? [] }; })).onConflictDoUpdate({
    target: t.retailers.domain,
    set: { host: sql`coalesce(excluded.host, ${t.retailers.host})`, policies: sql`case when cardinality(excluded.policies) > 0 then excluded.policies else ${t.retailers.policies} end` },
    setWhere: sql`(excluded.host is not null and excluded.host is distinct from ${t.retailers.host}) or (cardinality(excluded.policies) > 0 and excluded.policies <> ${t.retailers.policies})`,
  });
  const retailerId = new Map((await db.select().from(t.retailers).where(inArray(t.retailers.domain, domains))).map((r) => [r.domain, r.id]));

  // Groups the source already made go first, so lone listings have something to join.
  const ids = new Map<SourceProduct, string>();
  for (const pass of [usable.filter((p) => !isLone(p)), usable.filter(isLone)])
    await mapLimit(pass, 5, async (p) => { ids.set(p, await db.transaction((tx) => saveProduct(tx, source, market, p, retailerId, shelf))); });
  return [...new Set(usable.map((p) => ids.get(p)!))];
}

/** One version, so a part number in the title describes all of it. */
const oneVersion = (p: SourceProduct) => new Set(p.offers.map((o) => variantKey(o.options))).size === 1 && (p.optionValues ?? []).every((o) => o.values.length < 2);
const isLone = (p: SourceProduct) => oneVersion(p) && new Set(p.offers.map((o) => o.retailer.domain)).size === 1;

async function saveProduct(tx: Tx, source: string, market: Market, p: SourceProduct, retailerId: Map<string, string>, shelf?: Shelf): Promise<string> {
  // Two requests can discover the same product at once; the lock stops them creating it twice.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${source}:${p.externalId}`}, 0))`);
  const now = new Date();
  const [known] = await tx.select({ id: t.productSources.productId, variantId: t.productSources.variantId, category: t.products.category, categoryId: t.products.categoryId }).from(t.productSources).innerJoin(t.products, eq(t.products.id, t.productSources.productId))
    .where(and(eq(t.productSources.source, source), eq(t.productSources.externalId, p.externalId)));
  let productId = known?.id;
  let joinedVariant = known?.variantId ?? undefined;
  const part = oneVersion(p) ? partKey(p.title) : null;
  if (part) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`part:${part}`}, 0))`);

  if (!productId && (!p.clustered || isLone(p))) {
    const hit = await findByIdentifier(tx, p.offers[0], p.title, part);
    if (hit) { productId = hit.productId; joinedVariant = hit.variantId; }
  }
  // The narrowest category a source ever filed it under wins over a wider one, and either wins over a guess from the title.
  const told = shelf?.categoryId && !(known?.categoryId ?? "").startsWith(shelf.categoryId) ? { category: shelf.department, categoryId: shelf.categoryId }
    : known?.categoryId ? { category: known.category, categoryId: known.categoryId } : { category: departmentOf(`${p.title} ${p.category ?? ""}`) ?? shelf?.department ?? null, categoryId: null };
  const meta = {
    ...told,
    title: p.title.slice(0, 300), brand: p.brand ?? brandFrom(p.title), model: p.model,
    description: p.description, imageUrl: p.imageUrl, specs: p.specs, features: p.features,
    ratingValue: p.rating?.value ?? null, ratingCount: p.rating?.count ?? null, updatedAt: now,
  };
  if (!productId) {
    const [row] = await tx.insert(t.products).values(meta).returning({ id: t.products.id });
    productId = row.id;
  } else if (!joinedVariant) {
    await tx.update(t.products).set(meta).where(eq(t.products.id, productId));
  }
  if (!known) await tx.insert(t.productSources).values({ source, externalId: p.externalId, productId, variantId: joinedVariant }).onConflictDoNothing();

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

  // Neighbouring colours and sizes get a place too, so people can pick one and we'll ask about it.
  if (p.complete && !joinedVariant && p.optionValues?.length) {
    const base = p.offers.find((o) => o.options.length === p.optionValues!.length)?.options ?? (p.optionValues.length === 1 ? [{ name: p.optionValues[0].name, label: "" }] : null);
    const rows = new Map<string, { name: string; label: string }[]>();
    if (base) for (const axis of p.optionValues) for (const label of axis.values.slice(0, 40)) {
      const o = base.map((b) => (b.name === axis.name ? { name: b.name, label } : b)), k = variantKey(o);
      if (o.some((x) => x.label === label) && !groups.has(k)) rows.set(k, o);
    }
    if (rows.size) await tx.insert(t.productVariants).values([...rows].map(([key, o]) => ({ productId: productId!, key, label: variantLabel(o), options: o }))).onConflictDoNothing();
  }
  if (p.complete) await markComplete(tx, source, p.externalId, market, ["", ...groups.keys()]);

  const hasOptions = [...groups.keys()].some((k) => k !== "default");
  const values = new Map<string, typeof t.listings.$inferInsert>();
  for (const [key, os] of groups) for (const o of os) {
    const clash = conflict(p.title, o.title) ?? (colourClash(p.title, o.options.map((x) => x.label).join(" "), o.title) ? "different colour" : null);
    const vague = hasOptions && key === "default";
    const matchType = clash || vague || copyWords(o.title) ? "similar" as const : "exact" as const;
    values.set(o.externalId, {
      source, externalId: o.externalId, market, variantId: variantId.get(key)!, retailerId: retailerId.get(o.retailer.domain)!,
      title: o.title.slice(0, 300), url: o.url, imageUrl: o.imageUrl, condition: o.condition, availability: o.availability,
      price: o.price, listPrice: o.listPrice, shipping: o.shipping, currency: o.currency, deliveryNote: o.deliveryNote, sellerRating: o.sellerRating, shipsFrom: o.shipsFrom ?? null,
      matchType, matchConfidence: clash || copyWords(o.title) ? 0.3 : vague ? 0.5 : o.identifiers.some((i) => i.type === "gtin") ? 1 : 0.9, verifiedAt: now,
    });
  }
  const ex = (c: string) => sql.raw(`excluded.${c}`);
  await tx.insert(t.listings).values([...values.values()]).onConflictDoUpdate({
    target: [t.listings.source, t.listings.externalId, t.listings.market],
    set: {
      variantId: ex("variant_id"), retailerId: ex("retailer_id"), title: ex("title"), url: ex("url"), imageUrl: ex("image_url"), condition: ex("condition"), availability: ex("availability"),
      price: ex("price"), listPrice: ex("list_price"), shipping: ex("shipping"), currency: ex("currency"), deliveryNote: ex("delivery_note"), sellerRating: ex("seller_rating"),
      // One lookup can know where an offer ships from when the next one doesn't say.
      shipsFrom: sql`coalesce(excluded.ships_from, ${t.listings.shipsFrom})`,
      matchType: ex("match_type"), matchConfidence: ex("match_confidence"), verifiedAt: ex("verified_at"),
    },
  });

  // A new "Rolex" at $300 is stored so the shop can be remembered for it. It's never shown (see loadListings).
  const floor = makerFloor(p.title, shelf?.categoryId), copied = source === "ebay" ? [] : [...new Set([...values.values()].filter((v) => v.price != null && v.price < floor && v.condition !== "used" && v.condition !== "refurbished").map((v) => v.retailerId))];
  if (copied.length) await tx.insert(t.retailerFlags).values(copied.map((r) => ({ retailerId: r, productId: productId! }))).onConflictDoUpdate({ target: [t.retailerFlags.retailerId, t.retailerFlags.productId], set: { seenAt: now } });

  const idents = new Map<string, { type: string; value: string; variantId: string }>();
  for (const [key, os] of groups) for (const o of os) for (const i of o.identifiers) {
    const value = i.type === "gtin" ? normalizeGtin(i.value) : i.value.toLowerCase().replace(/\s+/g, "");
    if (value) idents.set(`${i.type}:${value}`, { type: i.type, value, variantId: variantId.get(key)! });
  }
  if (part) idents.set(`part:${part}`, { type: "part", value: part, variantId: [...variantId.values()][0] });
  if (idents.size) await tx.insert(t.productIdentifiers).values([...idents.values()]).onConflictDoNothing();

  await flagStores(tx, productId, market, [...new Set(variantId.values())]);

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

/** Notes which stores ask far less than most others for this product. No prices are kept. */
async function flagStores(tx: Tx, productId: string, market: Market, variants: string[]) {
  const rows = await tx.select({ v: t.listings.variantId, r: t.listings.retailerId, domain: t.retailers.domain, home: sql<boolean>`coalesce(bool_or(${t.listings.shipsFrom} = ${market}), false)`, price: sql<number>`min(${t.listings.price})::int`, list: sql<number | null>`max(${t.listings.listPrice})::int` })
    .from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId))
    .where(and(inArray(t.listings.variantId, variants), eq(t.listings.market, market), eq(t.listings.matchType, "exact"), inArray(t.listings.condition, ["new", "unknown"]), sql`${t.listings.price} is not null and ${t.listings.availability} <> 'out_of_stock'`))
    .groupBy(t.listings.variantId, t.listings.retailerId, t.retailers.domain);
  const low = new Set<string>();
  for (const g of Map.groupBy(rows, (r) => r.v).values()) {
    const stores = g.map((r) => ({ ...r, home: r.home || (market === "CA" && r.domain.endsWith(".ca")) }));
    const regular = findRegular(stores.filter((s) => s.home).map((s) => ({ price: s.price, listPrice: s.list })));
    for (const id of setAside(stores.map((s) => ({ id: s.r, price: s.price, home: s.home, onSale: !!regular && s.home && !!s.list && Math.abs(s.list - regular.price) <= regular.price * 0.03 }))).low) low.add(id);
  }
  if (low.size) await tx.insert(t.retailerFlags).values([...low].map((retailerId) => ({ retailerId, productId })))
    .onConflictDoUpdate({ target: [t.retailerFlags.retailerId, t.retailerFlags.productId], set: { seenAt: new Date() } });
}

const completeKey = (source: string, ext: string, market: Market, key: string) => `complete:${source}:${ext}:${market}:${key}`;
/** Remembers that every store was asked about these options, so the next view doesn't ask again. */
export async function markComplete(tx: Tx | typeof db, source: string, ext: string, market: Market, keys: string[]) {
  const expiresAt = new Date(Date.now() + policy(source).priceTtlMinutes * 60_000);
  if (keys.length) await tx.insert(t.searchCache).values(keys.map((k) => ({ key: completeKey(source, ext, market, k), productIds: [], meta: {}, expiresAt })))
    .onConflictDoUpdate({ target: t.searchCache.key, set: { expiresAt } });
}
export async function completed(items: { source: string; ext: string; key: string }[], market: Market): Promise<Set<string>> {
  if (!items.length) return new Set();
  const keyOf = new Map(items.map((i) => [completeKey(i.source, i.ext, market, i.key), `${i.source}:${i.ext}:${i.key}`]));
  const rows = await db.select({ key: t.searchCache.key }).from(t.searchCache).where(and(inArray(t.searchCache.key, [...keyOf.keys()]), sql`${t.searchCache.expiresAt} > now()`));
  return new Set(rows.map((r) => keyOf.get(r.key)!));
}

/** Joins a lone listing to a product we already know, only on a shared barcode or a complete part number. */
async function findByIdentifier(tx: Tx, o: SourceOffer, title: string, part: string | null) {
  for (const type of ["gtin", "mpn", "part"] as const) {
    const vals = type === "part" ? (part ? [part] : []) : o.identifiers.filter((i) => i.type === type).map((i) => (type === "gtin" ? normalizeGtin(i.value) : i.value.toLowerCase().replace(/\s+/g, ""))).filter((v): v is string => !!v);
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

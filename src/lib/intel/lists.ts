/**
 * Ghost Lists: the cheapest way to buy several things at once.
 * Exact search over store combinations. Shipping is charged once per store, which
 * is why the cheapest store per item is often not the cheapest basket.
 */
export type ListOffer = { store: string; storeName: string; price: number; shipping: number | null; listingId: string };
export type ListItem = { id: string; quantity: number; offers: ListOffer[] };
export type Plan = {
  stores: { store: string; storeName: string; items: { id: string; quantity: number; price: number; listingId: string }[]; subtotal: number; shipping: number; shippingAssumed: boolean; /** The store's cart priced this exact basket. */ confirmed: boolean; /** Taken off by the store without a code. */ discount: number }[];
  itemsTotal: number; shippingTotal: number; total: number; assumedShipping: boolean;
};
export type Optimized = { best: Plan | null; fewestStores: Plan | null; naive: Plan | null; unavailable: string[]; truncated: boolean };

/** What a store's own cart said about one exact basket. */
export type KnownBasket = { gone: true } | { gone?: undefined; subtotal: number; discount: number; shipping: number | null };
export const basketKey = (store: string, items: { listingId: string; quantity: number }[]) => `${store}|${items.map((i) => `${i.listingId}x${i.quantity}`).sort().join(",")}`;

const MAX_STORES = 14;

export function optimize(items: ListItem[], opts: { assumedShipping: number; known?: Map<string, KnownBasket> }): Optimized {
  const unavailable = items.filter((i) => !i.offers.length).map((i) => i.id);
  const usable = items.filter((i) => i.offers.length);
  if (!usable.length) return { best: null, fewestStores: null, naive: null, unavailable, truncated: false };

  const coverage = new Map<string, { n: number; cost: number }>();
  for (const it of usable) {
    const min = Math.min(...it.offers.map((o) => o.price));
    for (const o of it.offers) {
      const c = coverage.get(o.store) ?? { n: 0, cost: 0 };
      c.n++; c.cost += (o.price - min) * it.quantity;
      coverage.set(o.store, c);
    }
  }
  // Every item's cheapest store always stays in, so capping can never strand an item.
  const keep = new Set(usable.map((it) => it.offers.reduce((a, b) => (b.price < a.price ? b : a)).store));
  const ranked = [...coverage].sort((a, b) => b[1].n - a[1].n || a[1].cost - b[1].cost).map(([s]) => s);
  for (const s of ranked) if (keep.size < MAX_STORES) keep.add(s);
  const stores = [...keep].slice(0, Math.max(MAX_STORES, 0) || undefined);
  const truncated = coverage.size > stores.length;

  const build = (allowed: Set<string>): Plan | null => {
    const by = new Map<string, Plan["stores"][number] & { ship: (number | null)[] }>();
    for (const it of usable) {
      let pick: ListOffer | null = null;
      for (const o of it.offers) if (allowed.has(o.store) && (!pick || o.price < pick.price)) pick = o;
      if (!pick) return null;
      const s = by.get(pick.store) ?? { store: pick.store, storeName: pick.storeName, items: [], subtotal: 0, shipping: 0, shippingAssumed: false, confirmed: false, discount: 0, ship: [] };
      s.items.push({ id: it.id, quantity: it.quantity, price: pick.price, listingId: pick.listingId });
      s.subtotal += pick.price * it.quantity;
      s.ship.push(pick.shipping);
      by.set(pick.store, s);
    }
    let gone = false;
    const list = [...by.values()].map(({ ship, ...s }) => {
      const cart = opts.known?.get(basketKey(s.store, s.items));
      if (cart?.gone) gone = true;
      else if (cart?.shipping != null) return { ...s, subtotal: cart.subtotal - cart.discount, discount: cart.discount, shipping: cart.shipping, shippingAssumed: false, confirmed: true };
      const known = ship.filter((x): x is number => x != null);
      return { ...s, shipping: known.length ? Math.max(...known) : opts.assumedShipping, shippingAssumed: known.length < ship.length };
    });
    if (gone) return null;
    const itemsTotal = list.reduce((a, s) => a + s.subtotal, 0), shippingTotal = list.reduce((a, s) => a + s.shipping, 0);
    return { stores: list.sort((a, b) => b.subtotal - a.subtotal), itemsTotal, shippingTotal, total: itemsTotal + shippingTotal, assumedShipping: list.some((s) => s.shippingAssumed) };
  };

  let best: Plan | null = null, fewest: Plan | null = null;
  const n = stores.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const allowed = new Set<string>();
    for (let b = 0; b < n; b++) if (mask & (1 << b)) allowed.add(stores[b]);
    const p = build(allowed);
    if (!p) continue;
    if (!best || p.total < best.total || (p.total === best.total && p.stores.length < best.stores.length)) best = p;
    if (!fewest || p.stores.length < fewest.stores.length || (p.stores.length === fewest.stores.length && p.total < fewest.total)) fewest = p;
  }
  return { best, fewestStores: fewest, naive: build(new Set(coverage.keys())), unavailable, truncated };
}

import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Afterimage } from "@/components/ghost/afterimage";
import { ProductImage } from "@/components/product/bits";
import { PageHead, Section } from "@/components/shell/page";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, Searching, Skeleton } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { mapLimit } from "@/lib/catalog/ingest";
import { getProduct, refreshProducts, type Offer } from "@/lib/catalog/service";
import { track } from "@/lib/events";
import { planList } from "@/lib/deals/basket";
import type { ListItem, Plan } from "@/lib/intel/lists";
import { formatMoney } from "@/lib/money";
import { getMarket, getRegion, requireViewer } from "@/lib/session";
import type { Market } from "@/lib/sources/types";
import { EditList, Quantity } from "./tools";
export const metadata: Metadata = { title: "Ghost List" };
/** Used only where a store hides its shipping cost, and always labelled as our estimate. */
const ASSUMED = 1200;

/** Stores we'd suggest. One we can't place, or one abroad, is only used when nobody here sells the thing. */
function sound(offers: Offer[]): Offer[] {
  const ok = offers.filter((o) => o.price != null && !o.suspicious && o.freshness === "current" && o.matchType === "exact" && o.availability !== "out_of_stock" && (o.condition === "new" || o.condition === "unknown") && o.seller.risk !== "elevated" && o.seller.risk !== "counterfeit");
  const here = ok.filter((o) => o.seller.origin === "domestic");
  return here.length ? here : ok;
}

export default async function ListPage({ params }: PageProps<"/lists/[id]">) {
  const { id } = await params, v = await requireViewer(`/lists/${id}`);
  const [list] = z.uuid().safeParse(id).success ? await db.select().from(t.ghostLists).where(and(eq(t.ghostLists.id, id), eq(t.ghostLists.userId, v.id))) : [];
  if (!list) notFound();
  return <><PageHead title={list.name} aside={<EditList id={id} name={list.name} />} /><Suspense fallback={<Searching label="Working out the cheapest way to buy it all"><Skeleton className="h-40" /><Skeleton className="mt-4 h-64" /></Searching>}><Body listId={id} market={await getMarket()} /></Suspense></>;
}
async function Body({ listId, market }: { listId: string; market: Market }) {
  const rows = await db.select({ i: t.ghostListItems, pid: t.productVariants.productId }).from(t.ghostListItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.ghostListItems.variantId)).where(eq(t.ghostListItems.listId, listId)).orderBy(t.ghostListItems.createdAt);
  if (!rows.length) return <EmptyState title="This list is empty" action={<ButtonLink href="/explore" variant="primary">Find products</ButtonLink>}><p>Open any product and choose Add to list.</p></EmptyState>;
  const problem = await refreshProducts([...new Set(rows.map((r) => r.pid))], market, rows.map((r) => r.i.variantId));
  const items = (await mapLimit(rows, 6, async (r) => ({ ...r, p: await getProduct(r.pid, market, { variantId: r.i.variantId, refresh: false }) }))).filter((r) => r.p && r.p.variant.id === r.i.variantId).map((r) => ({ ...r, p: r.p! }));
  const input: ListItem[] = items.map(({ i, p }) => ({ id: i.id, quantity: i.quantity, offers: sound(p.variant.offers).map((o) => ({ store: o.retailer.domain, storeName: o.retailer.name, price: o.price!, shipping: o.shipping, listingId: o.id })) }));
  const region = await getRegion(), r = await planList(input, market, region, ASSUMED), money = (n: number) => formatMoney(n, items[0]?.p.currency ?? "CAD"), name = (x: string) => items.find((y) => y.i.id === x)!.p.title, saves = r.best && r.naive ? r.naive.total - r.best.total : 0, simpler = r.fewestStores && r.best && r.fewestStores.stores.length < r.best.stores.length ? r.fewestStores : null;
  track("list_optimize", { items: rows.length, stores: r.best?.stores.length ?? 0 });
  return (
    <>
      {problem && <Notice tone="warn" className="mb-6">{problem}</Notice>}
      {r.best && <div className="panel p-5 sm:p-8">
        <p className="text-soft">Cheapest way to buy {r.unavailable.length ? "everything we can price" : "it all"}: {r.best.stores.length === 1 ? "one store" : `${r.best.stores.length} stores`}</p>
        <p className="mt-6 text-5xl sm:text-6xl"><Afterimage now={money(r.best.total)} before={saves > 0 ? money(r.naive!.total) : null} /></p>
        <p className="mt-4 text-soft">{money(r.best.itemsTotal)} for products and {money(r.best.shippingTotal)} for shipping.{saves > 0 && <> That&apos;s <strong className="font-medium text-accent">{money(saves)} less</strong> than buying each item wherever it&apos;s cheapest, because you pay shipping fewer times.</>}</p>
        {r.best.assumedShipping && <p className="mt-2 text-sm text-warn">Some stores don&apos;t publish shipping, so we assumed {money(ASSUMED)} for each of them. The real total will differ.</p>}
        <p className="mt-2 text-sm text-muted">{r.best.stores.every((s) => s.confirmed) ? `Confirmed in ${r.best.stores.length === 1 ? "the store's own cart" : "the stores' own carts"} for delivery to ${region.name}. Tax is extra.` : "We couldn't confirm every basket in the store's own cart, so check the total before you pay. Tax is extra."}</p>
        {simpler && <p className="mt-2 text-sm text-muted">Prefer fewer packages? {simpler.stores.length === 1 ? `${simpler.stores[0].storeName} has everything` : `${simpler.stores.length} stores can cover it`} for {money(simpler.total)}, {money(simpler.total - r.best.total)} more.</p>}
        <StorePlan plan={r.best} money={money} name={name} />
      </div>}
      {!r.best && <Notice tone="warn">No product on this list has a current price, so there is nothing to work out yet.</Notice>}
      <Section title="On this list" className="mt-12"><ul className="divide-y divide-line border-y border-line">{items.map(({ i, p }) => <li key={i.id} className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 py-4 sm:grid-cols-[4rem_minmax(0,1fr)_auto_auto]"><ProductImage src={p.imageUrl} alt="" className="size-16 rounded-control" /><div className="min-w-0"><Link href={`/p/${p.id}?v=${p.variant.id}`} className="line-clamp-2 hover:text-accent">{p.title}</Link>{p.variant.label !== "Standard" && <p className="text-sm text-muted">{p.variant.label}</p>}{p.variant.split && <p className="text-sm text-warn">Stores disagree widely, check the seller</p>}</div><p className="max-sm:col-start-2">{p.variant.best ? <span className="price text-xl">{money(p.variant.best.price!)}</span> : <span className="text-sm text-warn">No current price, left out</span>}</p><div className="max-sm:col-start-2"><Quantity listId={listId} itemId={i.id} value={i.quantity} title={p.title} /></div></li>)}</ul></Section>
    </>
  );
}
function StorePlan({ plan, money, name }: { plan: Plan; money: (n: number) => string; name: (id: string) => string }) {
  return <ol className="mt-8 grid gap-x-10 gap-y-7 border-t border-line pt-7 md:grid-cols-2">{plan.stores.map((s) => <li key={s.store}><div className="flex items-baseline justify-between gap-4"><h3 className="text-lg">{s.storeName}</h3><span className="tnum">{money(s.subtotal + s.shipping)}</span></div><ul className="mt-2 space-y-2 text-[0.9375rem]">{s.items.map((i) => <li key={i.id} className="flex items-center justify-between gap-4"><span className="line-clamp-1 text-soft">{i.quantity > 1 && `${i.quantity} × `}{name(i.id)}</span><a href={`/go/${i.listingId}`} target="_blank" rel="nofollow noopener sponsored" aria-label={`Buy ${name(i.id)} at ${s.storeName}`} className={buttonClass({ size: "sm", variant: "quiet" }, "tnum")}>{money(i.price)}</a></li>)}</ul><p className="mt-1 text-sm text-muted">{s.shippingAssumed ? `Shipping not published, estimated at ${money(s.shipping)}` : s.shipping ? `Shipping ${money(s.shipping)}` : "Free shipping"}{s.discount > 0 && `, ${money(s.discount)} taken off in the cart`}</p></li>)}</ol>;
}

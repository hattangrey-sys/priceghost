import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { MessageCircle, ScanLine } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Afterimage } from "@/components/ghost/afterimage";
import { ProductImage } from "@/components/product/bits";
import { CardGrid, CardRow } from "@/components/product/card";
import { SearchBar } from "@/components/product/search-bar";
import { Section } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { CardGridSkeleton, Notice, Skeleton } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { DEPARTMENTS } from "@/lib/catalog/departments";
import { getCards, refreshProducts, trendingProductIds } from "@/lib/catalog/service";
import { loadDeals } from "@/lib/deals/service";
import { formatMoney, percentBelow } from "@/lib/money";
import { one } from "@/lib/params";
import { getMarket, getRegion, getViewer, type Viewer } from "@/lib/session";
import type { Market } from "@/lib/sources/types";
export const metadata: Metadata = { title: "Home" };

export default async function Home({ searchParams }: PageProps<"/home">) {
  const v = await getViewer(), market = await getMarket(), mine = v?.profile.personalize ? DEPARTMENTS.filter((c) => v.profile.interests.includes(c.slug)) : [];
  return (
    <>
      {one((await searchParams).gone) && <Notice tone="warn" className="mb-6">That offer has expired, so we didn&apos;t send you there. Search again for the current price.</Notice>}
      {v && !v.profile.onboardedAt && <Notice className="mb-6"><Link href="/onboarding" className="link">Finish setting up</Link> so deals and prices match what you shop for.</Notice>}
      <div className="max-w-3xl pt-2 sm:pt-6"><h1 className="mb-6 text-[2rem] sm:text-[2.75rem]">What are you about to buy?</h1><Suspense><SearchBar big paying id="home-q" /></Suspense>
        <div className="mt-5 flex flex-wrap gap-2"><ButtonLink href="/scan" size="sm"><ScanLine size={16} />Scan a barcode or photo</ButtonLink><ButtonLink href="/assistant" size="sm" className="md:hidden"><MessageCircle size={16} />Ask</ButtonLink>{(mine.length ? mine : DEPARTMENTS).slice(0, 5).map((c) => <ButtonLink key={c.slug} href={`/explore/${c.slug}`} size="sm" variant="quiet">{c.label}</ButtonLink>)}<ButtonLink href="/explore" size="sm" variant="quiet">All departments</ButtonLink></div></div>
      {v && <Suspense fallback={<Section title="Your watchlist" className="mt-16"><Skeleton className="h-28" /></Section>}><Watching v={v} market={market} /></Suspense>}
      {v?.profile.personalize && <Suspense><Recent v={v} market={market} /></Suspense>}
      <Section title={mine.length ? "Real deals in your departments" : "Real deals right now"} className="mt-16" aside={<Link href="/deals" className="link">All deals</Link>}><Suspense fallback={<CardGridSkeleton n={4} />}><Picks market={market} depts={mine.map((c) => c.slug)} /></Suspense></Section>
      <Suspense><Trending market={market} /></Suspense>
    </>
  );
}
async function Watching({ v, market }: { v: Viewer; market: Market }) {
  const rows = await db.select({ w: t.watchItems, pid: t.productVariants.productId }).from(t.watchItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.watchItems.variantId)).where(eq(t.watchItems.userId, v.id)).orderBy(desc(t.watchItems.createdAt)).limit(40);
  if (!rows.length) return <Section title="Your watchlist" className="mt-16"><p className="measure text-soft">Nothing here yet. Open a product and choose <strong className="font-medium text-text">Watch price</strong>. We&apos;ll check it {v.plan === "plus" ? "every six hours" : "once a day"} and tell you when it reaches your number.</p></Section>;
  await refreshProducts([...new Set(rows.map((r) => r.pid))], market, rows.map((r) => r.w.variantId));
  const cards = await getCards([...new Set(rows.map((r) => r.pid))], market, { variantIds: rows.map((r) => r.w.variantId) });
  const list = rows.map((r) => ({ w: r.w, c: cards.find((c) => c.variantId === r.w.variantId) })).filter((x) => x.c).map((x) => ({ w: x.w, c: x.c!, drop: x.c!.price && x.w.savedPrice ? percentBelow(x.c!.price, x.w.savedPrice) : 0 })).sort((a, b) => b.drop - a.drop).slice(0, 4);
  const down = list.filter((x) => x.drop > 0).length;
  return (
    <Section title={down ? `${down} ${down === 1 ? "price has" : "prices have"} dropped since you saved ${down === 1 ? "it" : "them"}` : "Your watchlist"} className="mt-16" aside={<Link href="/watchlist" className="link">All {rows.length} watched</Link>}>
      <ul className="grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2">{list.map(({ w, c, drop }) => (
        <li key={w.id} className="sm:last:odd:col-span-2 relative flex items-center gap-4 bg-ink p-4 transition-colors hover:bg-card"><ProductImage src={c.imageUrl} alt="" className="size-18 shrink-0 rounded-control" />
          <div className="min-w-0 flex-1"><Link href={`/p/${c.id}?v=${c.variantId}`} className="line-clamp-1 text-soft after:absolute after:inset-0">{c.title}</Link>{c.price ? <><p className="mt-4 text-2xl"><Afterimage size="sm" now={formatMoney(c.price, c.currency)} before={drop > 0 ? formatMoney(w.savedPrice!, w.currency) : null} /></p><p className={drop > 0 ? "mt-1.5 text-sm text-accent" : "mt-1.5 text-sm text-muted"}>{drop > 0 ? `${drop}% below ${formatMoney(w.savedPrice!, w.currency)}` : drop < 0 ? `${-drop}% higher than when you saved it` : w.targetPrice ? `Waiting for ${formatMoney(w.targetPrice, w.currency)}` : "No change"}</p></> : <p className="mt-2 text-sm text-muted">No current price</p>}</div></li>))}</ul>
      {list.length === 0 && <p className="text-muted">Your products have no current prices in this country.</p>}
    </Section>
  );
}
async function Recent({ v, market }: { v: Viewer; market: Market }) {
  const ids = (await db.select({ id: t.productViews.productId }).from(t.productViews).where(eq(t.productViews.userId, v.id)).orderBy(desc(t.productViews.viewedAt)).limit(10)).map((r) => r.id);
  if (ids.length < 2) return null;
  await refreshProducts(ids, market);
  return <Section title="Recently viewed" className="mt-16"><CardRow cards={await getCards(ids, market)} /></Section>;
}
async function Picks({ depts, market }: { depts: string[]; market: Market }) {
  const d = await loadDeals(market, depts, { limit: 8, region: await getRegion() });
  if (d.problem) return <Notice tone="warn">{d.problem}</Notice>;
  if (d.deals.length) return <CardGrid cards={d.deals.map((x) => x.card)} />;
  return <p className="measure text-soft">Nothing to recommend right now. We&apos;ve compared {d.scanned.toLocaleString("en-CA")} products and none was clearly cheaper than normal at a store we could check. <Link href="/deals" className="link">See what we found</Link></p>;
}
async function Trending({ market }: { market: Market }) {
  const ids = await trendingProductIds(10);
  if (ids.length < 4) return null;
  await refreshProducts(ids, market);
  return <Section title="What others are checking this week" className="mt-16"><CardRow cards={await getCards(ids, market)} /></Section>;
}

import { devMailbox, emailConfigured } from "@/lib/email";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { Afterimage } from "@/components/ghost/afterimage";
import { WatchButton } from "@/components/product/actions";
import { Ago, ProductImage } from "@/components/product/bits";
import { ScoreChip } from "@/components/product/score";
import { PageHead } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, Searching, Skeleton } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { getCards, refreshProducts } from "@/lib/catalog/service";
import { cn } from "@/lib/cn";
import { formatMoney, percentBelow } from "@/lib/money";
import { one } from "@/lib/params";
import { getMarket, requireViewer, type Viewer } from "@/lib/session";
import { ListTools, MoveTo } from "./tools";
export const metadata: Metadata = { title: "Watchlist" };

export default async function Watchlist({ searchParams }: PageProps<"/watchlist">) {
  const v = await requireViewer("/watchlist");
  const lists = await db.select({ id: t.watchlists.id, name: t.watchlists.name }).from(t.watchlists).where(eq(t.watchlists.userId, v.id)).orderBy(t.watchlists.createdAt);
  const total = await db.$count(t.watchItems, eq(t.watchItems.userId, v.id)), want = one((await searchParams).l), cur = lists.find((l) => l.id === want) ?? lists[0];
  return (
    <>
      <PageHead title="Watchlist" aside={<ListTools current={cur} canDelete={lists.length > 1} />}>{total} of {v.limits.tracked} tracked. We check {v.plan === "plus" ? "every six hours" : "once a day"}{v.profile.emailAlerts && (emailConfigured() || devMailbox()) ? (v.emailVerified ? " and email you when a price hits your target." : ". Confirm your email address to get alerts by email.") : " and show drops in your notifications."}</PageHead>
      {lists.length > 1 && <nav aria-label="Watchlists" className="scroll-x -mx-5 mb-6 flex gap-1 border-b border-line px-5 md:mx-0 md:px-0">{lists.map((l) => <Link key={l.id} href={`/watchlist?l=${l.id}`} aria-current={l.id === cur.id ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-2 px-3", l.id === cur.id ? "border-accent" : "border-transparent text-muted hover:text-text")}>{l.name}</Link>)}</nav>}
      <Suspense key={cur.id} fallback={<Searching label="Checking today's prices"><Skeleton className="h-28" /><Skeleton className="mt-3 h-28" /></Searching>}><Items v={v} listId={cur.id} lists={lists} /></Suspense>
    </>
  );
}
async function Items({ v, listId, lists }: { v: Viewer; listId: string; lists: { id: string; name: string }[] }) {
  const market = await getMarket();
  const rows = await db.select({ w: t.watchItems, pid: t.productVariants.productId, title: t.products.title }).from(t.watchItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.watchItems.variantId)).innerJoin(t.products, eq(t.products.id, t.productVariants.productId)).where(eq(t.watchItems.watchlistId, listId)).orderBy(desc(t.watchItems.createdAt));
  if (!rows.length) return <EmptyState title="Nothing on this list yet" action={<ButtonLink href="/explore" variant="primary">Find something to watch</ButtonLink>}><p>Open a product and choose Watch price. Set the number you&apos;d buy at, and we&apos;ll tell you when it gets there.</p></EmptyState>;
  const ids = [...new Set(rows.map((r) => r.pid))], problem = await refreshProducts(ids, market, rows.map((r) => r.w.variantId)), cards = await getCards(ids, market, { variantIds: rows.map((r) => r.w.variantId), includeUsed: v.profile.includeUsed });
  return (
    <>
      {problem && <Notice tone="warn" className="mb-6">{problem}</Notice>}
      <ul className="divide-y divide-line border-y border-line">{rows.map(({ w, pid, title }) => {
        const c = cards.find((x) => x.variantId === w.variantId && w.market === market), drop = c?.price && w.savedPrice ? percentBelow(c.price, w.savedPrice) : 0, money = (n: number) => formatMoney(n, w.currency), hit = !!(c?.price && w.targetPrice && c.price <= w.targetPrice);
        return (
          <li key={w.id} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-5 gap-y-3 py-5 md:grid-cols-[5rem_minmax(0,1.6fr)_minmax(0,1fr)_auto]">
            <ProductImage src={c?.imageUrl ?? null} alt="" className="size-20 self-start rounded-control" />
            <div className="min-w-0"><Link href={`/p/${pid}?v=${w.variantId}`} className="line-clamp-2 hover:text-accent">{title}</Link><p className="mt-0.5 text-sm text-muted">{c && c.variantLabel !== "Standard" && `${c.variantLabel}. `}{w.market !== market ? `Saved in ${w.currency}. Switch country to see its price` : c?.retailer ?? "No store has it right now"}</p>{c?.price != null && <div className="mt-2"><ScoreChip score={c.score} /></div>}</div>
            <div className="max-md:col-start-2">{c?.price ? <><p className="text-[1.75rem] max-md:pt-3"><Afterimage size="sm" now={money(c.price)} before={drop > 0 ? money(w.savedPrice!) : null} /></p><p className={cn("mt-1.5 text-sm", drop > 0 ? "text-accent" : "text-muted")}>{drop > 0 ? `${drop}% below ${money(w.savedPrice!)}` : drop < 0 ? `${-drop}% above ${money(w.savedPrice!)}` : w.savedPrice ? "Same as when you saved it" : "New price"}</p></> : <p className="text-muted">No current price</p>}
              <p className={cn("mt-1 text-sm", hit ? "font-medium text-accent" : "text-muted")}>{w.targetPrice ? (hit ? `At or below your ${money(w.targetPrice)} target` : `Target ${money(w.targetPrice)}`) : w.anyDropPercent ? `Alert at ${w.anyDropPercent}% off` : ""}</p></div>
            <div className="flex flex-wrap items-center gap-2 max-md:col-start-2 md:flex-col md:items-stretch"><WatchButton size="sm" variantId={w.variantId} title={title} price={c?.price ?? null} currency={w.currency} signedIn lists={lists} watch={w} />{lists.length > 1 && <MoveTo itemId={w.id} lists={lists.filter((l) => l.id !== listId)} />}<p className="text-xs text-muted md:text-right">{c?.verifiedAt ? <Ago iso={c.verifiedAt} prefix="Checked " /> : w.lastCheckedAt ? <Ago iso={w.lastCheckedAt.toISOString()} prefix="Checked " /> : "Not checked yet"}</p></div>
          </li>
        );
      })}</ul>
    </>
  );
}

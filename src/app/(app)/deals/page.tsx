import { Retry } from "@/components/ui/retry";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CardGrid } from "@/components/product/card";
import { PageHead } from "@/components/shell/page";
import { EmptyState, Searching } from "@/components/ui/states";
import { CATEGORIES, dealQueries } from "@/lib/catalog/query";
import { findDeals } from "@/lib/catalog/service";
import { cn } from "@/lib/cn";
import { one } from "@/lib/params";
import { getMarket, getViewer } from "@/lib/session";
export const metadata: Metadata = { title: "Deals" };

export default async function Deals({ searchParams }: PageProps<"/deals">) {
  const v = await getViewer(), want = one((await searchParams).c), cat = CATEGORIES.find((c) => c.slug === want);
  const mine = v?.profile.personalize ? CATEGORIES.filter((c) => v.profile.interests.includes(c.slug)) : [];
  const set = cat ? [cat] : mine.length ? mine.slice(0, 6) : CATEGORIES.filter((c) => ["headphones", "tvs", "gaming", "storage", "outdoors", "kitchen", "toys"].includes(c.slug));
  return (
    <>
      <PageHead title="Deals">Only prices that score 60 or higher, with at least three stores to compare or enough history. A big &ldquo;was&rdquo; price doesn&apos;t get anything on this page.</PageHead>
      <nav aria-label="Deal categories" className="scroll-x -mx-5 mb-9 flex gap-1 border-b border-line px-5 md:mx-0 md:flex-wrap md:px-0">{[{ slug: "", label: mine.length ? "For you" : "All" }, ...CATEGORIES].map((c) => <Link key={c.slug} href={c.slug ? `/deals?c=${c.slug}` : "/deals"} scroll={false} aria-current={(cat?.slug ?? "") === c.slug ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-2 px-3 transition-colors", (cat?.slug ?? "") === c.slug ? "border-accent text-text" : "border-transparent text-muted hover:text-text")}>{c.label}</Link>)}</nav>
      <Suspense key={cat?.slug ?? "all"} fallback={<Searching label="Comparing stores to find real deals" />}><Grid queries={dealQueries(set)} /></Suspense>
    </>
  );
}
async function Grid({ queries }: { queries: string[] }) {
  const d = await findDeals(await getMarket(), queries);
  if (d.problem) return <EmptyState tone="asleep" title="We couldn't check for deals" action={<Retry />}><p>{d.problem}</p></EmptyState>;
  if (!d.cards.length) return <EmptyState title="No real deals right now"><p>We looked at {d.scanned} products and none was clearly cheaper than usual. Try another category or check back tomorrow.</p></EmptyState>;
  return <><p className="mb-6 text-muted">{d.cards.length} of the {d.scanned} products we just checked are priced well.</p><CardGrid cards={d.cards} /></>;
}

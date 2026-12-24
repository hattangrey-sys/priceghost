import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CardGrid } from "@/components/product/card";
import { PageHead } from "@/components/shell/page";
import { EmptyState, Notice, Searching } from "@/components/ui/states";
import { CATEGORIES } from "@/lib/catalog/query";
import { search } from "@/lib/catalog/service";
import { cn } from "@/lib/cn";
import { one } from "@/lib/params";
import { getMarket, getViewer } from "@/lib/session";
export const metadata: Metadata = { title: "Explore" };

export default async function Explore({ searchParams }: PageProps<"/explore">) {
  const want = one((await searchParams).c), cat = CATEGORIES.find((c) => c.slug === want) ?? CATEGORIES[0];
  return (
    <>
      <PageHead title="Explore">Popular categories with live prices. Every card shows the lowest price we found for that exact product.</PageHead>
      <nav aria-label="Categories" className="scroll-x -mx-5 mb-9 flex gap-1 border-b border-line px-5 md:mx-0 md:flex-wrap md:px-0">{CATEGORIES.map((c) => <Link key={c.slug} href={`/explore?c=${c.slug}`} scroll={false} aria-current={c === cat ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-2 px-3 transition-colors", c === cat ? "border-accent text-text" : "border-transparent text-muted hover:text-text")}>{c.label}</Link>)}</nav>
      <h2 className="sr-only">{cat.label}</h2>
      <Suspense key={cat.slug} fallback={<Searching label={`Checking ${cat.label === "TVs" ? "TV" : cat.label.toLowerCase()} prices`} />}><Grid q={cat.query} slug={cat.slug} /></Suspense>
    </>
  );
}
async function Grid({ q, slug }: { q: string; slug: string }) {
  const v = await getViewer(), r = await search({ q, market: await getMarket(), includeUsed: v?.profile.includeUsed });
  const cards = r.cards.filter((c) => c.category === slug || !c.category).map((c) => ({ ...c, relation: "exact" as const })), bad = r.asked.find((a) => !a.ok);
  if (!cards.length) return bad ? <Notice tone="warn">{bad.message}</Notice> : <EmptyState title="Nothing to show here yet"><p>No connected store lists products in this category for your country.</p></EmptyState>;
  return <CardGrid cards={cards.slice(0, 24)} />;
}

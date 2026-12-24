import type { Metadata } from "next";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CardGrid } from "@/components/product/card";
import { ButtonLink } from "@/components/ui/button";
import { Retry } from "@/components/ui/retry";
import { EmptyState, Notice, Searching } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { search } from "@/lib/catalog/service";
import { SORTS, type SortKey } from "@/lib/catalog/query";
import { track } from "@/lib/events";
import { formatMoney } from "@/lib/money";
import { cents, many, one, paying } from "@/lib/params";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";
import { Filters } from "./filters";

export async function generateMetadata({ searchParams }: PageProps<"/search">): Promise<Metadata> { const q = one((await searchParams).q); return { title: q ? q.slice(0, 60) : "Search" }; }

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const sp = await searchParams, q = one(sp.q)?.slice(0, 2000);
  if (!q) redirect("/explore");
  const isLink = /^(https?:|www\.)/i.test(q);
  return (
    <>
      <h1 className="mb-6 text-2xl break-words sm:text-3xl">{isLink ? "From your link" : q}</h1>
      <Suspense key={JSON.stringify(sp)} fallback={<Searching label="Asking stores for current prices" />}><Results q={q} sp={sp} /></Suspense>
    </>
  );
}

async function Results({ q, sp }: { q: string; sp: Awaited<PageProps<"/search">["searchParams"]> }) {
  const v = await getViewer(), market = await getMarket(), pay = paying(sp);
  if (!(await rateLimit(`search:${await callerKey(v?.id)}`, 90, 600)).ok) return <Notice tone="warn">You&apos;re searching very quickly. Wait a few minutes and try again.</Notice>;
  const s = one(sp.sort), cond = one(sp.cond), rating = Number(one(sp.rating));
  const filters = { min: cents(sp.min), max: cents(sp.max), brand: many(sp.brand), store: many(sp.store), condition: (["new", "used", "refurbished"] as const).find((c) => c === cond), rating: rating >= 1 && rating <= 5 ? rating : undefined, stock: one(sp.stock) === "1" };
  const r = await search({ q, market, sort: SORTS.includes(s as SortKey) ? (s as SortKey) : undefined, filters, includeUsed: v?.profile.includeUsed });
  track("search", { mode: r.mode, results: r.cards.length > 0, category: r.parsed.category ?? "other" });
  if (v?.profile.personalize && r.mode === "text") after(() => db.insert(t.searchHistory).values({ userId: v.id, query: r.parsed.raw, category: r.parsed.category ?? null }).then(() => {}));
  const failed = r.asked.filter((a) => !a.ok), active = [filters.min, filters.max, filters.brand.length, filters.store.length, filters.condition, filters.rating, filters.stock].filter(Boolean).length;
  const money = (n: number) => formatMoney(n, market === "US" ? "USD" : "CAD", { whole: true });
  const understood = [!filters.max && r.parsed.maxPrice && `under ${money(r.parsed.maxPrice)}`, !filters.min && r.parsed.minPrice && `over ${money(r.parsed.minPrice)}`, !filters.condition && r.parsed.condition].filter(Boolean);
  const exact = r.cards.filter((c) => c.relation === "exact"), similar = r.cards.filter((c) => c.relation !== "exact"), split = exact.length > 0 && similar.length > 0 && r.sort === "relevant";
  return (
    <>
      {r.notice && <Notice className="mb-6">{r.notice}</Notice>}
      {failed.length > 0 && r.cards.length > 0 && <Notice tone="warn" className="mb-6">{failed.map((f) => f.source).join(", ")} didn&apos;t answer, so better prices may be missing.</Notice>}
      {pay && r.cards.length > 0 && <Notice className="mb-6">Comparing with the {formatMoney(pay.minor, market === "US" ? "USD" : "CAD")} you&apos;re seeing. Open the exact product to get a verdict.</Notice>}
      {(r.cards.length > 0 || active > 0) && <Filters brands={r.facets.brands} stores={r.facets.stores} sort={r.sort} active={active} count={r.cards.length} />}
      {understood.length > 0 && r.cards.length > 0 && <p className="-mt-4 mb-6 text-sm text-muted">Read from your search: {understood.join(", ")}</p>}
      {!r.cards.length ? (
        failed.length && failed.length === r.asked.length
          ? <EmptyState tone="asleep" title="We couldn't check prices" action={<Retry />}><p>{failed[0].message}</p></EmptyState>
          : !r.asked.length ? <EmptyState tone="asleep" title="No price source is connected"><p>This server has no store catalogue set up yet, so there is nothing to search.</p></EmptyState>
          : <EmptyState title={active ? "Nothing fits those filters" : "No match"} action={<ButtonLink href="/scan">Scan it instead</ButtonLink>}><p>{active ? "Try a wider price range or fewer filters." : understood.length ? "Nothing we found fits that budget or condition. Try raising it, or search the product's name alone." : "Check the spelling, or try the brand and model number. Some large stores don't share their prices with us yet."}</p></EmptyState>
      ) : split ? <>
        <CardGrid cards={exact} paying={pay} />
        <h2 className="mt-16 mb-6 text-[1.375rem]">Similar products</h2><CardGrid cards={similar} paying={pay} />
      </> : <CardGrid cards={r.cards} paying={pay} />}
      {r.accessories > 0 && <p className="mt-10 text-muted">We left out {r.accessories} {r.accessories === 1 ? "accessory" : "accessories"}. Add &ldquo;case&rdquo; or &ldquo;charger&rdquo; to your search to see them.</p>}
    </>
  );
}

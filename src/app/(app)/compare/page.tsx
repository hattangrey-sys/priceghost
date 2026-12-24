import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { CompareSaved } from "@/components/product/compare";
import { ProductImage } from "@/components/product/bits";
import { ScoreChip } from "@/components/product/score";
import { PageHead } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/states";
import { getCards, refreshProducts } from "@/lib/catalog/service";
import { cn } from "@/lib/cn";
import { track } from "@/lib/events";
import { compareSpecs, trustedRating } from "@/lib/intel/compare";
import { formatMoney } from "@/lib/money";
import { one } from "@/lib/params";
import { getMarket, getViewer } from "@/lib/session";
export const metadata: Metadata = { title: "Compare" };

export default async function Compare({ searchParams }: PageProps<"/compare">) {
  const ids = [...new Set((one((await searchParams).ids) ?? "").split(",").filter((i) => z.uuid().safeParse(i).success))].slice(0, 4);
  const market = await getMarket(), v = await getViewer(), problem = await refreshProducts(ids, market), cards = await getCards(ids, market, { includeUsed: v?.profile.includeUsed });
  const none = <EmptyState page title="Pick two to four products" action={<ButtonLink href="/explore" variant="primary">Find products</ButtonLink>}><p>Use the plus button on any product, then choose Compare.</p></EmptyState>;
  if (cards.length < 2) return ids.length ? none : <CompareSaved>{none}</CompareSaved>;
  track("compare", { count: cards.length });
  const money = (n: number) => formatMoney(n, cards[0].currency), rows = compareSpecs(cards);
  const priced = cards.filter((c) => c.price), cheapest = priced.length > 1 ? priced.reduce((a, b) => (b.price! < a.price! ? b : a)) : null;
  const rated = cards.filter((c) => trustedRating(c.rating) != null), top = rated.length > 1 ? rated.reduce((a, b) => (trustedRating(b.rating)! > trustedRating(a.rating)! ? b : a)) : null;
  const value = cards.filter((c) => c.value != null), bestValue = value.length > 1 ? value.reduce((a, b) => (b.value! > a.value! ? b : a)) : null;
  const picks = [cheapest && ["Lowest price", cheapest, `${money(cheapest.price!)}${cheapest.retailer ? ` at ${cheapest.retailer}` : ""}`], top && ["Best rated", top, `${top.rating!.value.toFixed(1)} from ${top.rating!.count.toLocaleString("en-CA")} reviews`], bestValue && ["Best value", bestValue, "Strongest rating for its price"]].filter(Boolean) as [string, (typeof cards)[number], string][];
  const cell = "border-t border-line px-4 py-3.5 align-top", head = cn(cell, "sticky left-0 z-10 bg-ink text-left font-normal text-muted w-32 sm:w-44 pl-0");
  return (
    <>
      <PageHead title="Compare">Prices are live. Specifications are copied from store listings, and a gap means no store told us.</PageHead>
      {problem && <Notice tone="warn" className="mb-6">{problem}</Notice>}
      {picks.length > 0 && <dl className="mb-10 grid gap-x-8 gap-y-5 sm:grid-cols-3">{picks.map(([k, c, why]) => <div key={k} className="border-t-2 border-accent pt-3"><dt className="text-sm text-muted">{k}</dt><dd className="mt-1"><span className="line-clamp-2 font-medium">{c.title}</span><span className="text-sm text-soft">{why}</span></dd></div>)}</dl>}
      <div className="scroll-x -mx-5 px-5 md:mx-0 md:px-0" role="region" aria-label="Comparison table" tabIndex={0}>
        <table className="w-full min-w-[42rem] table-fixed border-collapse text-[0.9375rem]">
          <colgroup><col className="w-32 sm:w-44" />{cards.map((c) => <col key={c.id} />)}</colgroup>
          <thead><tr><td className="sticky left-0 z-10 bg-ink" />{cards.map((c) => <th key={c.id} scope="col" className="px-4 pb-5 text-left align-top font-normal"><ProductImage src={c.imageUrl} alt="" className="mb-3 aspect-square max-w-40" /><Link href={`/p/${c.id}?v=${c.variantId}`} className="line-clamp-3 hover:text-accent">{c.title}</Link></th>)}</tr></thead>
          <tbody>
            <tr><th scope="row" className={head}>Best price</th>{cards.map((c) => <td key={c.id} className={cell}>{c.price ? <span className={cn("price text-2xl", c === cheapest && "text-accent")}>{money(c.price)}</span> : <span className="text-muted">No current price</span>}</td>)}</tr>
            <tr><th scope="row" className={head}>Verdict</th>{cards.map((c) => <td key={c.id} className={cell}><ScoreChip score={c.score} /></td>)}</tr>
            <tr><th scope="row" className={head}>Stores checked</th>{cards.map((c) => <td key={c.id} className={cn(cell, "tnum")}>{c.stores}</td>)}</tr>
            <tr><th scope="row" className={head}>Rating</th>{cards.map((c) => <td key={c.id} className={cell}>{c.rating ? `${c.rating.value.toFixed(1)} (${c.rating.count.toLocaleString("en-CA")})` : <span className="text-muted">None</span>}</td>)}</tr>
            {cards.some((c) => c.features.length) && <tr><th scope="row" className={head}>Highlights</th>{cards.map((c) => <td key={c.id} className={cell}>{c.features.length ? <ul className="grid gap-1.5 text-sm">{c.features.slice(0, 4).map((f) => <li key={f}>{f.split(":")[0]}</li>)}</ul> : <span className="text-muted">Not listed</span>}</td>)}</tr>}
            {rows.map((r) => <tr key={r.name}><th scope="row" className={head}>{r.name}</th>{r.values.map((x, i) => <td key={i} className={cn(cell, "break-words", r.differs ? "text-text" : "text-muted")}>{x ?? <span className="text-muted">Not listed</span>}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {!rows.length && !cards.some((c) => c.features.length) && <p className="mt-6 text-muted">None of these listings includes specifications.</p>}
    </>
  );
}

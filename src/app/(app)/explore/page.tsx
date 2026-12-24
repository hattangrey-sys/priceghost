import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CardRow } from "@/components/product/card";
import { PageHead, Section } from "@/components/shell/page";
import { CardGridSkeleton } from "@/components/ui/states";
import { departmentBySlug, DEPARTMENTS, oldLink } from "@/lib/catalog/departments";
import { getCards, refreshProducts, widelySold } from "@/lib/catalog/service";
import { one } from "@/lib/params";
import { getMarket } from "@/lib/session";
export const metadata: Metadata = { title: "Explore" };

const ASKS = ["Gaming monitor under $400", "White sneakers size 12", "Best ski boots", "Laptop for gaming under $1,500", "72V battery for an electric dirt bike"];

export default async function Explore({ searchParams }: PageProps<"/explore">) {
  const c = one((await searchParams).c), old = oldLink(c) ?? departmentBySlug(c)?.slug;
  if (old) redirect(`/explore/${old}`);
  return (
    <>
      <PageHead title="Explore">Pick a department, or type what you want in your own words. Every price is asked for when you open the page.</PageHead>
      <ul aria-label="Searches to try" className="mb-12 flex flex-wrap gap-2">{ASKS.map((q) => <li key={q}><Link href={`/search?${new URLSearchParams({ q })}`} className="inline-flex min-h-10 items-center rounded-control border border-line bg-raised px-3.5 text-sm text-soft transition-colors hover:border-edge hover:text-text">{q}</Link></li>)}</ul>
      <h2 className="sr-only">Departments</h2>
      <ul className="border-t border-line md:grid md:grid-cols-2 md:gap-x-12">{DEPARTMENTS.map((d) => (
        <li key={d.slug} className="group border-b border-line py-5">
          <Link href={`/explore/${d.slug}`} className="flex min-h-8 items-center justify-between gap-4 font-display text-xl font-medium tracking-[-0.02em] transition-colors group-hover:text-accent">{d.label}<ArrowRight size={18} aria-hidden="true" className="shrink-0 text-muted transition-transform duration-200 ease-out-soft group-hover:translate-x-1 group-hover:text-accent" /></Link>
          <p className="mt-1.5 flex flex-wrap gap-x-3 text-[0.9375rem] text-muted">{d.topics.slice(0, 5).map((x) => <Link key={x.slug} href={`/explore/${d.slug}/${x.slug}`} className="inline-flex min-h-8 items-center hover:text-text">{x.label}</Link>)}</p>
        </li>))}</ul>
      <Suspense fallback={<Section title="Sold by the most stores" className="mt-16"><CardGridSkeleton n={4} /></Section>}><Widely /></Suspense>
    </>
  );
}
async function Widely() {
  const market = await getMarket(), ids = await widelySold(market, undefined, 12);
  if (ids.length < 4) return null;
  await refreshProducts(ids, market);
  const cards = (await getCards(ids, market)).filter((c) => c.price);
  return cards.length < 4 ? null : <Section title="Sold by the most stores" aside="From what we've checked in the last few days" className="mt-16"><CardRow cards={cards} /></Section>;
}

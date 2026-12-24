import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CardRow } from "@/components/product/card";
import { PageHead, Section } from "@/components/shell/page";
import { buttonClass } from "@/components/ui/button";
import { CardGridSkeleton, Notice } from "@/components/ui/states";
import { departmentBySlug, topicKey, type Topic } from "@/lib/catalog/departments";
import { getCards, refreshProducts, search, widelySold } from "@/lib/catalog/service";
import { makersIn } from "@/lib/deals/service";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/explore/[dept]">): Promise<Metadata> { return { title: departmentBySlug((await params).dept)?.label ?? "Explore" }; }

export default async function DepartmentPage({ params }: PageProps<"/explore/[dept]">) {
  const d = departmentBySlug((await params).dept);
  if (!d) notFound();
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/explore" className="hover:text-text">Explore</Link></nav>
      <PageHead title={d.label} aside={<Link href={`/deals?c=${d.slug}`} className={buttonClass()}>Deals here</Link>}>{d.about}</PageHead>
      <h2 className="sr-only">Kinds of product</h2>
      <ul className="mb-4 flex flex-wrap gap-2">{d.topics.map((x) => <li key={x.slug}><Link href={`/explore/${d.slug}/${x.slug}`} className="inline-flex min-h-11 items-center rounded-control border border-line bg-raised px-4 text-[0.9375rem] text-soft transition-colors hover:border-edge hover:bg-hover hover:text-text">{x.label}</Link></li>)}</ul>
      <Suspense><Brands dept={d.slug} /></Suspense>
      <Suspense><Widely dept={d.slug} /></Suspense>
      {d.topics.slice(0, 3).map((x) => <Section key={x.slug} title={x.label} className="mt-14" aside={<Link href={`/explore/${d.slug}/${x.slug}`} className="link">All {x.label.toLowerCase()}</Link>}><Suspense fallback={<CardGridSkeleton n={4} />}><Row topic={x} /></Suspense></Section>)}
    </>
  );
}
async function Brands({ dept }: { dept: string }) {
  const list = await makersIn(await getMarket(), dept);
  if (list.length < 3) return null;
  return <p className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.9375rem]"><span className="text-muted">Brands several stores sell</span>{list.map((b) => <Link key={b.brand} href={`/search?${new URLSearchParams({ q: `${b.brand} ${b.words}` })}`} className="link inline-flex min-h-8 items-center">{b.brand}</Link>)}</p>;
}
async function Widely({ dept }: { dept: string }) {
  const market = await getMarket(), ids = await widelySold(market, dept, 10);
  if (ids.length < 4) return null;
  await refreshProducts(ids, market);
  const cards = (await getCards(ids, market)).filter((c) => c.price);
  return cards.length < 4 ? null : <Section title="Sold by the most stores" className="mt-14" aside="From what we've checked in the last few days"><CardRow cards={cards} /></Section>;
}
async function Row({ topic }: { topic: Topic }) {
  const v = await getViewer(), market = await getMarket();
  if (!(await rateLimit(`browse:${await callerKey(v?.id)}`, 120, 600)).ok) return <Notice tone="warn">You&apos;re browsing very quickly. Wait a few minutes and try again.</Notice>;
  const r = await search({ q: topic.query, topic, market, expand: 4, sort: "stores", includeUsed: v?.profile.includeUsed }), cards = r.cards.filter((c) => c.price).slice(0, 10), bad = r.asked.find((a) => !a.ok);
  if (cards.length) return <CardRow cards={cards} />;
  return <p className="text-muted" data-topic={topicKey(topic)}>{bad ? bad.message : "No connected store lists these for your country right now."}</p>;
}

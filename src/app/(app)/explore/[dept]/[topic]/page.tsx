import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { ProductResults } from "@/components/product/results";
import { PageHead } from "@/components/shell/page";
import { buttonClass } from "@/components/ui/button";
import { Notice, Searching } from "@/components/ui/states";
import { browse } from "@/lib/catalog/browse";
import { departmentBySlug, type Topic } from "@/lib/catalog/departments";
import { children, path, topicOfCategory } from "@/lib/catalog/taxonomy";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

type Props = PageProps<"/explore/[dept]/[topic]">;
const find = (dept: string, slug: string): Topic | null => departmentBySlug(dept)?.topics.find((x) => x.slug === slug) ?? topicOfCategory(slug);
export async function generateMetadata({ params }: Props): Promise<Metadata> { const p = await params; return { title: find(p.dept, p.topic)?.label ?? "Explore" }; }

export default async function TopicPage({ params, searchParams }: Props) {
  const p = await params, sp = await searchParams, d = departmentBySlug(p.dept), x = find(p.dept, p.topic);
  if (!d || !x) notFound();
  if (x.dept !== d.slug) permanentRedirect(`/explore/${x.dept}/${x.slug}`);
  const named = d.topics.some((k) => k.slug === x.slug);
  // Our own shelves can cover a whole branch ("Vintage clothing"), where the branch's parts would be beside the point.
  const parts = x.id && (!named || d.topics.filter((k) => k.id === x.id).length === 1) ? children(x.id).slice(0, 24) : [], above = named || !x.id ? [] : path(x.id).slice(1, -1);
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3"><ol className="flex flex-wrap gap-x-2 text-sm text-muted">{[{ href: "/explore", label: "Explore" }, { href: `/explore/${d.slug}`, label: d.label }, ...above.map((c) => ({ href: `/explore/${d.slug}/${c.id}`, label: c.name }))].map((c, i) => <li key={c.href} className="flex gap-2">{i > 0 && <span aria-hidden="true">/</span>}<Link href={c.href} className="hover:text-text">{c.label}</Link></li>)}</ol></nav>
      <PageHead title={x.label} aside={<Link href={`/deals?c=${d.slug}`} className={buttonClass()}>Deals in {d.label.toLowerCase()}</Link>} className={parts.length ? "mb-5" : undefined} />
      {parts.length > 0 && <nav aria-label={`Kinds of ${x.label.toLowerCase()}`} className="scroll-x -mx-5 mb-8 flex gap-2 px-5 md:mx-0 md:flex-wrap md:px-0">{parts.map((c) => <Link key={c.id} href={`/explore/${d.slug}/${c.id}`} className="inline-flex min-h-10 shrink-0 items-center rounded-control border border-line bg-raised px-3.5 text-sm text-soft transition-colors hover:border-edge hover:text-text">{c.name}</Link>)}</nav>}
      <h2 className="sr-only">Products</h2>
      <Suspense key={JSON.stringify(sp)} fallback={<Searching label={`Asking stores about ${x.label === x.label.toUpperCase() ? x.label : x.label.toLowerCase()}`} />}><Products topic={x} sp={sp} /></Suspense>
    </>
  );
}
async function Products({ topic, sp }: { topic: Topic; sp: Awaited<Props["searchParams"]> }) {
  const v = await getViewer(), market = await getMarket();
  if (!(await rateLimit(`browse:${await callerKey(v?.id)}`, 120, 600)).ok) return <Notice tone="warn">You&apos;re browsing very quickly. Wait a few minutes and try again.</Notice>;
  const r = await browse({ q: topic.query, topic, sp, market, includeUsed: v?.profile.includeUsed, sort: "stores" });
  return <ProductResults r={r} market={market} empty="No connected store lists these for your country right now. Try a kind of product near it, or search by name." />;
}

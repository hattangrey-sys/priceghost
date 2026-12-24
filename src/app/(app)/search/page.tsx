import type { Metadata } from "next";
import { after } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ProductResults } from "@/components/product/results";
import { Notice, Searching } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { browse } from "@/lib/catalog/browse";
import { track } from "@/lib/events";
import { formatMoney } from "@/lib/money";
import { parseQuery } from "@/lib/catalog/query";
import { one, paying } from "@/lib/params";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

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
  const v = await getViewer(), market = await getMarket(),  said = parseQuery(q).asking, pay = paying(sp) ?? (said ? { raw: (said / 100).toFixed(2), minor: said } : null);
  if (!(await rateLimit(`search:${await callerKey(v?.id)}`, 90, 600)).ok) return <Notice tone="warn">You&apos;re searching very quickly. Wait a few minutes and try again.</Notice>;
  const r = await browse({ q, sp, market, includeUsed: v?.profile.includeUsed });
  track("search", { mode: r.mode, results: r.cards.length > 0, category: r.topic?.dept ?? r.parsed.category ?? "other" });
  if (v?.profile.personalize && r.mode === "text") after(() => db.insert(t.searchHistory).values({ userId: v.id, query: r.parsed.raw, category: r.topic?.dept ?? r.parsed.category ?? null }).then(() => {}));
  return (
    <ProductResults r={r} market={market} pay={pay}>
      {pay && r.cards.length > 0 && <Notice className="mb-6">Comparing with the {formatMoney(pay.minor, market === "US" ? "USD" : "CAD")} you&apos;re seeing. Open the exact product to get a verdict.</Notice>}
      {r.topic && r.cards.length > 0 && <p className="mb-5 text-soft">Looking for ideas? <Link href={`/explore/${r.topic.dept}/${r.topic.slug}`} className="link">Browse all {r.topic.label.toLowerCase()}</Link></p>}
    </ProductResults>
  );
}

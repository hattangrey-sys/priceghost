import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Suspense } from "react";
import { Ago } from "@/components/product/bits";
import { ProductCard } from "@/components/product/card";
import { CopyCode } from "@/components/product/checkout";
import { LevelTag } from "@/components/product/offers";
import { PageHead, Section } from "@/components/shell/page";
import { buttonClass } from "@/components/ui/button";
import { Retry } from "@/components/ui/retry";
import { EmptyState, Notice, Searching } from "@/components/ui/states";
import { departmentBySlug, DEPARTMENTS, oldLink } from "@/lib/catalog/departments";
import { cn } from "@/lib/cn";
import { missText } from "@/lib/deals/gate";
import { filterDeals, groupDeals, readDealFilters } from "@/lib/deals/page";
import type { DealFilters } from "@/lib/deals/filters";
import { hunt, loadDeals, scanNext, type Deal, type DealsResult, type Shown } from "@/lib/deals/service";
import { formatMoney } from "@/lib/money";
import { one } from "@/lib/params";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getRegion, getViewer } from "@/lib/session";
import { RISK_LABEL } from "@/lib/trust/assess";
import { DealFiltersForm } from "./filters";
export const metadata: Metadata = { title: "Deals" };
export const maxDuration = 60;

export default async function Deals({ searchParams }: PageProps<"/deals">) {
  const sp = await searchParams, v = await getViewer(), want = one(sp.c), dept = departmentBySlug(want) ?? departmentBySlug(oldLink(want)?.split("/")[0]), f = readDealFilters(sp), slug = dept?.slug ?? "";
  const mine = v?.profile.personalize ? DEPARTMENTS.filter((d) => v.profile.interests.includes(d.slug)) : [], all = want === "all";
  const tabs = [...(mine.length ? [{ slug: "", label: "For you" }, { slug: "all", label: "All" }] : [{ slug: "", label: "All" }]), ...DEPARTMENTS], on = dept?.slug ?? (all && mine.length ? "all" : "");
  return (
    <>
      <PageHead title="Deals">Only new products that are clearly cheaper than normal, from a store here that we could check. The store&apos;s own cart has to confirm it. Some days that&apos;s very few. <Link href="/how-it-works" className="link">How we decide</Link></PageHead>
      <nav aria-label="Deal categories" className="scroll-x -mx-5 mb-9 flex gap-1 border-b border-line px-5 md:mx-0 md:flex-wrap md:px-0">{tabs.map((c) => <Link key={c.slug} href={c.slug ? `/deals?c=${c.slug}` : "/deals"} scroll={false} aria-current={on === c.slug ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-2 px-3 transition-colors", on === c.slug ? "border-accent text-text" : "border-transparent text-muted hover:text-text")}>{c.label}</Link>)}</nav>
      <Suspense key={JSON.stringify(sp)} fallback={<Searching label="Comparing stores, then checking their carts" />}><Results slug={on} depts={dept ? [slug] : all ? [] : mine.map((d) => d.slug)} f={f} /></Suspense>
    </>
  );
}

async function Results({ slug, depts, f }: { slug: string; depts: string[]; f: DealFilters }) {
  const v = await getViewer(), market = await getMarket(), region = await getRegion();
  if (!(await rateLimit(`deals:${await callerKey(v?.id)}`, 60, 600)).ok) return <Notice tone="warn">You&apos;re looking very quickly. Wait a few minutes and try again.</Notice>;
  const d = await loadDeals(market, depts, { region });
  if (d.problem) return <EmptyState tone="asleep" title="We couldn't check for deals" action={<Retry />}><p>{d.problem}</p></EmptyState>;
  // Asking stores about offers and searching more kinds of product are slow, so they happen after the page is sent and help the next visit.
  after(async () => {
    const quiet = (what: string) => (e: unknown) => console.error(what, e);
    if ((await rateLimit(`hunt:${market}:${slug}`, 1, 1800)).ok) await hunt([...d.deals, ...d.unconfirmed].map((x) => x.card), market, region).catch(quiet("[hunt]"));
    if ((await rateLimit(`scan:${market}:${slug}`, 1, 60)).ok) await scanNext(market, { dept: depts.length === 1 ? depts[0] : undefined, max: 3, ms: 20_000 }).catch(quiet("[scan]"));
  });
  const money = (n: number) => formatMoney(n, market === "US" ? "USD" : "CAD"), { deals, unconfirmed, used, abroad } = filterDeals(d, f), groups = groupDeals(deals, f);
  const home = market === "CA" ? "Canada" : "the US", nothing = !deals.length && !used.length && !unconfirmed.length && !abroad.length;
  return (
    <>
      <DealFiltersForm f={f} slug={slug} stores={storesIn(d, f)} home={home} />
      <p className="mb-8 text-soft">{d.deals.length ? `${d.deals.length} ${d.deals.length === 1 ? "deal passes" : "deals pass"} every check right now.` : "Nothing passes every check right now."} We&apos;ve compared {d.scanned.toLocaleString("en-CA")} products so far, across {d.topics} of {d.allTopics} kinds. <a href="#rest" className="link">Why the rest didn&apos;t make it</a></p>
      {nothing && <EmptyState title={f.active ? "Nothing fits those filters" : "No deals worth your money right now"} action={f.active ? <Link href={slug ? `/deals?c=${slug}` : "/deals"} className={buttonClass()}>Clear filters</Link> : undefined}><p>{f.active ? "Try fewer filters." : "We'd rather show an empty page than dress up ordinary prices. We search more kinds of product after every visit, so look again later. You can also watch a product and we'll tell you when it drops."}</p></EmptyState>}
      {groups.map((g, i) => <Section key={g.title} title={g.title} aside={g.about} className="mt-12"><DealGrid deals={g.deals} money={money} eager={i === 0} /></Section>)}
      {!f.active && d.coupons.length > 0 && (
        <Section title="Codes that worked when we tried them" className="mt-14"><ul className="grid gap-4 md:grid-cols-2">{d.coupons.map(({ coupon: c, card, shop }) => (
          <li key={c.id} className="panel flex flex-wrap items-center justify-between gap-4 p-5"><div className="min-w-0 flex-1 basis-56"><LevelTag level={c.level} /><p className="mt-2 font-medium">{c.title} at {shop}</p><p className="mt-0.5 text-sm text-muted">Tried on <Link href={`/p/${card.id}?v=${card.variantId}#coupons`} className="link">{card.title.length > 60 ? `${card.title.slice(0, 58)}…` : card.title}</Link>{c.at && <> <Ago iso={new Date(c.at).toISOString()} /></>}</p>{c.restrictions.length > 0 && <p className="mt-1 text-sm text-soft">{c.restrictions.map((r) => r.text).join(". ")}</p>}</div><CopyCode code={c.code!} /></li>))}</ul></Section>
      )}
      {used.length > 0 && <Section title="Used or refurbished, for clearly less than new" className="mt-14"><div className="grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-5 lg:grid-cols-3 xl:grid-cols-4">{used.map((u) => <ProductCard key={u.card.id} card={u.card} note={<p className="text-soft">{u.offer.condition === "refurbished" ? "Refurbished" : "Used"} for {money(u.offer.price!)} at {u.offer.retailer.name}, {u.percent}% less than new</p>} />)}</div></Section>}
      {unconfirmed.length > 0 && <Section title="Good prices we couldn't confirm" aside="These stores' carts didn't answer, so check stock and delivery yourself" className="mt-14"><DealGrid deals={unconfirmed} money={money} /></Section>}
      {abroad.length > 0 && <Section title={`Cheaper, but maybe not from ${home}`} aside="Duty, tax and brokerage fees aren't in these prices" className="mt-14"><div className="grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-5 lg:grid-cols-3 xl:grid-cols-4">{abroad.map((c) => <ProductCard key={c.id} card={c} note={<p className="text-warn">{c.best!.seller.origin === "international" ? `Ships from outside ${home}` : "We can't tell where it ships from"}</p>} />)}</div></Section>}
      {!f.active && d.warnings.length > 0 && (
        <Section title="Discounts that don't hold up" aside="Not recommended. We're showing our reasons" className="mt-14"><ul className="divide-y divide-line rounded-card border border-line">{d.warnings.map((w) => <li key={w.offer.id} className="p-4 sm:px-5"><Link href={`/p/${w.card.id}?v=${w.card.variantId}`} className="link">{w.card.title}</Link><span className="text-muted"> at {w.offer.retailer.name}, {money(w.offer.price!)}</span><p className="mt-1 text-sm text-warn">{w.text}</p></li>)}</ul></Section>
      )}
      <Section title="Why the rest didn't make it" id="rest" className="mt-14 scroll-mt-24"><Rest d={d} home={home} /></Section>
    </>
  );
}

function Rest({ d, home }: { d: Shown; home: string }) {
  const history = d.deals.some((x) => x.card.lowestSeen != null);
  return (
    <div className="panel p-5 sm:p-6">
      {d.misses.length ? <ul className="space-y-1.5 text-soft">{d.misses.map(([k, n]) => <li key={k}><span className="tnum inline-block min-w-12 font-medium text-text">{n}</span>{missText(k, n).replace("Canada", home)}</li>)}</ul> : <p className="text-soft">Everything we compared passed.</p>}
      <p className="measure mt-4 text-sm text-muted">{d.oldest && <>These counts go back to <Ago iso={d.oldest} />. Deals above were priced again just now.</>}{!history && " There's no \u201clowest price ever\u201d list, because the catalogue these prices come from doesn't let us keep past prices without permission."} Amazon, Walmart, Best Buy, Costco and Canadian Tire don&apos;t share their prices with us, so check them too.</p>
    </div>
  );
}

function DealGrid({ deals, money, eager }: { deals: Deal[]; money: (n: number) => string; eager?: boolean }) {
  return <div className="stagger grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-5 lg:grid-cols-3 xl:grid-cols-4">{deals.map((d, i) => {
    const b = d.card.best!, code = d.coupons[0];
    return <ProductCard key={`${d.card.id}${d.card.variantId}`} card={d.card} i={i} eager={eager && i < 4} note={<>
      <p className="font-medium text-accent">{d.percent}% less, saves {money(d.saving)}</p>
      {d.card.usual?.kind === "typical" && d.card.regular && d.card.regular.price > d.card.usual.price * 1.02 && <p className="text-soft">Regular price {money(d.card.regular.price)}, but most stores have come down</p>}
      {d.card.usual?.kind === "regular" && d.card.marketMedian && d.card.marketMedian < d.card.usual.price * 0.97 && <p className="text-soft">Most stores ask about {money(d.card.marketMedian)} right now</p>}
      <p>{b.cart ? <>Confirmed <Ago iso={b.cart.at} /></> : "Listed price only"}{b.cart && (b.shipping == null ? ", delivery not given" : b.shipping === 0 ? ", free delivery" : `, ${money(b.shipping)} delivery`)}</p>
      <p>{RISK_LABEL[b.seller.risk]}</p>
      {code && <p className="text-soft">Code {code.code} may take more off</p>}
    </>} />;
  })}</div>;
}

function storesIn(d: DealsResult, f: DealFilters): [string, string][] {
  const m = new Map([...d.deals, ...d.unconfirmed].map((x) => [x.card.best!.retailer.domain, x.card.best!.retailer.name]));
  if (f.store && !m.has(f.store)) m.set(f.store, f.store);
  return [...m].sort((a, b) => a[1].localeCompare(b[1]));
}

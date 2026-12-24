import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { cache } from "react";
import { ExternalLink, Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { Afterimage } from "@/components/ghost/afterimage";
import { ListButton, ShareButton, WatchButton } from "@/components/product/actions";
import { Ago, CountPrice, ProductImage } from "@/components/product/bits";
import { RefreshOnce, RegionPicker, ReportButton, ShareCode } from "@/components/product/checkout";
import { CompareToggle } from "@/components/product/compare";
import { HistoryChart } from "@/components/product/history-chart";
import { CouponList, FinalPrice, SellerNote } from "@/components/product/offers";
import { PriceCheck } from "@/components/product/price-check";
import { ScoreScale } from "@/components/product/score";
import { Section } from "@/components/shell/page";
import { buttonClass } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { mayPayUs } from "@/lib/affiliate";
import { departmentBySlug } from "@/lib/catalog/departments";
import { factsFor, unitPrice } from "@/lib/catalog/facts";
import { getProduct, search, type Offer, type ProductView } from "@/lib/catalog/service";
import { findTopic, topicOfCategory } from "@/lib/catalog/taxonomy";
import { cn } from "@/lib/cn";
import { checkCoupons, checkStores, finalPrices, shortlist } from "@/lib/deals/final";
import { track } from "@/lib/events";
import { rankAlternatives } from "@/lib/intel/compare";
import { formatMoney } from "@/lib/money";
import { one, paying } from "@/lib/params";
import { REGIONS, type Region } from "@/lib/pricing";
import { getMarket, getRegion, getViewer } from "@/lib/session";
import type { Market } from "@/lib/sources/types";

export const maxDuration = 60;

export async function generateMetadata({ params }: PageProps<"/p/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return {};
  const [p] = await db.select({ title: t.products.title }).from(t.products).where(eq(t.products.id, id));
  return p ? { title: p.title.slice(0, 70), description: `Is ${p.title} a good price today? See every store we checked and the Ghost Score.`, robots: { index: false } } : {};
}

export default async function ProductPage({ params, searchParams }: PageProps<"/p/[id]">) {
  const { id } = await params, sp = await searchParams, vid = one(sp.v), pay = paying(sp);
  if (!z.uuid().safeParse(id).success) notFound();
  const v = await getViewer(), market = await getMarket(), region = await getRegion();
  const p = await getProduct(id, market, { variantId: vid, includeUsed: v?.profile.includeUsed, region: region.code });
  if (!p) notFound();
  const cur = p.variant, best = cur.best, money = (n: number) => formatMoney(n, p.currency);
  const [watch, watchlists, lists] = v ? await Promise.all([
    db.select().from(t.watchItems).where(and(eq(t.watchItems.userId, v.id), eq(t.watchItems.variantId, cur.id), eq(t.watchItems.market, market))).then((r) => r[0] ?? null),
    db.select({ id: t.watchlists.id, name: t.watchlists.name }).from(t.watchlists).where(eq(t.watchlists.userId, v.id)).orderBy(t.watchlists.createdAt),
    db.select({ id: t.ghostLists.id, name: t.ghostLists.name }).from(t.ghostLists).where(eq(t.ghostLists.userId, v.id)).orderBy(t.ghostLists.createdAt),
  ]) : [null, [], []];
  track(one(sp.from) === "alert" ? "alert_click" : "product_view", { scored: cur.score.status === "scored" });
  if (v?.profile.personalize) after(() => db.insert(t.productViews).values({ userId: v.id, productId: id }).onConflictDoUpdate({ target: [t.productViews.userId, t.productViews.productId], set: { viewedAt: new Date() } }).then(() => {}));

  const doubtful = best?.seller.risk === "elevated" || best?.seller.risk === "counterfeit";
  const wary = !!cur.split || doubtful || (cur.score.status === "scored" && cur.score.tooLow); // we show it, but don't push it
  const typical = best && cur.usual && cur.usual.price > best.price! * 1.02 ? cur.usual.price : null, over = cur.passedOver;
  const groups = {
    exact: cur.offers.filter((o) => o.matchType === "exact" && (o.condition === "new" || o.condition === "unknown")),
    used: cur.offers.filter((o) => o.matchType === "exact" && (o.condition === "used" || o.condition === "refurbished")),
    similar: cur.offers.filter((o) => o.matchType === "similar"),
  };
  const kind = kindOf(p), dept = departmentBySlug(kind?.dept ?? p.category), facts = factsFor({ title: p.title, category: p.category, categoryId: p.categoryId, description: p.description, specs: p.specs, options: cur.options });
  const unit = best && unitPrice({ title: p.title, variantLabel: cur.label, category: p.category, categoryId: p.categoryId }, best.price!);
  const path = `/p/${id}?v=${cur.id}`;
  return (
    <>
      {p.refreshError && <Notice tone="warn" className="mb-6">{p.refreshError} Prices marked old may have changed.</Notice>}
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_1fr] xl:gap-x-16">
        <div>
          <ProductImage src={p.imageUrl} alt={p.title} eager className="aspect-[4/3] w-full lg:aspect-square" />
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {(kind || dept) && <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap gap-x-2 text-sm text-muted">{dept && <Link href={`/explore/${dept.slug}`} className="hover:text-text">{dept.label}</Link>}{kind && <><span aria-hidden="true">/</span><Link href={`/explore/${kind.dept}/${kind.slug}`} className="hover:text-text">{kind.label}</Link></>}</nav>}
          {p.brand && <p className="text-muted">{p.brand}</p>}
          <h1 className="mt-1 text-2xl leading-tight break-words sm:text-[2rem]">{p.title}</h1>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-muted">
            {p.rating ? <span className="inline-flex items-center gap-1.5"><Star size={15} className="fill-current" aria-hidden="true" />{p.rating.value.toFixed(1)} from {p.rating.count.toLocaleString("en-CA")} reviews</span> : <span>No ratings yet</span>}
            {p.model && <span>Model {p.model}</span>}
          </div>
          {p.variants.length > 1 && <Options p={p} money={money} />}
          <div className="mt-8 border-t border-line pt-8">
            {best ? (
              <>
                <p className="text-soft">{wary ? "Lowest price at" : "Best price at"} <strong className="font-medium text-text">{best.retailer.name}</strong></p>
                <p className="mt-6 text-[3.5rem] sm:text-7xl">{typical ? <Afterimage now={money(best.price!)} before={money(typical)} /> : <span className="price"><CountPrice value={best.price!} currency={p.currency} /></span>}</p>
                <p className="mt-4 text-soft">{typical && <>{cur.usual!.kind === "regular" ? "Regularly" : "Typically"} {money(typical)}, so {money(typical - best.price!)} less. </>}<Shipping o={best} money={money} />{unit && ` That's ${money(unit.price)} ${unit.per === "each" ? "each" : `per ${unit.per}`}.`}</p>
                <p className="mt-1 text-sm text-muted">{best.condition === "unknown" ? "Condition not stated" : best.condition === "new" ? "New" : `${best.condition[0].toUpperCase()}${best.condition.slice(1)}`}, {best.availability === "in_stock" ? "in stock" : best.availability === "preorder" ? "preorder" : best.availability === "backorder" ? "on backorder" : "stock not confirmed"}. {best.cart ? <>Confirmed in the store&apos;s cart <Ago iso={best.cart.at} /></> : <>Listing checked <Ago iso={best.verifiedAt} />, not confirmed in the store&apos;s cart</>}.</p>
                <div className="mt-1"><SellerNote seller={best.seller} name={best.retailer.name} /></div>
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <a href={`/go/${best.id}`} target="_blank" rel="nofollow noopener sponsored" className={buttonClass({ variant: wary ? "secondary" : "primary", size: "lg" })}>Go to {best.retailer.name}<ExternalLink size={17} aria-hidden="true" /></a>
                  <WatchButton size="lg" variantId={cur.id} title={p.title} price={best.price} currency={p.currency} signedIn={!!v} lists={watchlists} watch={watch} suggest={cur.stats && cur.stats.low < best.price! ? cur.stats.low : null} />
                </div>
                <p className="mt-3 text-sm text-muted">{mayPayUs(best.source) ? "We may earn a commission if you buy here. It never changes the order or the score." : "We don't earn anything from this link."}</p>
              </>
            ) : (
              <>
                <p className="font-display text-2xl">No current price</p>
                <p className="mt-2 text-soft">{groups.exact.length ? "No store we checked has this version in stock right now." : groups.used.length ? "No store we checked sells this version new. Used and refurbished offers are below." : "We don't have a current offer for this exact version."} Watch it and we&apos;ll tell you when one appears.</p>
                <div className="mt-6"><WatchButton variant="primary" variantId={cur.id} title={p.title} price={null} currency={p.currency} signedIn={!!v} lists={watchlists} watch={watch} /></div>
              </>
            )}
            {over && <Notice className="mt-5"><strong className="font-medium text-text">{over.offer.retailer.name}</strong> asks {money(over.offer.price!)}, but {over.why === "abroad" ? "it ships from outside " + (market === "CA" ? "Canada" : "the US") + ". Duty, tax and a brokerage fee can wipe out the difference, and returns are harder." : over.why === "origin" ? "we couldn't tell where it ships from. An order from abroad can add duty, tax and a brokerage fee." : "we know too little about the seller to suggest it."}</Notice>}
            <div className="mt-5 flex flex-wrap gap-2"><ListButton variantId={cur.id} lists={lists} signedIn={!!v} /><CompareToggle label item={{ id, title: p.title, imageUrl: p.imageUrl }} /><ShareButton title={p.title} path={path} code={v?.profile.referralCode} /><ReportButton variantId={cur.id} stores={cur.offers.filter((o) => o.price != null).map((o) => ({ listingId: o.id, name: `${o.retailer.name}, ${money(o.price!)}` }))} /></div>
          </div>
          <section aria-label="Verdict" className="panel mt-8 p-5 sm:p-7">
            {cur.score.status === "scored" ? <ScoreScale score={cur.score} /> : <h2 className={cn("text-xl", cur.split && "text-warn")}>{cur.split ? "Be careful with this one" : "Unverified offer"}</h2>}
            <p className="mt-6 text-soft">{cur.verdict}</p>
            {cur.score.status === "scored" && cur.score.wait && <p className="mt-3 text-soft"><strong className="font-medium text-text">Consider waiting.</strong> It has dropped lower than this more than once lately. That&apos;s a pattern, not a promise.</p>}
            {(cur.score.status === "scored" || cur.score.missing.length > 0) && (
              <details className="group mt-5 border-t border-line pt-4">
                <summary className="flex min-h-8 items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">How we got this<span aria-hidden="true" className="text-muted transition-transform group-open:rotate-45">+</span></summary>
                <div className="mt-3 space-y-3 text-[0.9375rem]">
                  {cur.score.status === "scored" && <><dl className="space-y-2">{cur.score.parts.map((x) => <div key={x.key} className="flex justify-between gap-4"><dt className="text-soft">{x.label}<span className="block text-sm text-muted">{x.note}</span></dt><dd className="tnum shrink-0">{x.score}</dd></div>)}</dl><p className="text-muted">Confidence: {cur.score.confidence}. {cur.score.confidence !== "high" && "More evidence would raise it."}</p></>}
                  {cur.score.missing.length > 0 && <div><p className="font-medium">What we don&apos;t know</p><ul className="mt-1 list-disc pl-5 text-muted">{cur.score.missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                  <Link href="/how-it-works" className="link">Read the full method</Link>
                </div>
              </details>
            )}
          </section>
        </div>
        <section id="check" aria-labelledby="check-h" className="panel scroll-mt-24 self-start p-5 sm:p-7 lg:col-start-1 lg:row-start-2">
          <h2 id="check-h" className="text-xl">Seeing a different price?</h2>
          <p className="mt-2 mb-5 text-soft">In a store, or on another site? Enter what they&apos;re asking and we&apos;ll judge it against the prices here.</p>
          <PriceCheck key={cur.id} productId={id} variantId={cur.id} initial={pay?.raw} />
        </section>
      </div>

      {shortlist(cur.offers).length > 0 && <>
        <Section title="What you'd really pay" id="final" className="mt-16" aside={<RegionPicker value={region.code} regions={REGIONS[market].map(({ code, name }) => ({ code, name }))} />}><Suspense key={`f${cur.id}${region.code}`} fallback={<Checking text="Asking the stores' carts for the real price, stock and delivery" />}><Final id={id} variantId={cur.id} market={market} region={region} /></Suspense></Section>
        <Section title="Coupons and offers" id="coupons" aside={<Link href="/how-it-works#coupons" className="link">What the labels mean</Link>}><Suspense key={`c${cur.id}${region.code}`} fallback={<Checking text="Asking stores what offers they have, and trying any codes" />}><Coupons id={id} variantId={cur.id} market={market} region={region} signedIn={!!v} /></Suspense></Section>
      </>}

      {facts && <Section title="Check before you buy" id="facts" aside="Read from what stores wrote">
        <div className="panel p-5 sm:p-6">
          <dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{facts.list.map((f) => <div key={f.label}><dt className="text-sm text-muted">{f.label}</dt><dd className={cn("mt-0.5 break-words", f.value ? "font-medium" : "text-warn")}>{f.value ?? "Not stated"}{f.why && (!f.value || f.label === "Fits") && <span className="mt-0.5 block text-sm font-normal text-muted">{f.why}</span>}</dd></div>)}</dl>
          {facts.note && <p className="measure mt-5 border-t border-line pt-4 text-[0.9375rem] text-soft">{facts.note}</p>}
        </div>
      </Section>}

      <Section title="Where to buy" id="stores" className="mt-16" aside={groups.exact.length > 1 && "Commission plays no part in the order."}>
        {groups.exact.length ? <Offers list={groups.exact} bestId={best?.id} money={money} preferred={v?.profile.preferredRetailers ?? []} /> : <p className="text-muted">No store we can check lists this version new.</p>}
        {groups.used.length > 0 && <><h3 className="mt-10 mb-3 text-lg">Used and refurbished</h3><Offers list={groups.used} bestId={best?.id} money={money} preferred={[]} /></>}
        {groups.similar.length > 0 && <><h3 className="mt-10 mb-1 text-lg">Possibly a different version</h3><p className="mb-3 text-muted">These listings don&apos;t clearly match, so they don&apos;t count toward the score. Read the store&apos;s page before you buy.</p><Offers list={groups.similar} money={money} preferred={[]} /></>}
      </Section>

      <Section title="Price history" aside={cur.history.length >= 2 && "The best price we found each day"}>
        {cur.history.length >= 2 ? <div className="panel p-4 sm:p-6">
          {cur.stats && <dl className="mb-6 grid grid-cols-3 gap-4">{([["Lowest", cur.stats.low], ["Average", cur.stats.average], ["Highest", cur.stats.high]] as const).map(([k, n]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="price mt-1.5 text-xl sm:text-2xl">{money(n)}</dd></div>)}</dl>}
          <HistoryChart points={cur.history} currency={p.currency} limitDays={v?.limits.historyDays ?? 90} planNote={<>Longer periods are part of <Link href="/plus" className="link">Plus</Link>.</>} />
        </div> : <div className="panel p-6 text-soft"><p className="font-medium text-text">{p.historyAllowed ? "We've only just started watching this one" : "No history for this product"}</p><p className="measure mt-1 text-muted">{p.historyAllowed ? "The chart appears once we've checked it on two or more days. We won't fill it with guesses." : "The store catalogue this comes from doesn't let us keep past prices without permission. We'd rather show nothing than invent a chart."}</p></div>}
      </Section>

      {best && <Suspense fallback={<Section title="Cheaper alternatives"><div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-32" /><Skeleton className="h-32" /></div></Section>}><Alternatives p={p} price={best.price!} market={market} /></Suspense>}

      {(p.specs.length > 0 || p.features.length > 0 || p.description) && (
        <Section title="Details" aside="As listed by stores">
          <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
            <div className="space-y-4 text-soft">{p.description && <p className="measure whitespace-pre-line">{clip(p.description.split("\n").slice(0, 14).join("\n"), 700)}</p>}{p.features.length > 0 && <ul className="list-disc space-y-1 pl-5">{p.features.slice(0, 10).map((f) => <li key={f}>{f}</li>)}</ul>}</div>
            {p.specs.length > 0 && <dl>{p.specs.slice(0, 24).map((s) => <div key={s.name} className="grid grid-cols-[2fr_3fr] gap-4 border-t border-line py-2.5 first:border-t-0"><dt className="text-muted">{s.name}</dt><dd className="break-words">{s.value}</dd></div>)}</dl>}
          </div>
        </Section>
      )}
    </>
  );
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/** One row per option. Each choice keeps the others as they are. */
function Options({ p, money }: { p: ProductView; money: (n: number) => string }) {
  const cur = p.variant, same = (a: { name: string; label: string }[], b: { name: string; label: string }[], skip: string) => a.length === b.length && a.every((o) => o.name === skip || b.some((x) => x.name === o.name && x.label === o.label));
  const rows = cur.options.map((axis) => ({ name: axis.name, items: p.variants.filter((x) => x.options.some((o) => o.name === axis.name) && same(x.options, cur.options, axis.name)).map((x) => ({ ...x, text: x.options.find((o) => o.name === axis.name)!.label })) })).filter((r) => r.items.length > 1);
  // Stores that describe their options differently still need to be reachable.
  const shown = new Set(rows.flatMap((r) => r.items.map((x) => x.id))), rest = p.variants.filter((x) => !shown.has(x.id) && x.stores > 0 && x.id !== cur.id);
  if (rest.length) rows.push({ name: rows.length ? "Other versions" : "Versions", items: rest.map((x) => ({ ...x, text: x.label })) });
  return <div className="mt-6 space-y-4">{rows.map((r) => (
    <nav key={r.name} aria-label={r.name}><p className="mb-2 text-sm text-muted">{r.name}</p><div className="flex flex-wrap gap-2">{r.items.map((x) => (
      <Link key={x.id} scroll={false} prefetch={false} href={`/p/${p.id}?v=${x.id}`} aria-current={x.id === cur.id ? "true" : undefined} className={cn("grid min-h-11 min-w-11 content-center rounded-control border px-3.5 py-1.5 text-sm transition-colors", x.id === cur.id ? "border-accent bg-accent/8" : "border-edge text-soft hover:bg-hover")}>
        <span>{x.text}</span>{x.from != null && <span className="tnum text-muted">{money(x.from)}</span>}</Link>))}</div></nav>))}</div>;
}

const Shipping = ({ o, money }: { o: Offer; money: (n: number) => string }) => <>{o.shipping == null ? "Shipping isn't published, so check it at the store." : o.shipping === 0 ? "Free shipping." : `${money(o.shipping)} shipping, ${money(o.total!)} in total.`}</>;

function Offers({ list, bestId, money, preferred }: { list: Offer[]; bestId?: string; money: (n: number) => string; preferred: string[] }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">
      {list.map((o) => {
        const old = o.freshness !== "current", out = o.availability === "out_of_stock";
        return (
          <li key={o.id} className={cn("grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 p-4 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem_auto] sm:px-5", o.id === bestId && "bg-card")}>
            <span aria-hidden="true" className={cn("grid size-10 place-items-center rounded-control border font-display text-lg", o.id === bestId ? "border-accent text-accent" : "border-line text-muted")}>{o.retailer.name[0]?.toUpperCase()}</span>
            <div className="min-w-0"><p className="truncate font-medium">{o.retailer.name}{preferred.includes(o.retailer.domain) && <span className="ml-2 text-sm font-normal text-accent">Your store</span>}</p><p className="truncate text-sm text-muted">{out ? "Out of stock" : o.availability === "in_stock" ? "In stock" : "Stock not confirmed"}{o.sellerRating != null && `, ${o.sellerRating.toFixed(0)}% positive`}{o.condition !== "new" && o.condition !== "unknown" && `, ${o.condition}`}{o.id === bestId && ", our pick"}</p><SellerNote seller={o.seller} name={o.retailer.name} /></div>
            <p className="col-span-2 col-start-2 text-sm text-muted sm:col-span-1 sm:col-start-3 max-sm:row-start-2">{o.price != null && (o.shipping == null ? "Shipping not published" : o.shipping === 0 ? "Free shipping" : `${money(o.shipping)} shipping`)}{o.seller.origin === "international" ? <span className="block text-warn">Ships from abroad. Duty and tax can be extra</span> : o.seller.origin === "unknown" && <span className="block">We can&apos;t tell where it ships from</span>}{o.suspicious && <span className="block text-warn">{o.suspicious === "store" ? "This store often asks far less than everyone else, so we left it out. Check it carefully." : "Far below most other stores. It could be a fake shop, a copy or a mistake, so we left it out."}</span>}{o.claim?.verdict === "inflated" && <span className="block text-warn">Claims {o.claim.claimedPercent}% off, which looks inflated. {o.claim.reason}</span>}{o.claim?.verdict === "supported" && <span className="block text-soft">{o.claim.claimedPercent}% off, and the regular price checks out</span>}{o.claim?.verdict === "unverified" && <span className="block">Claims {o.claim.claimedPercent}% off. We can&apos;t confirm it</span>}</p>
            <p className="text-right max-sm:col-start-3 max-sm:row-start-1">{o.price == null ? <span className="text-sm text-muted">Expired</span> : <span className={cn("price text-xl", (old || out) && "text-muted")}>{money(o.price)}</span>}{old && o.price != null && <span className="block text-xs text-warn"><Ago iso={o.verifiedAt} /></span>}</p>
            <a href={`/go/${o.id}`} target="_blank" rel="nofollow noopener sponsored" aria-label={`Visit ${o.retailer.name}`} className={buttonClass({ size: "sm" }, "max-sm:col-span-2 max-sm:col-start-2 max-sm:mt-2 max-sm:justify-self-start")}>Visit</a>
          </li>
        );
      })}
    </ul>
  );
}

const Checking = ({ text }: { text: string }) => <div role="status"><p className="mb-4 text-soft">{text}</p><Skeleton className="h-44" /></div>;
/** The live checks, shared by both sections so each store is asked once per page. */
const ask = cache(async (id: string, variantId: string, market: Market, regionCode: string) => {
  const region = REGIONS[market].find((r) => r.code === regionCode)!, load = () => getProduct(id, market, { variantId, region: regionCode, refresh: false });
  const first = await load();
  if (!first) return null;
  const changed = await checkStores(first.variant.offers, variantId, market, region);
  return { p: changed ? (await load())! : first, changed };
});
async function Final({ id, variantId, market, region }: { id: string; variantId: string; market: Market; region: Region }) {
  const a = await ask(id, variantId, market, region.code);
  if (!a) return null;
  const plans = await finalPrices(a.p.variant.offers, variantId, market, region), money = (n: number) => formatMoney(n, a.p.currency);
  return <>{plans.length ? <FinalPrice plans={plans} money={money} region={region} /> : <p className="text-muted">Every store we asked says it&apos;s sold out.</p>}{a.changed && <RefreshOnce on={`stores:${variantId}:${region.code}`} />}</>;
}
async function Coupons({ id, variantId, market, region, signedIn }: { id: string; variantId: string; market: Market; region: Region; signedIn: boolean }) {
  const a = await ask(id, variantId, market, region.code);
  if (!a) return null;
  const learned = await checkCoupons(a.p.variant.offers, variantId, market, region), plans = await finalPrices(a.p.variant.offers, variantId, market, region);
  return (
    <>
      <CouponList plans={plans} variantId={variantId} money={(n) => formatMoney(n, a.p.currency)} empty={<><p className="font-medium text-text">No offers found</p><p className="measure mt-1 text-muted">None of the stores we asked list a code or promotion for this right now. We&apos;d rather say so than show codes that might not work.</p></>} />
      <div className="mt-4 flex flex-wrap items-center gap-4"><ShareCode signedIn={signedIn} stores={plans.map((x) => ({ listingId: x.offer.id, name: x.offer.retailer.name }))} /><p className="text-sm text-muted">Know one we missed?</p></div>
      {learned > 0 && <RefreshOnce on={`codes:${variantId}:${region.code}`} />}
    </>
  );
}

/** The shelf this product belongs on, from the store's own category or else from what its name ends in. */
const kindOf = (p: { title: string; categoryId: string | null }) => { const own = p.categoryId ? topicOfCategory(p.categoryId) : null, main = own && departmentBySlug(own.dept)?.topics.filter((x) => x.id === own.id); return (main?.length === 1 ? main[0] : own) ?? findTopic(p.title.split(/\s[-–|]\s|,|\(/)[0]); };

async function Alternatives({ p, price, market }: { p: ProductView; price: number; market: "CA" | "US" }) {
  const topic = kindOf(p);
  if (!topic) return null;
  const r = await search({ q: topic.query, topic, market, pages: 2, expand: 6 }).catch(() => null);
  const pool = (r?.cards ?? []).filter((c) => c.price && !c.split && c.best?.seller.origin !== "international").map((c) => ({ ...c, price: c.price! }));
  const alts = rankAlternatives({ id: p.id, title: p.title, price, rating: p.rating, specs: p.specs }, pool, (n) => formatMoney(n, p.currency)).slice(0, 4);
  if (!alts.length) return null;
  return (
    <Section title="Cheaper alternatives" aside="Different products, picked for a reason">
      <ul className="grid gap-4 md:grid-cols-2">{alts.map((a) => (
        <li key={a.id} className="panel relative flex gap-4 p-4 transition-colors hover:bg-hover">
          <ProductImage src={a.imageUrl} alt="" className="size-24 shrink-0 rounded-control" />
          <div className="min-w-0"><h3 className="line-clamp-2 font-sans text-[0.9375rem] font-normal tracking-normal"><Link href={`/p/${a.id}?v=${a.variantId}`} className="after:absolute after:inset-0 after:rounded-card">{a.title}</Link></h3><p className="price mt-2.5 text-xl">{formatMoney(a.price, p.currency)}</p><ul className="mt-2 text-sm text-soft">{a.reasons.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </li>))}</ul>
    </Section>
  );
}

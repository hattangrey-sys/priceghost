import Link from "next/link";
import { Suspense } from "react";
import { Afterimage } from "@/components/ghost/afterimage";
import { PriceLine } from "@/components/ghost/price-line";
import { SearchBar } from "@/components/product/search-bar";
import { Waitlist } from "@/components/shell/waitlist";
import { ButtonLink } from "@/components/ui/button";
import { billingConfigured } from "@/lib/billing";
import { FAQ } from "@/lib/faq";
import { formatMoney } from "@/lib/money";
import { PLANS, PRICE } from "@/lib/plans";

export default function Landing() {
  const m = (n: number) => formatMoney(n, PRICE.currency);
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="relative z-10 mx-auto max-w-7xl px-5 pt-10 md:px-8 md:pt-16">
          <h1 className="max-w-4xl text-[clamp(2.9rem,8.4vw,6.75rem)] leading-[0.98] tracking-[-0.04em]">The best price doesn&apos;t <Afterimage size="wide" className="[font-weight:inherit] leading-[inherit]! tracking-[inherit]!" now="hide." before="hide." /></h1>
          <p className="mt-7 max-w-xl text-lg text-soft sm:text-xl">Tell us what you&apos;re about to buy. We compare live prices from stores that ship in Canada and tell you, in plain words, whether to pay it.</p>
          <div className="mt-9 max-w-2xl"><Suspense fallback={<div className="h-32" />}><SearchBar big paying id="hero-q" /></Suspense></div>
        </div>
        <PriceLine className="-mt-6 block w-[190%] max-w-none -translate-x-[33%] sm:-mt-24 sm:w-full sm:translate-x-0 lg:-mt-52" />
      </section>

      <section className="mx-auto max-w-7xl px-5 pt-20 md:px-8 md:pt-28">
        <div className="grid items-center gap-x-16 gap-y-12 lg:grid-cols-2">
          <div><h2 className="text-4xl sm:text-5xl">A sale sign isn&apos;t evidence</h2><p className="mt-5 max-w-lg text-lg text-soft">Stores can write any &ldquo;was&rdquo; price they like. We don&apos;t take their word for it. We judge the price against what other stores charge for the same product today.</p><p className="mt-4 max-w-lg text-lg text-soft">If the regular price looks inflated, we say so. If we don&apos;t have enough to go on, we say that too.</p><p className="mt-7"><Link href="/how-it-works" className="link">See exactly how the Ghost Score works</Link></p></div>
          <figure className="panel p-6 sm:p-9">
            <div className="flex items-baseline justify-between gap-4 text-muted"><span>Sticker says</span><span className="tnum">&ldquo;60% off&rdquo;</span></div>
            <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-line pt-4 text-muted"><span>Its &ldquo;regular&rdquo; price</span><span className="tnum">$199.99</span></div>
            <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-line pt-4"><span>What other stores charge</span><span className="tnum">$84.99</span></div>
            <div className="mt-10 border-t border-line pt-10"><p className="text-6xl sm:text-7xl"><Afterimage now="$79.99" before="$84.99" /></p><p className="mt-5 text-soft">Really <strong className="font-medium text-accent">6% less</strong> than usual. A fair price, not a 60% deal.</p></div>
            <figcaption className="mt-8 text-sm text-muted">An illustration with made-up numbers, to show how we read a discount.</figcaption>
          </figure>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pt-28 md:px-8 md:pt-36">
        <h2 className="max-w-3xl text-4xl sm:text-5xl">Wherever you find it, check it first</h2>
        <dl className="mt-12 grid gap-x-12 md:grid-cols-2">{([
          ["Standing in a store", "Scan the barcode, then type the shelf price. You get a verdict before you reach the till.", "/scan", "Scan something"],
          ["Looking at a product page", "Paste the link. We find the same product elsewhere and add up shipping where stores publish it.", "/home", "Paste a link"],
          ["Not in a hurry", `Watch up to ${PLANS.free.tracked} products free and set the price you'd pay. We tell you when it drops that far.`, "/watchlist", "Start a watchlist"],
          ["Buying several things", "Put them on one list. We work out which stores make the whole order cheapest, not only each item.", "/lists", "Make a list"],
          ["Not sure what to get", "Describe it and give a budget. The assistant looks at live prices and tells you what it would pick.", "/assistant", "Ask the assistant"],
          ["Just looking", "Browse prices that score well today, with the reason beside each one.", "/deals", "See today's deals"],
        ] as const).map(([k, d, h, l]) => <div key={k} className="border-t border-line py-7"><dt className="font-display text-2xl">{k}</dt><dd className="mt-2 max-w-md text-soft">{d} <Link href={h} className="link whitespace-nowrap">{l}</Link></dd></div>)}</dl>
      </section>

      <section className="mx-auto max-w-7xl px-5 pt-28 md:px-8 md:pt-36">
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[1fr_1.2fr]"><h2 className="text-4xl sm:text-5xl">Free to know. Pay only to track more</h2>
          <div><div className="grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2"><div className="bg-ink p-7"><h3 className="text-xl">Free</h3><p className="price mt-5 text-4xl">$0</p><p className="mt-4 text-soft">Every score, discount check and comparison. {PLANS.free.tracked} tracked products, checked daily.</p></div><div className="bg-card p-7"><h3 className="text-xl text-accent">Plus</h3><p className="price mt-5 text-4xl">{m(PRICE.monthly)}<span className="ml-1.5 font-sans text-base font-normal tracking-normal text-muted">a month</span></p><p className="mt-4 text-soft">{PLANS.plus.tracked} tracked products, checked every six hours. Or {m(PRICE.yearly)} a year.</p></div></div>
            <div className="mt-6 flex flex-wrap gap-3"><ButtonLink href="/signup" variant="primary">Create a free account</ButtonLink><ButtonLink href="/plus">Compare plans</ButtonLink></div></div></div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pt-28 md:px-8 md:pt-36">
        <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.6fr]"><h2 className="text-4xl">Fair questions</h2><div className="divide-y divide-line border-y border-line">{FAQ.slice(0, 5).map((f) => <details key={f.q} className="group"><summary className="flex min-h-16 items-center justify-between gap-6 py-4 text-lg [&::-webkit-details-marker]:hidden">{f.q}<span aria-hidden="true" className="text-2xl text-muted transition-transform group-open:rotate-45">+</span></summary><p className="measure pb-6 text-soft">{f.a}</p></details>)}</div></div>
      </section>

      {!billingConfigured() && <section className="mx-auto max-w-7xl px-5 pt-28 md:px-8"><div className="panel grid items-center gap-x-12 gap-y-6 p-7 sm:p-10 lg:grid-cols-2"><div><h2 className="text-3xl">Plus opens soon</h2><p className="mt-2 text-soft">One email when Plus opens. Nothing else.</p></div><Waitlist label="Notify me" /></div></section>}
    </>
  );
}

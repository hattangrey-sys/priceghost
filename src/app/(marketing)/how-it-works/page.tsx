import type { Metadata } from "next";
import { RULES } from "@/lib/intel/score";
export const metadata: Metadata = { title: "How it works", description: "How PriceGhost matches products, checks discounts and calculates the Ghost Score." };
export default function Page() {
  const w = RULES.weights;
  return (
    <article className="prose-pg mx-auto max-w-3xl px-5 pt-14 md:px-8">
      <h1 className="text-5xl text-text">How we judge a price</h1>
      <p className="text-lg">The Ghost Score runs from 0 to 100. It compares one price with real prices for the same product. No AI is involved, and the same inputs always give the same score.</p>
      <h2>First, make sure it&apos;s the same product</h2>
      <p>We match on barcode, then on brand and model number. Colour, size, storage and region have to agree. If a listing is close but not certain, we show it separately and leave it out of the score. Used and refurbished items are never mixed with new ones.</p>
      <h2>Then, what goes into the score</h2>
      <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Score weights"><table className="w-full min-w-[34rem] text-left"><thead><tr className="text-muted"><th className="py-2 pr-4 font-normal">Evidence</th><th className="py-2 pr-4 font-normal">Weight</th><th className="py-2 font-normal">How it&apos;s scored</th></tr></thead><tbody className="align-top">
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">Other stores today</th><td className="py-3 pr-4">{w.market}</td><td className="py-3">Against the middle price elsewhere. Level is 50, 20% under is 100, 20% over is 0.</td></tr>
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">Its own history</th><td className="py-3 pr-4">{w.history}</td><td className="py-3">Two thirds against its average, one third where it sits between its low and high.</td></tr>
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">The discount claim</th><td className="py-3 pr-4">{w.claim}</td><td className="py-3">80 if the regular price is believable, 15 if it looks inflated. Skipped if we can&apos;t tell.</td></tr>
      </tbody></table></div>
      <p>When a piece is missing, the others share its weight. We need at least {RULES.minStores + 1} stores in total, or {RULES.minHistoryDays} days of prices spread over {RULES.minHistorySpan} days. Otherwise there is no score.</p>
      <h2>What the words mean</h2>
      <ul>
        <li><strong>Exceptional Deal</strong>: 88 or more, with at least {RULES.exceptionalNeedsSpan} days of history. Without history a score can&apos;t pass {RULES.capWithoutHistory}. A price far below every other store can&apos;t pass {RULES.capTooLow} until its history backs it up, because it&apos;s often damaged stock or a mistake.</li>
        <li><strong>Great Deal</strong>: 74 or more. <strong>Good Deal</strong>: 60 or more. <strong>Fair Price</strong>: 38 or more.</li>
        <li><strong>Overpriced</strong>: under 38.</li>
        <li><strong>Wait for a Better Price</strong>: this product has dropped lower at least twice in the past month or more, and today isn&apos;t one of those times. It describes a pattern. It doesn&apos;t predict the next drop.</li>
      </ul>
      <h2>Checking a discount</h2>
      <p>A &ldquo;60% off&rdquo; sticker compares today with a regular price the store chose. We compare that regular price with what other stores charge, and with the highest price we&apos;ve recorded. If nobody sells near it, we call it inflated. If the evidence is thin, we say we can&apos;t confirm it. That isn&apos;t an accusation, since a store may know something we don&apos;t.</p>
      <p>We also watch for prices that don&apos;t add up. If a few stores ask far less than most others, we set them aside and say so. If the stores split into two camps and we can&apos;t tell which is right, we give no score and tell you to check the seller. A store that undercuts everyone on several products stops counting. This is a warning sign, not proof that a store is dishonest.</p>
      <h2>Where prices come from</h2>
      <p>From official catalogues, retailer APIs and affiliate feeds that allow this use. We don&apos;t scrape sites that haven&apos;t agreed to it. Each source sets how long a price can be shown, and once that passes we ask again or stop showing it.</p>
      <h2>What we can&apos;t see</h2>
      <ul><li>Stores that don&apos;t share their catalogue, including some of the largest.</li><li>Member prices, coupons, in-store specials and trade-ins.</li><li>Shipping, when a store doesn&apos;t publish it. We say so and leave it out of the total.</li><li>Sales tax, which depends on your province.</li></ul>
      <h2 id="money">How we make money</h2>
      <p>From Plus, and from commission on some store links. Those links are labelled beside the button. Commission isn&apos;t an input to matching, scoring or sorting.</p>
      <h2>Where AI is used</h2>
      <p>To recognise products in photos and to write the assistant&apos;s answers. Every price in an answer has to come from our own lookups, and we check the text against them and warn you if a figure doesn&apos;t match.</p>
    </article>
  );
}

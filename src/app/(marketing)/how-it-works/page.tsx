import type { Metadata } from "next";
import { LEVEL_LABEL, TEST_FRESH_HOURS } from "@/lib/coupons/level";
import { RULES } from "@/lib/intel/score";
import { RISK_LABEL, TRUST_RULES } from "@/lib/trust/assess";
export const metadata: Metadata = { title: "How it works", description: "How PriceGhost finds deals, checks sellers, tests coupon codes and calculates the Ghost Score." };
export default function Page() {
  const w = RULES.weights;
  return (
    <article className="prose-pg mx-auto max-w-3xl px-5 pt-14 md:px-8">
      <h1 className="text-5xl text-text">How we judge a deal</h1>
      <p className="text-lg">Two scores, kept apart. The Ghost Score says how good the price is. The seller score says how much we know about who you&apos;d be buying from. A great price can&apos;t make up for a doubtful seller.</p>
      <h2>First, make sure it&apos;s the same product</h2>
      <p>We match on barcode, then on brand and model number. Colour, size, storage and region have to agree. If a listing is close but not certain, we show it separately and leave it out of the score. Used and refurbished items are never mixed with new ones.</p>
      <h2>What goes into the Ghost Score</h2>
      <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Score weights"><table className="w-full min-w-[34rem] text-left"><thead><tr className="text-muted"><th className="py-2 pr-4 font-normal">Evidence</th><th className="py-2 pr-4 font-normal">Weight</th><th className="py-2 font-normal">What it means</th></tr></thead><tbody className="align-top">
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">The regular price</th><td className="py-3 pr-4">{w.regular}</td><td className="py-3">Counts only when at least three stores state the same regular price and one still charges it. One store&apos;s &ldquo;was&rdquo; price isn&apos;t enough.</td></tr>
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">Its own history</th><td className="py-3 pr-4">{w.history}</td><td className="py-3">Against its usual price, and where it sits between its low and high. Only where the source lets us keep past prices.</td></tr>
        <tr className="border-t border-line"><th scope="row" className="py-3 pr-4 font-medium text-text">Other stores today</th><td className="py-3 pr-4">{w.market}, or {RULES.marketWeightWithRegular} beside a regular price</td><td className="py-3">Against the middle price. When local stores sell it, only they count, because prices from abroad say little about what&apos;s normal here.</td></tr>
      </tbody></table></div>
      <p>A price level with the reference scores {RULES.level}. Every 1% under it adds 1.5 points, and every 1% over takes 1.2 away. We need at least {RULES.minStores + 1} stores, a proven regular price, or {RULES.minHistoryDays} days of prices spread over {RULES.minHistorySpan} days. Otherwise there is no score.</p>
      <h2>What the words mean</h2>
      <ul>
        <li><strong>Exceptional Deal</strong>: {RULES.exceptional} or more. It also needs {RULES.exceptionalNeedsSpan} days of history, or a regular price that four stores state and two still charge, from a seller we could check.</li>
        <li><strong>Excellent Deal</strong>: {RULES.excellent} or more. <strong>Good Deal</strong>: {RULES.good} or more. <strong>Fair Price</strong>: {RULES.fair} or more. <strong>Overpriced</strong>: under {RULES.fair}.</li>
        <li><strong>Suspicious Discount</strong>: far below every other store with nothing to explain it, or a sale built on a regular price nobody charges.</li>
        <li><strong>Unverified Offer</strong>: we don&apos;t have enough to judge it.</li>
      </ul>
      <p>With only other stores to go on, the score stops at {RULES.capMarketOnly}, because they may all be charging extra. If they don&apos;t agree with each other it stops at {RULES.capDisagree}. If we don&apos;t know enough about the seller it stops at {RULES.capWeakSeller}.</p>
      <h2>What gets on the Deals page</h2>
      <p>It has to be new, the exact product, in stock and sold from Canada, by a seller scoring {TRUST_RULES.recommend} or more. Then we ask the store&apos;s own cart. It has to confirm the price and that it&apos;s in stock, and the saving has to survive the delivery cost. If the cart can&apos;t be checked, we list it separately and say so. Some days very little passes. We don&apos;t fill the page to make it look busy.</p>
      <h2>Checking a discount</h2>
      <p>A &ldquo;60% off&rdquo; sticker compares today with a regular price the store chose. We compare that regular price with what other stores state and charge, and with the highest price we&apos;ve recorded. If nobody sells near it, we say it looks inflated. If the evidence is thin, we say we can&apos;t confirm it. That isn&apos;t an accusation, since a store may know something we don&apos;t.</p>
      <p>If a few stores ask far less than most others, we set them aside. If the stores split into two camps and we can&apos;t tell which is right, we give no score.</p>
      <h2>Checking a seller</h2>
      <p>Everyone starts at {TRUST_RULES.start} out of 100. Walk-in stores, an older web address, a .ca address, published return and shipping pages and good marketplace ratings add points. A brand new address, or several products priced far below what they normally sell for, take them away. The labels are:</p>
      <ul>
        <li><strong>{RISK_LABEL.verified}</strong>: {TRUST_RULES.verified} or more, with something solid behind it such as a real store.</li>
        <li><strong>{RISK_LABEL.established}</strong>: sells through a marketplace with at least 98% positive ratings.</li>
        <li><strong>{RISK_LABEL.incomplete}</strong>: we couldn&apos;t find enough. That isn&apos;t a bad sign by itself.</li>
        <li><strong>{RISK_LABEL.elevated}</strong>: there are warning signs. We say which.</li>
        <li><strong>{RISK_LABEL.counterfeit}</strong>: several different products far below what they normally sell for, and nothing to show who the seller is. A low price alone never leads to this, and it isn&apos;t proof.</li>
      </ul>
      <p>Some listings we leave out altogether. A few makers of watches, handbags and perfume never sell below a certain amount, new or used, so a listing under their name at a tiny fraction of it isn&apos;t shown. The same goes for prices that can&apos;t be real, such as $1.90 for a laptop. That isn&apos;t a finding about the shop, because the listing may only be mislabelled.</p>
      <h2 id="coupons">Checking a coupon</h2>
      <p>We ask each store what offers it has, read the coupon feeds of any affiliate network we&apos;re connected to, and take codes shoppers share. We never guess codes. Where a store&apos;s cart lets us, we add the product, try the code, read what comes off and close the cart. We never sign in, go to checkout or buy anything.</p>
      <ul>
        <li><strong>{LEVEL_LABEL[2]}</strong>: it worked in the store&apos;s own cart in the past {TEST_FRESH_HOURS} hours.</li>
        <li><strong>{LEVEL_LABEL[1]}</strong>: the store lists it, but we haven&apos;t seen it work.</li>
        <li><strong>{LEVEL_LABEL[3]}</strong>: at least two shoppers said it worked in the past two weeks.</li>
        <li><strong>{LEVEL_LABEL[4]}</strong>: somebody shared it and nobody has confirmed it.</li>
        <li><strong>{LEVEL_LABEL[5]}</strong>: past its date, refused by the store, or reported as broken.</li>
      </ul>
      <p>Only codes we saw work on that product count toward the final price. Two codes are added together only if the store allows it or we saw them work together. Cashback and points are listed but never taken off the total.</p>
      <h2>Where prices come from</h2>
      <p>From official catalogues, retailer APIs, affiliate feeds and stores&apos; own carts, where they allow this use. We don&apos;t scrape sites that haven&apos;t agreed to it. Each source sets how long a price can be shown, and once that passes we ask again or stop showing it.</p>
      <h2>What we can&apos;t see</h2>
      <ul><li>Stores that don&apos;t share their catalogue. Amazon, Walmart, Best Buy, Costco and Canadian Tire are among them.</li><li>Past prices, for products whose source doesn&apos;t let us keep them.</li><li>Member prices, in-store specials, trade-ins, and codes sent to one person.</li><li>Delivery cost, when a store doesn&apos;t give it. We say so and leave it out of the total.</li><li>Your exact sales tax. We show an estimate for your province.</li></ul>
      <h2 id="money">How we make money</h2>
      <p>From Plus, and from commission on some store links. Those links are labelled beside the button. Commission isn&apos;t an input to matching, scoring, coupons or sorting.</p>
      <h2>Where AI is used</h2>
      <p>To recognise products in photos and to write the assistant&apos;s answers. Every price in an answer has to come from our own lookups, and we check the text against them and warn you if a figure doesn&apos;t match.</p>
    </article>
  );
}

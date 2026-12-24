# Signature features

Everything except Ghost History and the AI model has been run with live Shopify prices. "Real data" says what each needs in production.

## Ghost Score

- **Purpose.** One number, 0 to 100, for how good a price is to pay today.
- **On screen.** A ruler with the ghost at the score, a verdict in words, and "How we got this".
- **Logic.** Compared with a proven regular price, the other stores and its own history, 45 each. Beside a proven regular price, the other stores count for 15. A missing part is left out and lowers confidence. Level with the reference scores 45, and each 1% under adds 1.5. Going only by other stores, the score stops at 73. Good starts at 60, Excellent at 74, Exceptional at 88. It needs at least three stores or two weeks of history. With neither, there's no score. A price under 65% of what the others ask, with nothing to back it, stops at 50 and is called a Suspicious Discount.
- **Backend.** `src/lib/intel/score.ts`, a pure function.
- **Real data.** Current offers for the exact variant. History where permitted.
- **Tests.** Boundaries, missing data, stale prices, single stores, and that commission isn't an input.
- **Limits.** The weights are our judgement and haven't been calibrated against outcomes. Shipping is often unpublished.

## Ghost Intelligence

- **Purpose.** Answers questions such as "best quiet vacuum under $300" with live prices.
- **On screen.** A chat that says what it's doing and shows live product cards.
- **Logic.** Claude calls four read-only tools: search, product detail, alternatives, your watchlist. Any dollar amount that didn't come from a tool gets a warning.
- **Backend.** `src/lib/ai`, `/api/assistant`.
- **Real data.** An Anthropic key. Without one, a rule-based version answers from the same prices and says so.
- **Tests.** Tool loop, invented price, malformed tool call, refusal and bad key, all against a stand-in model.
- **Limits.** Answer quality with the real model hasn't been measured.

## Ghost History

- **Purpose.** Shows whether today's price is low for this product.
- **On screen.** A line chart with a table version, the low, average and high, and the ghost on the lowest point.
- **Logic.** The best price each day, one record per price per day. Gaps are not filled in.
- **Backend.** `price_observations`, `src/lib/intel/stats.ts`.
- **Real data.** **Blocked until a source gives written consent.** Then it builds from the first day we check.
- **Tests.** Consent rule, one record per day, statistics.
- **Limits.** Starts empty. We don't buy or estimate past prices.

## Ghost Watch

- **Purpose.** Tells you when a price reaches your number.
- **On screen.** "Watch price" on every product, a watchlist, notifications, email and push.
- **Logic.** Alerts at a target or percentage drop. Speaks again only after a further 1% fall, and re-arms if the price recovers.
- **Backend.** `check-watches` job, `src/lib/watch.ts`.
- **Real data.** Any live source, a scheduler, and Resend and VAPID keys for email and push.
- **Tests.** One alert per drop, recovery, source failure, plan intervals, and the full journey in a browser.
- **Limits.** Daily or six-hourly, so a short sale can be missed. Real email and push delivery haven't been tested.

## Ghost Verify

- **Purpose.** Says whether a "was" price is believable.
- **On screen.** Says the claim holds up, looks inflated or can't be confirmed, with the reason.
- **Logic.** Compares the claim with the highest price we've seen, or with at least three other stores today.
- **Backend.** `src/lib/intel/verify.ts`.
- **Real data.** Three other stores, or a month of history.
- **Tests.** Each verdict, borderline claims, too little evidence.
- **Prices that don't add up.** Stores are split at the widest gap in their prices. If most agree on the higher price, the low ones are set aside. If neither side is clearly right, there's no score and we say to check the seller. A store that does this on two other products within 90 days stops counting. We keep the fact, not the price.
- **Limits.** Price patterns can't prove a shop is fake, and a real clearance can be set aside. It's a signal for shoppers, not a legal finding about a store. Get legal advice before using it in marketing that names retailers.

## Ghost Compare

- **Purpose.** Puts two to four products side by side.
- **On screen.** Cheapest, best rated and best value, then a table with differences brighter than matches.
- **Logic.** Merges equivalent spec names. Ratings with few reviews carry less weight.
- **Backend.** `src/lib/intel/compare.ts`.
- **Real data.** Specifications from store listings.
- **Tests.** Spec merging, thin ratings, phone layout.
- **Limits.** Specs are only as good as the listings. Gaps are shown as gaps.

## Ghost Lists

- **Purpose.** Finds the cheapest way to buy several things together.
- **On screen.** One total, split by store, and what it costs to use fewer stores.
- **Logic.** Tries store combinations and charges shipping once per store.
- **Backend.** `src/lib/intel/lists.ts`.
- **Real data.** Current offers. Shipping where stores publish it.
- **Tests.** Checked against brute force, plus missing items and many stores.
- **Limits.** Unpublished shipping is assumed at $12 a store and says so. Taxes and free-shipping thresholds aren't included.

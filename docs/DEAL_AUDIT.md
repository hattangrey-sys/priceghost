# Deal audit

What was wrong with deals, why, and what was done. Checked against live Canadian prices on 24 December 2026.

## Problems and fixes

| Problem found live | Cause | Fix | Where |
|---|---|---|---|
| Foreign shops counted as Canadian | Any price in CAD looked local | Each store is placed by where it ships from, its address and its walk-in stores. Orders from abroad are listed apart | `trust/assess.ts` |
| Resellers' mark-ups made normal prices look like deals | "Cheaper than others" was the only test | A regular price has to be stated by several stores and still charged by at least one | `intel/verify.ts` |
| A battery showed "49% less" when most stores had already dropped to $256 | Savings were measured from the old price | When most stores have come down, the saving is measured from what they ask today. If nobody stands out, the rating stops at Good | `catalog/service.ts`, `intel/score.ts` |
| Copies listed as the real thing: a "Rolex Submariner" at $321, a "Cartier" at $282 under the name "Ballon Bleu", Moncler jackets at $44 | Ten copy shops at one price agree with each other | Listings under certain makers' names, or their model names, aren't shown below a price that maker never sells for | `trust/makers.ts` |
| The same shops sold other things at believable prices | Each listing was judged alone | A shop that does this with two different products loses trust on everything it lists for 90 days | `catalog/ingest.ts` |
| A gaming laptop at $1.90 | Placeholder prices | Each kind of product has a least believable price | `catalog/floor.ts` |
| Used sunscreen and serum suggested as savings | Any used offer counted | Skincare, food, underwear, car seats and helmets are never suggested used. The new price needs two stores | `deals/service.ts` |
| Nothing said whether a store was sound | No seller check | Retailer Trust Score, 0 to 100, kept apart from the Ghost Score | `trust/` |
| Listed prices differed from the cart | Catalogues lag | The store's own cart has to confirm price and stock before something is called a deal | `deals/quote.ts` |
| Rechecks of saved deals did nothing | One refused request cancelled the whole batch | Small batches. A store that can't be reached no longer ends a deal | `deals/service.ts` |
| Few deals found | 14 fixed searches | A scanner works through 354 kinds of product in 20 departments | `deals/service.ts` |

## Before and after

| | Before | After |
|---|---|---|
| What's scanned | 14 to 38 products from fixed searches | 4,073 products across 160 of 354 kinds, and still going |
| Confirmed in a store's cart | Not checked | 2 at the last look |
| Good prices we couldn't confirm | Mixed in with the rest | Listed apart, and labelled |

Most products don't make it. At the last look, 3,233 had too few stores to compare, 314 were at their normal price, 155 were only sold used, 98 were sold out, 60 had stores that disagree and 26 had a "was" price that doesn't check out.

**The confirmed number is held down by the test machine.** Its network blocks most stores' carts, so good prices land under "couldn't confirm". A hosted copy can ask them.

## What it takes to be a deal

1. New, in stock, from a store placed in the shopper's country.
2. A Ghost Score of at least 60, with a proven regular price or at least four stores.
3. No inflated "was" price, no suspicious price, and no split between stores.
4. A Retailer Trust Score of at least 60.
5. The store's own cart confirms it, and at least 7% is still saved after any delivery cost it gives.

Labels are Exceptional, Excellent, Good, Fair Price, Overpriced, Suspicious Discount and Unverified Offer.

## Limits

- The weights and price floors are our judgement. A genuine bargain can be left out.
- Copies priced close to the real thing get through. Nothing here can prove a product is genuine.
- "Lowest price ever" isn't claimed, because the price source doesn't let us keep history.
- One store's price can't be judged, and that's most products.

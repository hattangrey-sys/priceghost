# Strategy

Researched in December 2026. Figures without a link are our own estimates and are labelled that way.

## The opportunity

Shoppers in Canada can see many prices but have little help judging one. They want to know whether the price in front of them is good, whether the discount is real, and what to do next.

- Canadian retail e-commerce was $5.1 billion in April 2026, 7.0% of retail sales ([Statistics Canada](https://www150.statcan.gc.ca/n1/daily-quotidien/260619/dq260619a-eng.htm)).
- The Competition Bureau reported a surge in complaints about inflated regular prices before Black Friday 2025 ([release](https://www.canada.ca/en/competition-bureau/news/2025/11/businesses-make-sure-your-black-friday-deals-are-real.html)).
- Browser coupon tools lost trust. A creators' lawsuit against Honey survived dismissal in June 2026, over how it handled affiliate credit.

PriceGhost's position is a **verdict you can check**. It says whether a price is good, shows the evidence, and says so when it doesn't know.

## Competitors

| Product | Good at | Gap we can use | Canada |
|---|---|---|---|
| Google Shopping | Largest catalogue, free, [price tracking](https://support.google.com/googleshopping/answer/13971184) | Sells ads in the same results. Shows a price range but doesn't argue whether a "was" price is believable | Yes, and [agentic checkout is expanding here](https://blog.google/intl/en-ca/products/explore-get-answers/a-new-way-to-shop-introducing-a-more-intuitive-agentic-shopping-experience-for-consumers-and-retailers-in-canada/) |
| Keepa | Deepest Amazon history | Amazon only, dense charts. [Reviewers report](https://addons.mozilla.org/fr/android/addon/keepa/reviews) free tracking being cut | Amazon.ca |
| CamelCamelCamel | Simple, free Amazon history and alerts | Amazon only | Amazon.ca |
| ShopSavvy | Barcode scanning, many stores, [a data API](https://shopsavvy.com/data) | US-centred | Limited |
| Honey, Capital One Shopping | Coupons at checkout, reward points | Trust. Their income depends on the click, not on the advice | Honey yes. Capital One Shopping not confirmed |
| PriceRunner, Idealo | Strong neutral comparison in Europe | No Canadian service found | No |
| ShopBack | Cashback | Not a price judge | Not confirmed |

**What we could not check.** Several of these companies' own sites were unreachable from the research environment, so details came from search results and third parties. App-store ratings and current prices should be checked again before they're used in marketing.

### The serious threat

Google can copy any single feature. It has less reason to tell people not to buy, to flag an advertiser's regular price as inflated, or to publish how a verdict was reached. That's a difference in incentives more than in technology, so our independence has to be visible in the product.

## Strongest advantage

1. **Evidence before verdict.** Ghost Score shows its inputs, its weights and what is missing. It refuses to score when there isn't enough evidence.
2. **"What are they asking you to pay?"** Shoppers can type the price in front of them, from any store or site, and get it judged. This works even for stores we have no data from, which gets around the data gap every new comparison site has.
3. **Commission cannot reach the ranking.** The scoring function has no input for it, and a test enforces that.

## Who it's for

| Person | Situation | What must work |
|---|---|---|
| **The aisle checker** | Standing in a store with a phone, five minutes | Scan, then a clear answer in one screen |
| **The big-purchase planner** | Buying a TV or laptop over several weeks | Watchlist, target price, history, comparison |
| **The household budgeter** | Buying many things at once | Ghost Lists, including shipping |
| **The sceptic** | Has seen too many "70% off" signs | Ghost Verify, with the reasoning shown |

Start with the planner. They return often and the amounts are large enough to care about.

**Start with coffee gear, toys, outdoor gear and storage.** Live coverage in Canada is strong there today. Phones, laptops and most TVs need a large retailer's feed first, because we usually find only one store.

## Business model

| | Free | Plus |
|---|---|---|
| Price | $0 | C$5.99 a month or C$49.99 a year |
| Tracked products | 10 (up to 35 with referrals) | 500 |
| Price checks | Daily | Every six hours |
| Assistant messages a day | 10 | 100 |
| Photo scans a day | 5 | 60 |
| Ghost Lists | 2 | 50 |
| History shown | 90 days | 365 days |

Scores, discount checks and disclosures are never paywalled. If the trust features cost money, the free product would be the misleading one.

**Affiliate income** comes first, because it needs no commitment from the shopper. Electronics commissions are thin. Aggregators list Best Buy Canada at about 1%, and its [programme page](https://www.bestbuy.ca/en-ca/about/affiliate-program/blt82df225e80ec75e9) should be checked for current terms.

**A worked example, using assumptions rather than forecasts.** With 10,000 monthly users, 15% clicking out, 4% of those buying, $150 baskets and 2% commission, affiliate income is about $180 a month. If 2% take Plus monthly, that's about $1,200 a month before fees. So Plus, or higher-commission categories, must carry the business. Affiliate income on electronics won't.

**Main running costs:** AI messages and photo scans (capped per person per day), database and hosting, and email. Annual plans churn early: RevenueCat reports about half of annual shopping-app cancellations come in the first month ([2026 report](https://www.revenuecat.com/state-of-subscription-apps-2026/)). Plus should be sold after a first successful alert, not at sign-up.

## What would prove this wrong

| Assumption | Cheap test | Stop or change if |
|---|---|---|
| People want a verdict, not only a list of prices | 15 interviews using real recent purchases | Fewer than 5 of 15 describe the problem unprompted |
| We can cover enough Canadian stores legally | Apply to three feeds before building more | No large electronics feed approves within 60 days |
| People come back | Beta: share of people with a watch who return in week 4 | Below 20% |
| Some will pay | Show the real price in beta | Below 1% of monthly users start Plus |

The second is the biggest risk. See [DATA_SOURCES.md](DATA_SOURCES.md).

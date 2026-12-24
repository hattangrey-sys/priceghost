# Tracker

Last checked 24 December 2026.

**Ready for a private test once it's hosted. Not ready for a public launch.** Email, payments, push and the AI model have never run for real, and Shopify hasn't confirmed that this use is allowed.

- **Done** means it works and has tests. "Live" means it also ran with real store prices.
- **Partial** means it works, with a gap named beside it.
- **Blocked** means it's built and needs an account, key or answer from someone else.

## Shopping

| Feature | State | Notes |
|---|---|---|
| Search by name, filters, sorting | **Done, live** | 0.6 to 4.7 seconds the first time |
| Paste a store link | **Done, live** | Exact for Shopify stores. Other links are searched by the name in the link, and the page says so |
| Colours and sizes | **Done, live** | Each compares its own stores |
| Store comparison, link to store | **Done, live** | Up to 10 stores for each colour or size |
| Store coverage | **Partial** | Strong for coffee, toys, outdoor and storage. Usually one store for phones, laptops and many TVs |
| Shipping cost | **Partial** | Most stores don't publish it. We say so |
| Departments | **Done, live** | 20 departments and 354 kinds, each asked for when opened. Nothing is a fixed product list |
| Plain-language search | **Done, live** | Reads budget, size, colour, condition and "is it worth it at $299" |
| Compatible parts | **Partial** | Drops the wrong voltage or size. Never confirms fit, and says so |
| Copies and placeholder prices | **Partial** | The obvious ones are left out. Copies priced near the real thing can get through |
| Barcode scan | **Partial** | The camera reads barcodes. Naming the product needs UPCitemdb, which hasn't been run live |
| Photo and screenshot | **Blocked** | Needs an Anthropic key. Tested with a stand-in model |
| Deals | **Done, live** | Only prices a store's cart confirms. 2 at the last look. See [DEAL_AUDIT.md](docs/DEAL_AUDIT.md) |
| Coupons | **Partial** | Found, tried and ranked, and tested against invented stores. Live, one real code was tried and the store refused it. None is saved right now. Needs affiliate accounts for real coverage |
| Final price with delivery and tax | **Partial** | Works where a store's cart answers |
| Retailer Trust Score | **Done, live** | Facts anyone can check. Not a finding about a store |
| Large chains (Best Buy, Walmart, Amazon) | **Blocked** | Needs affiliate feeds or approval |

## Signature features

| Feature | State | Notes |
|---|---|---|
| Ghost Score | **Done, live** | Weights are our judgement |
| Ghost Verify, including suspicious prices | **Done, live** | Can't prove a shop is fake |
| Ghost Watch | **Partial** | Live checks run. The alert path is tested with a stand-in price drop, not a real one |
| Ghost Compare | **Done, live** | Shopify gives highlights, not full specifications |
| Ghost Lists | **Done, live** | Prices the whole list in stores' carts where it can. Otherwise assumes $12 shipping where a store doesn't publish it, and says so |
| Ghost History | **Blocked** | Works in tests. Needs a source's written consent |
| Ghost Intelligence | **Blocked** | Needs an Anthropic key. A rule-based version answers from live prices and says it isn't AI |

## Accounts and money

| Feature | State | Notes |
|---|---|---|
| Sign up, sign in, reset, export, delete | **Done** | Email confirmation needs Resend |
| Settings, onboarding, notifications, referrals | **Done** | |
| Email alerts | **Blocked** | Needs Resend and a domain |
| Push alerts | **Blocked** | Needs VAPID keys and a deployed site |
| Plus subscription | **Blocked** | Needs Stripe. No real or test-mode payment has been made |
| Affiliate income | **Blocked** | Needs programme approvals |

## Not built

- Native iOS and Android apps, and a browser extension. The site can be installed as an app.
- Google or Apple sign-in, and two-step sign-in.
- French. This matters for Quebec, so get legal advice before launching there.
- Automatic cashback, local store stock, and grocery prices by location.
- CJ and Rakuten coupon feeds.
- US launch. Market and currency support exists, but no US feeds, terms or Plus pricing.

## Final audit

| Area | Result | What's still open |
|---|---|---|
| Visual design | Main pages reviewed on desktop and phone, with live data | No outside designer or user has reviewed it |
| Functionality | A full signed-in journey passed on live data with no browser errors | The blocked items above |
| Data accuracy | Placeholder prices, wrong conditions and expired prices are handled | Prices haven't been compared with the stores' own pages by hand |
| Product matching | Read the titles in about 40 live multi-store groups. The errors found were mixed colours and an accessory, now set aside | The 50-product check in [LAUNCH.md](docs/LAUNCH.md) |
| Performance | On a slowed phone with test data, main content in 0.9 to 1.2 seconds | Not measured on a real host or phone |
| Security | Access, headers, uploads and rate limits are tested | No outside review. 4 moderate advisories in a development tool |
| Accessibility | Automated checks pass on desktop and phone | No screen reader test |
| Mobile | Every main page checked at 390 pixels | No physical phone or real camera |
| User experience | Empty, error and loading states exist | Nobody outside the project has used it |
| Reliability | Source failures show a message and never invented results. Refused calls are retried once. Vercel and Render builds were rehearsed from a clean copy | Not deployed. No monitoring or restored backup yet |

## Test results

| Check | Result |
|---|---|
| Unit and integration | 318 passed |
| Browser, desktop, phone and source outage | 85 passed |
| Types, lint, production build | Clean |

Browser tests use an invented catalogue that copies how Shopify's behaves. The live checks were separate and aren't automated.

# Where prices come from

PriceGhost uses only sources that offer data for this kind of use. It doesn't scrape stores, and it doesn't use services that scrape Google.

**Shopify's catalogue has been run live, in Canada, in December 2026.** The other adapters were written from published documentation and tested against a local stand-in.

## Sources

| Source | Gives us | Needs | State |
|---|---|---|---|
| **Shopify Global Catalog** | Live CAD prices from Shopify merchants, clustered by product, plus image search | Works without a key at low volume. A free token raises the limit. Needs a public agent profile, which the app serves at `/.well-known/ucp-agent.json` | **Working with live prices** |
| **eBay Browse API** (EBAY_CA) | New and used listings | Developer keys, plus eBay's production approval. 5,000 calls a day | Built, needs keys |
| **Affiliate feeds** (Impact, Rakuten, CJ, Awin) | Named retailers such as Best Buy Canada | An approved affiliate account for each retailer | Importer built, needs feeds |
| **Stores' own carts** (Shopify UCP) | Price, stock, delivery and whether a code works | Nothing. Each store decides whether to answer | **Working live** where a store answers. Only `create_cart`, `cancel_cart`, `ask_business` and `search_locations` are ever called |
| **Coupon feeds** (Impact, Awin) | Codes that retailers publish to partners | Your own approved publisher accounts | Built, needs accounts. CJ and Rakuten aren't built |
| **RDAP** | How old a store's web address is | Nothing | **Working live** |
| **Shopify product taxonomy** | Category names | Nothing. [MIT licence](https://github.com/Shopify/product-taxonomy) | Bundled, pinned to `v2026-08` |
| **UPCitemdb** | Turns a barcode into a product name. Not used for prices | Free trial tier or a key | Built, not run live. Until it is, scanning a barcode finds nothing in the Shopify catalogue |
| **Shopper price checks** | A price someone types in | Nothing | Working. Always shown as the shopper's own figure |
| Amazon Creators API | Amazon.ca prices | Reported to require 10 qualifying sales in 30 days. It replaced [PA-API](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation) | Later |

**What this means for shoppers:** without feeds, results cover Shopify-based stores only. Large chains such as Best Buy, Walmart, Costco and Amazon don't appear until a feed or API is approved.

## What we found running Shopify's catalogue live

**Coverage is uneven.**

| Good: 3 to 20 stores for one product | Thin: usually one store |
|---|---|
| Coffee gear, toys and LEGO, outdoor gear, storage drives, popular headphones, some TVs by exact model | Phones, laptops, vacuums, many TVs |

With one store there's no score, so the price check ("What are they asking?") and the watchlist do most of the work there.

**The data needs care.** Each of these turned up live and is handled in code:

- Search returns one offer per product, often in another currency. We ask for the other stores product by product, up to 10 stores for each colour or size.
- One product can be filed several times. We join entries that share a barcode or a full part number, and never on similar titles.
- Entries sometimes mix colours, or file a display stand under the set it holds. Those become "similar" or stay out.
- Open-box and refurbished items are marked "new". We read the condition from the title.
- Placeholder prices such as $0.01 and $777,777 are dropped.
- **Rings of look-alike shops** list a $670 set at $190. See Ghost Verify in [SIGNATURE_FEATURES.md](SIGNATURE_FEATURES.md).

**Limits.** Without a token, a search returns 10 products. A burst of about 500 calls in a minute was refused. One search uses up to about eight calls, so a public launch needs Shopify's token.

## Rules enforced in code

`src/lib/sources/policy.ts` holds each source's limits. Every read and write goes through it.

| Source | Price kept for | Details kept for | Price history | Sent to AI |
|---|---|---|---|---|
| Shopify | 10 minutes | 24 hours | Off | Yes, at request time |
| eBay | 10 minutes | 24 hours | Off | No |
| Feeds | 26 hours | 48 hours | Off unless `historyAllowed` | Yes |

After that, a price is shown as out of date or not at all. The hourly `purge` job deletes it.

## Ghost History needs permission

Shopify's guidance rules out building a standing product database without consent. So history is **off** for every live source by default, and product pages say there is no history yet. Turn it on only with written permission:

```
HISTORY_CONSENT_SOURCES=shopify,feed:example
```

Affiliate agreements are the likeliest route. Ask for the right to keep a daily price per product.

## Questions to settle before launch

1. **Shopify's cache guidance conflicts.** [One page](https://shopify.dev/docs/agents/catalog) allows short caching, and another says not to cache at all and not to re-host images. We use the 10-minute limit and load images directly from the store.
2. **Whether a public web app counts as permitted use** of the Global Catalog. The terms are written for agents. Ask Shopify.
3. **Saved prices.** When someone watches a product, we keep the price they saw so we can say how much it fell. This is one number that belongs to that person, but confirm it with each source.
4. **eBay and AI.** eBay [restricted AI use of its data](https://www.ecommercebytes.com/2025/07/18/ebay-restricts-developers-from-using-its-data-to-train-ai/) in 2025. We never send eBay listings to the model.

## Adding a feed

`AFFILIATE_FEEDS_JSON` takes an array. No code is needed.

```json
[{
  "id": "example",
  "url": "https://feeds.example.com/products.csv",
  "retailer": { "name": "Example", "domain": "example.ca" },
  "market": "CA", "currency": "CAD", "delimiter": ",",
  "historyAllowed": false,
  "columns": { "id": "sku", "title": "name", "url": "link", "price": "price", "gtin": "upc", "image": "image" }
}]
```

Optional columns: `salePrice`, `listPrice`, `mpn`, `brand`, `category`, `description`, `availability`, `condition`, `shipping`.

## Adding the United States

Listings carry a market and currency, and a listing is never shown in another market. The US can already be selected. It still needs US feeds, US affiliate terms, state privacy review and US pricing for Plus.

# Architecture

One Next.js app and one Postgres database. A small team can run it, and nothing needs a queue or a second service yet.

```mermaid
flowchart LR
  B[Browser or installed app] --> N[Next.js app]
  N --> C[Catalogue service]
  C --> P[(Postgres)]
  C --> S[Source adapters]
  S --> SH[Shopify catalogue]
  S --> EB[eBay]
  S --> FE[Affiliate feeds]
  N --> I[Score, Verify, Lists]
  N --> A[Claude]
  A -- tools --> C
  K[Scheduler] --> J[Jobs: check, import, purge]
  J --> C
  J --> M[Email and push]
```

## Choices

| Part | Choice | Why |
|---|---|---|
| App | Next.js 16, React 19, TypeScript | Pages render on the server with current prices, and one codebase serves web and phone |
| Data | Postgres with Drizzle | Relational matching, atomic rate limits and full-text search without extra services |
| Accounts | better-auth in our own database | No per-user fee, and deletion is complete |
| Assistant | Claude Messages API with the SDK's tool runner | The tool loop reads our database in process. A hosted agent would keep conversation history elsewhere |
| Styling | Tailwind 4 and Motion | Small CSS, reduced-motion support |

### Installable web app, not React Native

| | Installable web app | React Native |
|---|---|---|
| Reaching people | Any link opens it | Store install first |
| Barcode and photo | Works through the browser camera | Better, especially in poor light |
| Notifications | Android and desktop. iPhone only after adding to the Home Screen | Best |
| Cost | One codebase | Second interface, store review, billing rules |

Shared price reports and search traffic matter most early, so the web goes first. Build native when iPhone notifications or scanning is measured as the reason people leave. The logic in `src/lib/intel` has no web dependencies and can move over.

## How a search works

1. `parseQuery` pulls the budget, size, colour, condition, sort and any quoted price out of the sentence. `findTopic` works out the kind of product.
2. Each source is asked at the same time. A failure is reported on the page.
3. `ingest` groups offers into products and variants. Barcodes join products across sources, unless the titles disagree about model, size or version.
   Prices that can't be real are dropped here (`floor.ts`, `trust/makers.ts`).
4. `relateToQuery` labels each result as exact, similar or an accessory. Only exact matches affect a verdict.
5. `measured` drops results whose stated voltage, size or volume contradicts the search. Parts are never called a confirmed fit.
6. The score, discount check and explanation are worked out from current offers.

## How deals are found

1. `scanNext` takes the kinds of product looked at longest ago, up to 80 a run. It runs daily, and one at a time as people visit.
2. `judgeCard` applies the rules in [DEAL_AUDIT.md](DEAL_AUDIT.md) and counts why the rest failed.
3. Stores are assessed, then asked for a price in their own cart. The cart is always cancelled, and checkout is never called.
4. `recheckDeals` looks at saved deals again. Two failures in a row take one down.

## How coupons are checked

Codes come from stores' own answers, connected affiliate networks and shoppers. They're never guessed. Where a store allows it, the code is tried in a cart, which is then cancelled. Only a code that worked on that product counts toward the final price.

## Layout

| Folder | Holds |
|---|---|
| `src/app` | Pages, API routes, server actions |
| `src/lib/sources` | One adapter per data source, and the policy table |
| `src/lib/catalog` | Search, matching, storage, product views |
| `src/lib/deals` | Scanner, rules, cart prices, final price, whole-list pricing, reports |
| `src/lib/coupons` | Finding, testing, ranking and combining codes |
| `src/lib/trust` | Retailer Trust Score, where a store is, makers' price floors |
| `src/data/taxonomy.json` | 14,133 product categories from Shopify's open taxonomy |
| `src/lib/intel` | Pure functions: score, verify, history, lists, comparison |
| `src/lib/ai` | Assistant, tools, photo identification, price tracing |
| `src/db`, `drizzle` | Schema and migrations |

## API

| Route | Method | Access | Purpose |
|---|---|---|---|
| `/api/assistant` | POST | Signed in, daily limit | Streams an answer as JSON lines |
| `/api/identify` | POST | Daily limit | Photo or screenshot to product. Images aren't stored |
| `/api/barcode` | POST | 60 an hour | Checks a barcode and finds the product |
| `/api/account/export` | GET | Signed in | Everything we hold about you, as JSON |
| `/api/unsubscribe` | GET, POST | Signed link | Turns off alert emails, including one-click |
| `/api/stripe/checkout`, `/portal` | POST | Signed in | Plus billing |
| `/api/stripe/webhook` | POST | Stripe signature | Updates the plan |
| `/api/cron/[job]` | GET, POST | `CRON_SECRET` | `check-watches`, `check-deals`, `import-feeds`, `purge` |
| `/api/health` | GET | Public | App and database status |
| `/go/[id]` | GET | Public | Sends the shopper to the store and counts the click |
| `/.well-known/ucp-agent.json` | GET | Public | Agent profile for Shopify's catalogue |

Everything else uses server actions in `src/app/actions`, which check the session and validate input.

## Security

- Every action reads the user from the session and filters by it. Tests try to reach another person's lists and watches.
- Pages carry a per-request content security policy with no inline scripts.
- Row-level security is on for every table with no policies, so a leaked non-owner database role reads nothing.
- Store text is treated as data. The assistant has read-only tools, and any dollar amount it states that didn't come from a tool is flagged.
- Uploaded images are checked by their bytes, limited in size and never saved.
- Passwords are hashed, sessions are server-side and sign-in is rate limited.
- An account with an active subscription can't be deleted until Plus is cancelled, so nobody is billed for an account that's gone.

**Known limits.** Rate limits trust `x-real-ip` and `x-forwarded-for`, so the app must sit behind a proxy that sets them, as Vercel does. There's no two-step sign-in. `npm audit` lists 4 moderate advisories in `drizzle-kit`'s old build tool, a development tool that doesn't serve requests. No outside security review has been done.

## Scaling

Measured on one machine with test data and 20 parallel visitors: landing 117 requests a second, search 70, product pages 49, no errors. With live Shopify prices, a first search took 0.6 to 4.7 seconds, mostly between 1 and 2. A repeat within 10 minutes took about 0.2.

The first limit will be source rate limits, not the database. After that, move watch checks to a queue once one run takes more than about four minutes, and add a read replica.

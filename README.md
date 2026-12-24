# PriceGhost

Tells you whether a price is good, shows why, and says so when it doesn't know.

Search by name, link, barcode or photo. PriceGhost compares stores, checks whether the discount is believable, and watches the price for you. Built for Canada first.

**Status:** it works with test data. It hasn't been run with live prices, real email, real payments or the real AI model. [TRACKER.md](TRACKER.md) has the details.

## Run it

You need Node 22 or newer and Postgres 16.

```bash
npm install
```
```bash
cp .env.example .env.local
```

Set `DATABASE_URL`, `BETTER_AUTH_SECRET` and `CRON_SECRET` in `.env.local`. To use the invented test catalogue, also set `FIXTURE_CATALOG_URL=http://localhost:4010/mcp` and `DEV_MAILBOX=1`.

```bash
npm run db:migrate
```
```bash
npm run fixture
```
```bash
npm run dev
```

Run the last two in separate terminals. Every page shows a banner while test data is on.

For live prices, leave `FIXTURE_CATALOG_URL` empty and set `UCP_AGENT_PROFILE_URL` to a profile Shopify can reach.

For the assistant and photo recognition:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

The app turns AI on only when `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set.

## Test it

```bash
npm test
```
```bash
npm run build && npm run e2e
```

Tests need local databases called `priceghost_test` and `priceghost_e2e`. Set `PW_CHROMIUM` to use a browser you already have.

## Read more

| | |
|---|---|
| [Tracker](TRACKER.md) | What's finished, partial, missing and blocked |
| [Strategy](docs/STRATEGY.md) | Market, competitors, people, pricing |
| [Data sources](docs/DATA_SOURCES.md) | Where prices come from and the rules on them |
| [Architecture](docs/ARCHITECTURE.md) | Structure, API, security |
| [Signature features](docs/SIGNATURE_FEATURES.md) | Ghost Score, Verify, History and the rest |
| [Design](docs/DESIGN.md) | Colour, type, motion |
| [Deployment](docs/DEPLOYMENT.md) | Services, steps, scheduled jobs |
| [Launch](docs/LAUNCH.md) | Beta, growth, measures |

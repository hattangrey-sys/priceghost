# Deployment

## What you need

| Service | For | Needed to open the site |
|---|---|---|
| Host for Next.js, such as Vercel | The app | Yes |
| Postgres 16 | Data | Yes |
| A domain with HTTPS | Sign-in, camera, push, Shopify's agent profile | Yes |
| Resend, with a verified domain | Confirmation, reset and alert emails | Yes, for accounts |
| Anthropic key | Assistant and photo recognition | No |
| VAPID keys | Push alerts | No |
| Stripe | Plus | No |
| Shopify catalogue token | Higher limits. It runs without one, but a burst of visitors would be refused | For a public launch |
| UPCitemdb key | Barcode scanning beyond the free trial limit | No |
| eBay keys, affiliate feeds | More stores | No, but coverage is thin without them |

Every variable is explained in `.env.example`. Set `SUPPORT_EMAIL` and `LEGAL_NAME`, which appear in the privacy policy and terms.

## Steps

1. Create the database and set `DATABASE_URL`, `APP_URL`, `BETTER_AUTH_SECRET` and `CRON_SECRET`.
2. Run `npm run db:migrate` against it.
3. Deploy. The build command is `npm run build`.
4. Open `/api/health`. It should return `"ok": true`.
5. Search for something and check the prices against the stores by hand.
6. In Stripe, create the two prices, then point a webhook at `/api/stripe/webhook` for `customer.subscription.*`.

Never set `FIXTURE_CATALOG_URL` or `DEV_MAILBOX` in production.

## Scheduled jobs

`vercel.json` sets these. Vercel sends `CRON_SECRET` by itself. Vercel's free plan runs a job at most once a day, which breaks the hourly jobs, so use a paid plan or another scheduler.

| Job | How often | If it stops |
|---|---|---|
| `/api/cron/check-watches` | Every 30 minutes. It only checks what's due | Alerts stop |
| `/api/cron/purge` | Every hour | Prices are kept longer than sources allow |
| `/api/cron/import-feeds` | Daily | Feed prices expire after 26 hours |

From another scheduler:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/cron/check-watches
```

`/admin` shows recent runs, for accounts in `ADMIN_EMAILS` with a confirmed email.

## Watch after launch

- `/api/health` from an outside monitor, every minute.
- Failed jobs on `/admin`.
- Server logs for `[catalog]`, `[ai]`, `[cron:` and `[billing]`.
- Daily AI spend, with a limit set in the Anthropic Console.

## Backups

Turn on point-in-time recovery, and restore once into a test database before launch.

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

## Easiest: free private test on Render

`render.yaml` creates the site, the database and the secrets, and connects them. There's nothing to copy.

1. Sign in at [dashboard.render.com](https://dashboard.render.com) with GitHub.
2. Choose **New**, then **Blueprint**, and pick `priceghost`. Allow Render to see the repository if asked. Don't choose **Web Service**: it creates the site without its database or secrets.
3. Press the button to apply it, and wait for the build. Open the address ending in `.onrender.com`.

Render's free limits make this suitable for a trial only:

- The site [sleeps after 15 minutes](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts) without visitors, and the next visit takes about a minute.
- **The free database expires after 30 days**, then is deleted after 14 more unless it's upgraded.
- There are no scheduled jobs. Watched prices are checked when someone visits, so nobody is alerted while the site is asleep.

## Free private test on Vercel

This takes three settings. The build checks them, sets up the database and says in plain words what's wrong if anything is.

1. **Database.** Create a free project at [Neon](https://neon.tech), in AWS US East 1 (N. Virginia), where the app also runs. Press **Connect** and copy the connection string.
2. **Import.** Open [vercel.com/new](https://vercel.com/new), sign in with GitHub and import `priceghost`. Leave the build settings alone.
3. **Settings.** Before deploying, open **Environment Variables** and add these. Use a password generator for the last two, with letters and numbers only:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | The Neon connection string, starting with `postgresql://` |
   | `BETTER_AUTH_SECRET` | 40 random characters |
   | `CRON_SECRET` | 40 different random characters |

4. **Deploy**, then open the address ending in `.vercel.app`.

`APP_URL` isn't needed until you add your own domain. Every push to `main` deploys again. Preview builds of other branches never change the database.

If search says the store catalogue isn't answering, Shopify may not be able to read the app's own profile. To check, set `UCP_AGENT_PROFILE_URL` to Shopify's sample, `https://shopify.dev/ucp/agent-profiles/2026-08-25/valid-with-capabilities.json`, and redeploy.

## Steps on any host

1. Create the database and set `DATABASE_URL`, `APP_URL`, `BETTER_AUTH_SECRET` and `CRON_SECRET`.
2. Run `npm run db:migrate` against it.
3. Deploy. The build command is `npm run build`.
4. Open `/api/health`. It should return `"ok": true`.
5. Search for something and check the prices against the stores by hand.
6. In Stripe, create the two prices, then point a webhook at `/api/stripe/webhook` for `customer.subscription.*`.

Never set `FIXTURE_CATALOG_URL` or `DEV_MAILBOX` in production.

## Scheduled jobs

`vercel.json` sets these, and Vercel sends `CRON_SECRET` by itself. Each runs once a day, which is the most [Vercel's free plan allows](https://vercel.com/docs/cron-jobs/usage-and-pricing).

| Job | Free plan | Paid plan, before a public launch | If it stops |
|---|---|---|---|
| `/api/cron/check-watches` | Daily | `*/30 * * * *`. It only checks what's due | Alerts stop |
| `/api/cron/check-deals` | Daily, and a little with each visit | `0 */3 * * *`. Allow it 5 minutes | Deals get old and new kinds aren't looked at |
| `/api/cron/purge` | Daily, and at most hourly when people visit | `7 * * * *` | Prices are kept longer than sources allow. They still aren't shown |
| `/api/cron/import-feeds` | Daily | Daily | Feed prices expire after 26 hours |

**Move to a paid plan before selling Plus or earning commission.** Plus promises a check every six hours, which daily jobs can't do, and Vercel's free plan is for personal, non-commercial use.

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

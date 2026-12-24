/**
 * Local demo data for the invented fixture catalogue. Refuses to run against real stores.
 * Adds one account, watched products and 120 days of made-up price history.
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local", override: false, quiet: true });
import pg from "pg";

const base = process.env.APP_URL ?? "http://localhost:3000", email = "tester@priceghost.example", password = "fixture-password-1";
async function main() {
  if (!process.env.FIXTURE_CATALOG_URL) throw new Error("FIXTURE_CATALOG_URL isn't set. This script only runs on fixture data.");
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Only runs against a local database.");
  const c = new pg.Client(process.env.DATABASE_URL); await c.connect();
  for (const q of ["headphones", "laptop", "tv", "monitor", "espresso machine", "running shoes", "robot vacuum", "air fryer"]) await fetch(`${base}/search?q=${encodeURIComponent(q)}`).then((r) => r.text());
  await fetch(`${base}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ name: "Tess", email, password }) });
  const user = (await c.query(`select id from "user" where email = $1`, [email])).rows[0].id;
  await c.query(`update "user" set email_verified = true where id = $1`, [user]);
  await c.query(`update profiles set onboarded_at = now(), interests = '{headphones,laptops,tvs}' where user_id = $1`, [user]);
  const vs = (await c.query(`select distinct on (v.id) v.id, v.product_id, p.title, p.image_url, l.price, l.source, l.retailer_id from product_variants v join products p on p.id = v.product_id join listings l on l.variant_id = v.id where l.price is not null order by v.id, l.price`)).rows;
  await c.query(`delete from price_observations`);
  for (const [n, v] of vs.entries()) {
    for (let d = 120; d >= 1; d--) {
      const wave = Math.sin((d + n * 17) / 9) * 0.05 + Math.cos(d / 23) * 0.06, sale = (d + n * 11) % 41 < 5 ? -0.13 : 0;
      const price = Math.round((v.price * (1.12 + wave + sale)) / 100) * 100 - 1;
      await c.query(`insert into price_observations (variant_id, retailer_id, source, market, currency, price, condition, in_stock, observed_at) values ($1,$2,$3,'CA','CAD',$4,'new',true,now() - $5::int * interval '1 day')`, [v.id, v.retailer_id, v.source, price, d]);
    }
  }
  const list = (await c.query(`select id from watchlists where user_id = $1 limit 1`, [user])).rows[0].id;
  await c.query(`delete from watch_items where user_id = $1`, [user]);
  for (const [i, v] of vs.slice(0, 6).entries()) await c.query(`insert into watch_items (user_id, watchlist_id, variant_id, market, currency, saved_price, target_price) values ($1,$2,$3,'CA','CAD',$4,$5) on conflict do nothing`, [user, list, v.id, Math.round(v.price * [1.18, 1, 0.96, 1.07, 1.24, 1][i]), i % 2 ? null : Math.round(v.price * (i ? 0.9 : 1.02))]);
  await c.query(`delete from notifications where user_id = $1`, [user]);
  for (const [i, v] of vs.slice(0, 3).entries()) await c.query(`insert into notifications (user_id, kind, title, body, href, data, read_at) values ($1,'price_drop',$2,$3,$4,$5,$6)`, [user, v.title, i ? "Dropped since you saved it." : "Reached your target price.", `/p/${v.product_id}?v=${v.id}&from=alert`, { from: Math.round(v.price * 1.2), to: v.price, currency: "CAD" }, i === 2 ? new Date() : null]);
  await c.query(`delete from ghost_lists where user_id = $1`, [user]);
  const gl = (await c.query(`insert into ghost_lists (user_id, name) values ($1,'New desk') returning id`, [user])).rows[0].id;
  for (const v of vs.filter((x: { title: string }) => /Monitor|Slate 14|Drift|Fennick/.test(x.title)).slice(0, 5)) await c.query(`insert into ghost_list_items (list_id, variant_id) values ($1,$2) on conflict do nothing`, [gl, v.id]);
  await c.end();
  console.log(`Ready. Sign in as ${email} with ${password}. Ghost List: /lists/${gl}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });

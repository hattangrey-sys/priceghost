/**
 * Rebuilds src/data/taxonomy.json from Shopify's open product taxonomy (MIT licence).
 * Run `npx tsx scripts/taxonomy.ts` to move to a newer release, then check the departments test still passes.
 */
import { writeFileSync } from "node:fs";
const VERSION = process.argv[2] ?? "v2026-08";
/** Things a price comparison has no business listing: services, gift cards, adult products, weapons, tobacco, live animals. */
const SKIP = /^(se|gc|ma|bu|pa|na|rc)(-|$)|^ap-1(-|$)|^fb-3(-|$)/;

async function main() {
  const res = await fetch(`https://raw.githubusercontent.com/Shopify/product-taxonomy/${VERSION}/dist/en/categories.txt`);
  if (!res.ok) throw new Error(`Taxonomy ${VERSION}: ${res.status}`);
  const text = await res.text();
  const rows: string[] = [], head = text.match(/Categories: (\S+)/)?.[1];
  // One tag was found to carry the next, unreleased version. The catalogue may not know those categories.
  if (!head || /unstable/.test(head)) throw new Error(`${VERSION} holds ${head}, not a release`);
  for (const line of text.split("\n")) {
    const m = line.match(/^gid:\/\/shopify\/TaxonomyCategory\/(\S+)\s*: (.*)$/);
    if (!m || SKIP.test(m[1])) continue;
    const path = m[2].split(" > ");
    if (/tobacco|weapon|firearm|ammunition|cigar|vap(e|ing)|hunting & shooting/i.test(path.slice(1).join(" "))) continue;
    rows.push(`${m[1]}|${path.at(-1)!}`);
  }
  writeFileSync("src/data/taxonomy.json", JSON.stringify({ source: "https://github.com/Shopify/product-taxonomy", licence: "MIT, Copyright (c) Shopify", version: VERSION, rows: rows.join("\n") }));
  console.log(`${rows.length} categories from ${VERSION}`);
}
main().catch((e) => { console.error(e); process.exit(1); });

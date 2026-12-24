/** Shared by the landing page and Help so an answer can't differ between them. */
export const FAQ = [
  { q: "Which stores do you check?", a: "Stores that share their catalogue with us through an official feed. We don't scrape, so some big names are missing until they or their affiliate network give us access. Every product page lists each store we checked, so you can see what the verdict is based on." },
  { q: "Do stores pay to rank higher?", a: "No. Listings are ordered by how well they match, whether they're in stock and what they cost in total. The scoring code has no input for commission. If a link can pay us, it says so beside the button." },
  { q: "Why does a product have no score?", a: "We need the same product at three stores, or about two weeks of its price history. Below that a score would be a guess, so we show the price and tell you what's missing." },
  { q: "Why is there no price history for some products?", a: "Some sources don't allow past prices to be kept. For those we show none. We never fill in a chart with estimates." },
  { q: "How fresh are prices?", a: "We ask the source again if our copy is more than a few minutes old, and each price shows when it was checked. Stores can still change a price between our check and your visit, so the store's own page is final." },
  { q: "Is the photo search accurate?", a: "Often, but several versions of a product can look the same. We tell you when we're unsure, and ask you to pick. A barcode or a readable model number is much more reliable." },
  { q: "What do you do with my data?", a: "We keep your email, settings, watchlist and lists so the product works. View and search history is only used for your home page, and you can turn it off. We don't sell data. You can download or delete all of it in Settings." },
  { q: "How do I stop alerts?", a: "Open the product or your watchlist and choose the watch button to change or remove one alert. Every email has a link that turns all of them off." },
] as const;

import http from "node:http";
import { PRODUCTS, SHOPS, type FxCode, type FxProduct } from "./catalog-data";

/**
 * Speaks the same JSON-RPC tools as Shopify Global Catalog, over invented data.
 * Copies how the live service behaved in December 2026: search and lookup return one featured
 * offer, get_product returns every store for one option, links aren't accepted as ids, and
 * keyless pages stop at 10.
 */
const port = Number(process.env.FIXTURE_PORT ?? 4010);
const base = `http://localhost:${port}`;
const overrides = new Map<string, number>(); // "productId:variantIndex:shop" → price
let mode: "ok" | "down" | "limited" = "ok";
/** Changes to one shop's own cart: a code's fate, stock, price, or the whole shop refusing us. */
const codeFate = new Map<string, FxCode["refuse"] | "ok">(), sold = new Set<string>(), cartPrice = new Map<string, number>(), shopMode = new Map<string, "down" | "none" | "refuse">(), answers = new Map<string, string>();
let log: { shop: string; tool: string }[] = [], carts = new Set<string>();

/** Where each invented product sits in Shopify's product taxonomy. */
const TAX: Record<string, string> = { hp1: "el-2-2-7-1", hp2: "el-2-2-7-1", hp3: "el-2-2-7-1", hp4: "el-2-2-7-1-3", lp1: "el-6-6", lp2: "el-6-6", lp3: "el-6-6", mn1: "el-17-1", mn2: "el-17-1", tv1: "el-17-4", tv2: "el-17-4", sd1: "el-7-9-14-9", sh1: "aa-8-1", sh2: "aa-8-3", od1: "lb-1-15", kt1: "hg-11-7-4-3", kt2: "hg-11-7-4-3",
  hm1: "hg-9-10-5", ty1: "tg-5-7", gm1: "el-7-9-12-11", gm2: "el-19", ph1: "el-4-8-5", ph2: "el-4-8-5", solo: "hb-2-3-1-4", sp1: "el-2-2-10-6", sp2: "el-2-2-10-6", sp3: "el-2-3-10-2" };

type Args = { cart?: { line_items: { item: { id: string }; quantity?: number }[]; discounts?: { codes: string[] } }; id?: string };
/** One shop's own endpoint, copying what real Shopify stores answered in December 2026. */
function storeTool(domain: string, tool: string, a: Args): object | null {
  const si = SHOPS.findIndex((x) => x.domain === domain), shop = SHOPS[si];
  if (tool === "search_locations") return { locations: (shop.stores ?? []).map(([country, city], i) => ({ id: `gid://fixture/Location/${si}${i}`, address: { address_country: country, address_locality: city } })) };
  if (tool === "ask_business") return { answer: { plain: answers.get(domain) ?? shop.answer ?? "The store's information does not list any current offers." } };
  if (tool === "cancel_cart") { carts.delete(a.id!); return { id: a.id }; }
  if (tool !== "create_cart") return null;
  const id = `gid://fixture/Cart/${log.length}`, lines = a.cart!.line_items.map((l) => {
    const [pid, vi, sh] = (l.item.id.split("/").pop() ?? "").split("-"), of = PRODUCTS.find((p) => p.id === pid)?.variants[Number(vi)]?.offers.find((x) => x.shop === Number(sh)), key = `${pid}:${vi}:${sh}`;
    return !of || sold.has(key) || of.stock === false ? null : { of, quantity: l.quantity ?? 1, price: cartPrice.get(key) ?? overrides.get(key) ?? of.price };
  }).filter((x) => x !== null), of = lines[0]?.of;
  carts.add(id);
  if (!of) return { id, line_items: [], totals: [], messages: [{ type: "warning", code: "merchandise_out_of_stock", content: "This product is sold out" }] };
  const price = lines.reduce((n, l) => n + l.price * l.quantity, 0), messages: object[] = [], applied: { code: string; title: string; amount: number }[] = [];
  let free = false, stacking = true;
  for (const code of a.cart!.discounts?.codes ?? []) {
    const c = shop.codes?.[code.toUpperCase()], fate = codeFate.get(code) ?? c?.refuse ?? "ok";
    if (!c || fate !== "ok" || (c.min && price < c.min) || (c.notOnSale && of.list)) { messages.push({ type: "warning", code: `discount_code_${c ? (fate === "ok" ? "user_ineligible" : fate) : "invalid"}`, content: fate === "expired" ? "This discount code has expired" : c ? "This discount code isn't valid for the items in your cart" : "Enter a valid discount code" }); continue; }
    if (applied.length && !(c.stacks && stacking)) { messages.push({ type: "warning", code: "discount_code_combination_disallowed", content: "This code can't be used with the other one" }); continue; }
    stacking &&= !!c.stacks; free ||= !!c.ship;
    applied.push({ code, title: code, amount: c.percent ? Math.round((price * c.percent) / 100) : c.off ?? 0 });
  }
  const off = applied.reduce((n, d) => n + d.amount, 0), ship = shop.ship, fee = !ship ? null : free || (ship.freeOver && price >= ship.freeOver) ? 0 : ship.fee;
  return { id, currency: "CAD", line_items: lines.map(({ quantity }) => ({ quantity })), discounts: { applied }, messages,
    totals: [{ type: "subtotal", amount: price }, { type: "discount", amount: -off }, { type: "tax", amount: 0 }, { type: "total", amount: price - off + (fee ?? 0) }],
    fulfillment: { methods: [{ type: "shipping", groups: [{ options: [{ title: "Pickup in store", totals: [{ type: "total", amount: 0 }] }, ...(fee == null ? [] : [{ title: "Standard shipping", totals: [{ type: "total", amount: fee }] }, { title: "Express", totals: [{ type: "total", amount: fee + 1500 }] }])] }] }] } };
}

const GLYPH: Record<string, string> = {
  headphones: '<path d="M80 170v-20a70 70 0 0 1 140 0v20"/><rect x="66" y="160" width="34" height="58" rx="16"/><rect x="200" y="160" width="34" height="58" rx="16"/>',
  earbuds: '<circle cx="110" cy="130" r="26"/><path d="M110 156v44"/><circle cx="190" cy="130" r="26"/><path d="M190 156v44"/>',
  laptop: '<rect x="80" y="95" width="140" height="92" rx="8"/><path d="M58 205h184l-12 12H70z"/>', monitor: '<rect x="62" y="85" width="176" height="106" rx="8"/><path d="M150 191v26M118 217h64"/>',
  tv: '<rect x="50" y="88" width="200" height="114" rx="6"/><path d="M100 216h100"/>', ssd: '<rect x="105" y="85" width="90" height="130" rx="16"/><path d="M130 190h40"/>',
  shoe: '<path d="M62 190v-48l26 6 34-22c14 30 46 42 92 46 20 2 28 10 28 24v6H62z"/><path d="M62 202h180"/>', backpack: '<rect x="96" y="100" width="108" height="118" rx="30"/><rect x="114" y="158" width="72" height="42" rx="10"/><path d="M130 100V88a20 20 0 0 1 40 0v12"/>',
  espresso: '<path d="M86 86h128v34H86zM98 120v96h104M202 120v22"/><rect x="128" y="172" width="40" height="30" rx="6"/><path d="M148 142v16"/>', vacuum: '<circle cx="150" cy="150" r="66"/><circle cx="150" cy="150" r="20"/>',
  blocks: '<rect x="84" y="158" width="64" height="48"/><rect x="152" y="158" width="64" height="48"/><rect x="118" y="106" width="64" height="48"/>', mouse: '<rect x="112" y="84" width="76" height="132" rx="38"/><path d="M150 84v44"/>',
  console: '<rect x="128" y="76" width="44" height="148" rx="10"/><path d="M140 100h20"/>', phone: '<rect x="112" y="72" width="76" height="156" rx="16"/><path d="M140 88h20"/>', box: '<rect x="90" y="110" width="120" height="86" rx="10"/><path d="M130 110V98h40v12"/>',
};
const svg = (g: string, hue: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#fff"/><g fill="hsl(${hue} 18% 80%)" stroke="hsl(${hue} 22% 26%)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${GLYPH[g] ?? GLYPH.box}</g></svg>`;

/** Store links carry a long number, as real ones do. */
const linkId = (p: FxProduct, vi: number, shop: number) => String(1_000_000 + PRODUCTS.indexOf(p) * 1000 + vi * 100 + shop);

function toUcp(p: FxProduct) {
  const image = [{ type: "image", url: `${base}/img/${p.glyph}/${p.hue}.svg` }];
  const variants = p.variants.flatMap((v, vi) => v.offers.map((of) => {
    const shop = SHOPS[of.shop];
    const amount = overrides.get(`${p.id}:${vi}:${of.shop}`) ?? of.price;
    return {
      id: `gid://fixture/ProductVariant/${p.id}-${vi}-${of.shop}`, title: v.opts ? Object.values(v.opts).join(" / ") : "Default Title", description: { plain: "" },
      ...(v.barcode ? { barcodes: [{ type: "UPC", value: v.barcode }] } : {}), url: `https://${shop.domain}/products/${slug(p)}?variant=${linkId(p, vi, of.shop)}`, checkout_url: `https://${shop.domain}/cart/${vi}:1`,
      price: { amount, currency: "CAD" }, ...(of.list ? { list_price: { amount: of.list, currency: "CAD" } } : {}), availability: { available: of.stock !== false, status: of.stock === false ? "out_of_stock" : "in_stock" },
      condition: [of.cond ?? "new"], options: Object.entries(v.opts ?? {}).map(([name, label]) => ({ name, label })), media: image, seller: { name: shop.name, domain: shop.domain, url: `https://${shop.domain}`, links: (shop.policies ?? ["refund_policy", "shipping_policy"]).map((type) => ({ type })) }, abroad: !!shop.abroad,
    };
  }));
  return { id: `gid://fixture/p/${p.id}`, title: p.title, description: { plain: p.description }, categories: [{ value: p.cat, taxonomy: "merchant" }], media: image, options: optionValues(p),
    ...(p.rating ? { rating: { value: p.rating[0], scale_max: 5, count: p.rating[1] } } : {}),
    metadata: { attributes: [{ name: "Brand", value: p.brand }], tech_specs: Object.entries(p.specs).map(([name, value]) => ({ name, value })), top_features: p.features ?? [] }, variants };
}
type Ucp = ReturnType<typeof toUcp>;
const slug = (p: FxProduct) => p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const optionValues = (p: FxProduct) => {
  const m = new Map<string, Set<string>>();
  for (const v of p.variants) for (const [n, l] of Object.entries(v.opts ?? {})) m.set(n, (m.get(n) ?? new Set()).add(l));
  return [...m].map(([name, l]) => ({ name, values: [...l].map((label) => ({ label })) }));
};
const featured = (u: Ucp, id?: string) => ({ ...u, variants: [u.variants.find((v) => v.id === id) ?? u.variants.find((v) => v.availability.available) ?? u.variants[0]] });
function detail(u: Ucp, selected?: { name: string; label: string }[]) {
  const want = selected ?? featured(u).variants[0].options;
  return { ...u, variants: u.variants.filter((v) => want.every((w) => v.options.some((o) => o.name === w.name && o.label === w.label))) };
}
const words = (s: string) => s.toLowerCase().replace(/([a-z])-(\d)/g, "$1$2").split(/[^a-z0-9]+/).filter((w) => w.length > 1);

/** Products the catalogue can't answer about for now. */
const broken = new Set<string>();
http.createServer(async (req, res) => {
  const url = new URL(req.url!, base);
  const rdap = url.pathname.match(/^\/rdap\/(.+)$/), store = url.pathname.match(/^\/store\/([^/]+)\/mcp$/);
  const send = (code: number, body: unknown, type = "application/json") => { res.writeHead(code, { "content-type": type, "access-control-allow-origin": "*" }); res.end(type === "application/json" ? JSON.stringify(body) : (body as string)); };
  const img = url.pathname.match(/^\/img\/(\w+)\/(\d+)\.svg$/);
  if (img) return send(200, svg(img[1], Number(img[2])), "image/svg+xml");
  if (url.pathname === "/health") return send(200, { ok: true });
  if (rdap) { const x = SHOPS.find((h) => h.domain === rdap[1]); return x && x.since !== null ? send(200, { events: [{ eventAction: "registration", eventDate: `${x.since ?? "2012-05-01"}T00:00:00Z` }] }) : send(404, {}); }
  if (url.pathname === "/__log") return send(200, { log, open: [...carts] });
  let raw = ""; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  if (url.pathname === "/__control") { // tests change prices and simulate outages here
    if (body.reset) { overrides.clear(); mode = "ok"; codeFate.clear(); sold.clear(); cartPrice.clear(); shopMode.clear(); broken.clear(); answers.clear(); log = []; carts = new Set(); }
    for (const [k, v] of Object.entries(body.prices ?? {})) overrides.set(k, v as number);
    if (body.mode) mode = body.mode;
    for (const [k, v] of Object.entries(body.codes ?? {})) codeFate.set(k, v as "ok");
    for (const [k, v] of Object.entries(body.cartPrices ?? {})) cartPrice.set(k, v as number);
    for (const [k, v] of Object.entries(body.shops ?? {})) shopMode.set(k, v as "down");
    for (const [k, v] of Object.entries(body.answers ?? {})) answers.set(k, v as string);
    for (const k of body.sold ?? []) sold.add(k);
    for (const k of body.broken ?? []) broken.add(k);
    return send(200, { ok: true });
  }
  if (mode === "down") return send(503, {});
  if (mode === "limited") return send(429, {});
  if ([...broken].some((id) => raw.includes(`gid://fixture/p/${id}"`))) return send(503, {});
  const { name, arguments: a } = body.params ?? {};
  if (!a?.meta?.["ucp-agent"]?.profile) return send(200, { jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "profile required" } });
  if (store) {
    log.push({ shop: store[1], tool: name });
    const m = shopMode.get(store[1]);
    if (m === "down") return send(503, {});
    if (m === "refuse") return send(403, {});
    const out = m === "none" || !SHOPS.some((x) => x.domain === store[1]) ? undefined : storeTool(store[1], name, a);
    if (out === undefined) return send(404, {});
    return send(200, out ? { jsonrpc: "2.0", id: body.id, result: { structuredContent: out } } : { jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Invalid params", data: `Tool not found: ${name}` } });
  }
  const c = a.catalog, near = !!c.filters?.ships_from?.length;
  let found: FxProduct[] = [], page: object | undefined;
  // Real stores' colours and sizes come back on the matching version of the product. Who it's for isn't an option, so it's skipped here.
  const asked: { name: string; values: string[] }[] = (c.filters?.attributes ?? []).filter((x: { name: string }) => x.name !== "Target gender");
  const fits = (v: Ucp["variants"][number]) => asked.every((x) => v.options.some((o) => o.name === x.name && x.values.some((y) => y.toLowerCase() === String(o.label).toLowerCase())));
  if (name === "search_catalog") {
    if (c.like?.length && !c.query) found = PRODUCTS.filter((p) => p.glyph === "headphones");
    else {
      const q = words(c.query ?? ""), cats: string[] | undefined = c.filters?.categories;
      if (cats?.some((x) => typeof x !== "string")) return send(200, { jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Invalid params: categories must be strings" } });
      const inside = (p: FxProduct) => !cats || cats.some((id) => TAX[p.id] === id || TAX[p.id]?.startsWith(`${id}-`));
      const digits = (c.query ?? "").replace(/\D/g, "");
      found = PRODUCTS.map((p) => { const t = words(`${p.title} ${p.brand} ${p.cat}`); return { p, s: q.filter((w) => t.some((x) => x.startsWith(w) || w.startsWith(x) && x.length > 3)).length + (digits.length >= 12 && p.variants.some((v) => v.barcode === digits) ? 99 : 0) }; })
        .filter((x) => inside(x.p) && (cats || x.s >= Math.max(1, Math.ceil(q.length * 0.4)))).sort((x, y) => y.s - x.s).map((x) => x.p);
    }
    const { min = 0, max = Infinity } = c.filters?.price ?? {};
    found = found.filter((p) => toUcp(p).variants.some((v) => v.price.amount >= min && v.price.amount <= max) && toUcp(p).variants.some((v) => fits(v)));
    const at = Number(c.pagination?.cursor ?? 0), n = Math.min(c.pagination?.limit ?? 10, 10), all = Math.min(found.length, 20);
    found = found.slice(at, Math.min(at + n, all));
    page = { has_next_page: at + n < all, total_count: all, ...(at + n < all ? { cursor: String(at + n) } : {}) };
  } else if (name === "lookup_catalog" || name === "get_product") {
    const ids: string[] = c.ids ?? [c.id];
    found = PRODUCTS.filter((p) => ids.some((id) => id === `gid://fixture/p/${p.id}` || toUcp(p).variants.some((v) => v.id === id || id === `gid://shopify/ProductVariant/${v.url.split("variant=")[1]}`)));
  }
  const here = (u: Ucp): Ucp => (near ? { ...u, variants: u.variants.filter((v) => !v.abroad) } : u);
  const structuredContent = name === "get_product"
    ? { product: found[0] ? here(detail(toUcp(found[0]), c.selected)) : undefined, messages: found[0] ? [] : [{ type: "info", code: "not_found", content: c.id }] }
    : { ...(page ? { pagination: page } : {}), products: found.map((p) => { const u = toUcp(p); return featured(u, (asked.length ? u.variants.find((v) => fits(v) && v.availability.available) : undefined)?.id ?? u.variants.find((v) => c.ids?.some((id: string) => id.endsWith(`/${v.url.split("variant=")[1]}`)))?.id ?? c.ids?.[0]); }) };
  send(200, { jsonrpc: "2.0", id: body.id, result: { structuredContent } });
}).listen(port, () => console.log(`Fixture catalogue on ${base}`));

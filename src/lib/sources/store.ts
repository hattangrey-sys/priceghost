import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "../env";
import type { Region } from "../pricing";
import type { AttemptResult } from "@/db/schema";
import type { Market } from "./types";

/**
 * Talks to one shop's own published agent endpoint (UCP). Shops offer it so that software can price a cart and
 * answer shoppers' questions. We use it to read, never to buy: the only tools named here are the ones below, and
 * nothing in this file can start a checkout, send payment details or sign in. Every cart we open is closed again.
 */
type Tool = "create_cart" | "cancel_cart" | "ask_business" | "search_locations";
export class StoreError extends Error {
  constructor(public kind: "unsupported" | "blocked" | "busy" | "down", message: string, public retryAfterSec = 0) { super(message); this.name = "StoreError"; }
}

/** Only plain public shop addresses, which come from catalogue listings and never from a visitor. */
export function shopHost(raw: string | null | undefined): string | null {
  const h = (raw ?? "").toLowerCase().trim();
  return h.length <= 253 && /^(?=.{4,})([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,61}$/.test(h) && !/\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|onion|arpa)$/.test(h) ? h : null;
}
const profile = () => env.shopify.profileUrl || `${env.appUrl}/.well-known/ucp-agent.json`;
const fixtureBase = () => (env.fixtureUrl ? new URL(env.fixtureUrl).origin : null);

async function call(host: string, tool: Tool, args: Record<string, unknown>, timeoutMs = 9000): Promise<Record<string, unknown>> {
  const safe = shopHost(host);
  if (!safe) throw new StoreError("unsupported", "Not a shop address");
  const fx = fixtureBase(), url = fx ? `${fx}/store/${safe}/mcp` : `https://${safe}/api/ucp/mcp`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "PriceGhost/1.0" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: { meta: { "ucp-agent": { profile: profile() }, ...(tool === "cancel_cart" ? { "idempotency-key": randomUUID() } : {}) }, ...args } } }),
    });
  } catch (e) { throw new StoreError("down", `No answer (${(e as Error).name})`); }
  if (res.status === 429) throw new StoreError("busy", "Asked us to slow down", Math.min(3600, Number(res.headers.get("retry-after")) || 60));
  if (res.status === 404 || res.status === 405 || (res.status >= 300 && res.status < 400)) throw new StoreError("unsupported", "Doesn't offer cart checks");
  // A refusal is an answer. We take it and stop asking for a while.
  if (res.status === 401 || res.status === 403) throw new StoreError("blocked", "Refused the request");
  if (!res.ok) throw new StoreError("down", `Returned ${res.status}`);
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; data?: unknown }; result?: { structuredContent?: Record<string, unknown>; content?: { type: string; text?: string }[] } } | null;
  let sc = body?.result?.structuredContent;
  const text = body?.result?.content?.find((c) => c.type === "text")?.text;
  if (!sc && text) { try { sc = JSON.parse(text); } catch { /* handled below */ } }
  if (!sc && /tool not found/i.test(`${body?.error?.message} ${body?.error?.data}`)) throw new StoreError("unsupported", "Doesn't offer this");
  if (!sc) throw new StoreError("down", body?.error?.message?.slice(0, 200) ?? "Unreadable answer");
  return sc;
}

/* ── Cart ── */
const Total = z.object({ type: z.string(), amount: z.number() });
const Cart = z.object({
  id: z.string().nullish(),
  currency: z.string().nullish(),
  line_items: z.array(z.unknown()).default([]),
  discounts: z.object({ applied: z.array(z.object({ code: z.string().nullish(), title: z.string().nullish(), amount: z.number(), automatic: z.boolean().nullish() })).nullish() }).nullish(),
  totals: z.array(Total).default([]),
  fulfillment: z.object({ methods: z.array(z.object({ type: z.string().nullish(), groups: z.array(z.object({ options: z.array(z.object({ title: z.string().nullish(), totals: z.array(Total).nullish() })).nullish() })).nullish() })).nullish() }).nullish(),
  messages: z.array(z.object({ type: z.string().nullish(), code: z.string().nullish(), content: z.string().nullish() })).nullish(),
});
export type CartAnswer = {
  inStock: boolean; /** Different products that made it into the cart. */ lines: number; subtotal: number; currency: string | null;
  automatic: { title: string; amount: number }[];
  codes: { code: string; title: string; amount: number }[];
  shipping: { amount: number; title: string } | null;
  messages: { code: string; content: string }[];
};
const PICKUP = /pick[\s-]?up|in[\s-]store|curbside|cueillette|ramassage|en magasin|local delivery/i;

export async function priceCart(host: string, input: { variantId?: string; /** Several products at once. */ lines?: { variantId: string; quantity: number }[]; market: Market; currency: string; region: Region; codes?: string[] }): Promise<CartAnswer> {
  const { region: r, codes = [] } = input;
  const address = { address_country: input.market, address_region: r.code, postal_code: r.postal };
  const raw = await call(host, "create_cart", { cart: {
    line_items: (input.lines ?? [{ variantId: input.variantId!, quantity: 1 }]).map((l) => ({ item: { id: l.variantId.split("?")[0] }, quantity: l.quantity })),
    context: { ...address, currency: input.currency },
    ...(codes.length ? { discounts: { codes } } : {}),
    fulfillment: { methods: [{ type: "shipping", destinations: [{ address_locality: r.city, ...address }] }] },
  } });
  const p = Cart.safeParse(raw.cart ?? raw);
  const id = (raw.cart as { id?: string } | undefined)?.id ?? (raw as { id?: string }).id;
  if (id) await call(host, "cancel_cart", { id }, 5000).catch(() => {}); // carts lapse by themselves if this fails
  if (!p.success) throw new StoreError("down", "Unreadable cart");
  const c = p.data, amount = (l: { type: string; amount: number }[] | null | undefined, type: string) => l?.find((x) => x.type === type)?.amount;
  // Options come with a price each. Collecting it yourself isn't delivery, so a free pickup option doesn't count.
  const options = (c.fulfillment?.methods ?? []).filter((m) => m.type !== "pickup").flatMap((m) => m.groups ?? []).flatMap((g) => g.options ?? [])
    .map((o) => ({ title: o.title ?? "Delivery", amount: amount(o.totals, "total") })).filter((o): o is { title: string; amount: number } => o.amount != null && !PICKUP.test(o.title));
  const applied = c.discounts?.applied ?? [];
  // A delivery promotion is listed with the others but takes nothing off the product, and the cart's own totals say so.
  const off = Math.abs(amount(c.totals, "items_discount") ?? 0) + Math.abs(amount(c.totals, "discount") ?? 0);
  return {
    inStock: c.line_items.length > 0, lines: c.line_items.length, subtotal: amount(c.totals, "subtotal") ?? 0, currency: c.currency ?? null,
    automatic: applied.filter((d) => !d.code && d.amount > 0 && off > 0).map((d) => ({ title: (d.title ?? "Store promotion").slice(0, 120), amount: d.amount })),
    codes: applied.filter((d) => d.code).map((d) => ({ code: d.code!, title: (d.title ?? d.code!).slice(0, 120), amount: d.amount })),
    shipping: options.sort((a, b) => a.amount - b.amount)[0] ?? null,
    messages: (c.messages ?? []).map((m) => ({ code: m.code ?? "", content: (m.content ?? "").slice(0, 300) })),
  };
}

const REFUSED: [RegExp, AttemptResult][] = [[/expired/, "expired"], [/combination/, "no_combine"], [/not_logged_in/, "sign_in"], [/ineligible/, "ineligible"], [/invalid/, "invalid"], [/already_applied/, "applied"]];
/** What a cart says about one code. "not_applied" means accepted without a word but nothing came off. */
export function readCode(a: CartAnswer, code: string): { result: AttemptResult; storeCode: string | null; message: string | null; discount: number | null } {
  if (!a.inStock) return { result: "unavailable", storeCode: null, message: "The product is out of stock, so the code couldn't be tried", discount: null };
  const hit = a.codes.find((c) => c.code.toLowerCase() === code.toLowerCase());
  if (hit) return { result: "applied", storeCode: null, message: hit.title, discount: hit.amount };
  const m = a.messages.find((x) => x.code.startsWith("discount_code"));
  return { result: m ? REFUSED.find(([re]) => re.test(m.code))?.[1] ?? "invalid" : "not_applied", storeCode: m?.code ?? null, message: m?.content ?? null, discount: null };
}

/* ── Questions and addresses ── */
export async function askStore(host: string, query: string, market: Market): Promise<string | null> {
  const r = await call(host, "ask_business", { ask: { query, context: { address_country: market, language: "en" } } }, 20_000);
  const a = r.answer as { plain?: unknown } | string | undefined, text = typeof a === "string" ? a : a?.plain;
  return typeof text === "string" && text.trim() ? text.trim().slice(0, 4000) : null;
}
export async function storeLocations(host: string): Promise<{ country: string; city: string | null }[]> {
  // Shops with no walk-in stores don't offer this question at all.
  const r = await call(host, "search_locations", { location: {} }).catch((e) => { if (e instanceof StoreError && e.kind === "unsupported" && e.message === "Doesn't offer this") return { locations: [] }; throw e; });
  const seen = new Map<string, { country: string; city: string | null }>();
  for (const l of (Array.isArray(r.locations) ? r.locations : []) as { id?: string; address?: Record<string, unknown> }[]) {
    const a = l.address ?? {}, country = typeof a.address_country === "string" ? a.address_country.toUpperCase() : "";
    if (country) seen.set(l.id ?? JSON.stringify(a), { country, city: typeof a.address_locality === "string" ? a.address_locality.slice(0, 60) : null });
  }
  return [...seen.values()];
}

/** When a web address was first registered, from the public registry. Null when the registry doesn't say. */
export async function domainRegistered(domain: string): Promise<Date | null> {
  if (!shopHost(domain)) return null;
  const parts = domain.split("."), two = /^(co|com|net|org|gov|ac|on|qc|bc|ab)$/.test(parts.at(-2) ?? "") ? 3 : 2, root = parts.slice(-two).join("."), fx = fixtureBase();
  const r = await fetch(fx ? `${fx}/rdap/${root}` : `https://rdap.org/domain/${root}`, { headers: { accept: "application/rdap+json" }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new StoreError("down", `Registry returned ${r.status}`);
  const b = (await r.json()) as { events?: { eventAction?: string; eventDate?: string }[] };
  const d = new Date(b.events?.find((e) => e.eventAction === "registration")?.eventDate ?? NaN);
  return Number.isNaN(d.getTime()) ? null : d;
}

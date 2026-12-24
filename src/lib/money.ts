/** All money is integer minor units plus an ISO 4217 code. Never floats. */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "HUF"]);

export type Currency = string;

export function exponent(currency: Currency): number {
  return ZERO_DECIMAL.has(currency) ? 0 : 2;
}

export function toMinor(value: string | number, currency: Currency): number | null {
  const n = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n) || String(value).trim() === "") return null;
  return Math.round(n * 10 ** exponent(currency));
}

const cache = new Map<string, Intl.NumberFormat>();

export function formatMoney(minor: number, currency: Currency, opts: { whole?: boolean } = {}): string {
  const exp = exponent(currency);
  const digits = opts.whole ? 0 : exp;
  const key = `${currency}:${digits}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    cache.set(key, f);
  }
  return f.format(minor / 10 ** exp);
}

/** Whole-percent difference of `a` below `b`. Positive means a is cheaper. */
export function percentBelow(a: number, b: number): number {
  if (b <= 0) return 0;
  return Math.round(((b - a) / b) * 100);
}

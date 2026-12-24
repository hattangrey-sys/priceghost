import { toMinor } from "./money";
type Q = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
export const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).flatMap((s) => s.split("|")).map((s) => s.trim()).filter(Boolean).slice(0, 20);
export const cents = (v: string | string[] | undefined) => { const s = one(v); const n = s && /^[\d.,$\s]+$/.test(s) ? toMinor(s, "CAD") : null; return n && n > 0 && n < 1e8 ? n : undefined; };
export const paying = (q: Q) => { const minor = cents(q.paying); return minor ? { raw: (minor / 100).toFixed(2), minor } : null; };

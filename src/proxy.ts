import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/lib/site";

export function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const https = siteUrl().startsWith("https://");
  const fixture = process.env.FIXTURE_CATALOG_URL ? " http://localhost:*" : "";
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // inline style attributes drive the motion system
    `img-src 'self' blob: data: https:${fixture}`, // product photos load straight from each store
    "font-src 'self'", `connect-src 'self'${dev ? " ws:" : ""}`, "media-src 'self' blob:", "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'none'",
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com", "frame-ancestors 'none'", ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const h = new Headers(req.headers);
  h.set("x-nonce", nonce); h.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: h } });
  const set = (k: string, v: string) => res.headers.set(k, v);
  set("content-security-policy", csp); set("x-content-type-options", "nosniff"); set("referrer-policy", "strict-origin-when-cross-origin"); set("x-frame-options", "DENY");
  set("permissions-policy", "camera=(self), microphone=(), geolocation=(), payment=()"); set("cross-origin-opener-policy", "same-origin");
  // Shared links carry the sharer's referral code.
  const ref = req.nextUrl.searchParams.get("ref");
  if (ref && /^[a-z0-9]{6,12}$/.test(ref)) res.cookies.set("pg_ref", ref, { maxAge: 30 * 86400, httpOnly: true, sameSite: "lax", path: "/", secure: https });
  if (https) set("strict-transport-security", "max-age=63072000; includeSubDomains");
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|sw.js|icon|apple-icon).*)"] };

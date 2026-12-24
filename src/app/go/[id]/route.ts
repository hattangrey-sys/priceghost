import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { mayPayUs } from "@/lib/affiliate";
import { env } from "@/lib/env";
import { track } from "@/lib/events";

/** Only ever redirects to a store address already saved for a listing, so it can't be used as an open redirect. */
export async function GET(_: Request, ctx: RouteContext<"/go/[id]">) {
  const { id } = await ctx.params;
  const home = Response.redirect(new URL("/home?gone=1", env.appUrl), 302);
  if (!z.uuid().safeParse(id).success) return home;
  const [l] = await db.select({ url: t.listings.url, source: t.listings.source, domain: t.retailers.domain }).from(t.listings).innerJoin(t.retailers, eq(t.retailers.id, t.listings.retailerId)).where(eq(t.listings.id, id));
  if (!l || !l.url.startsWith("https://")) return home;
  const affiliate = mayPayUs(l.source);
  await db.insert(t.affiliateClicks).values({ retailerDomain: l.domain, source: l.source, affiliate });
  track("store_click", { affiliate });
  return new Response(null, { status: 302, headers: { location: l.url, "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "strict-origin-when-cross-origin" } });
}

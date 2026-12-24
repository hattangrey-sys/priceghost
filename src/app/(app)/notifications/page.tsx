import type { Metadata } from "next";
import { desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { Afterimage } from "@/components/ghost/afterimage";
import { Ago, ProductImage } from "@/components/product/bits";
import { PageHead } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { requireViewer } from "@/lib/session";
import { MarkRead } from "./mark";
export const metadata: Metadata = { title: "Notifications" };
export default async function Notifications() {
  const v = await requireViewer("/notifications"), list = await db.select().from(t.notifications).where(eq(t.notifications.userId, v.id)).orderBy(desc(t.notifications.createdAt)).limit(100), unread = list.filter((n) => !n.readAt).length;
  // Photos come from the live catalogue. Keeping copies in old alerts would outlast what sources allow.
  const pid = (h: string | null) => h?.match(/^\/p\/([0-9a-f-]{36})/)?.[1], ids = [...new Set(list.map((n) => pid(n.href)).filter((x) => !!x))] as string[];
  const images = new Map(ids.length ? (await db.select({ id: t.products.id, url: t.products.imageUrl }).from(t.products).where(inArray(t.products.id, ids))).map((r) => [r.id, r.url]) : []);
 
  return <><PageHead title="Notifications" aside={<><MarkRead unread={unread} /><ButtonLink href="/settings#alerts" size="sm">Alert settings</ButtonLink></>} />
    {list.length ? <ul className="stagger divide-y divide-line border-y border-line">{list.map((n, i) => { const { from, to, currency = "CAD" } = n.data; return <li key={n.id} style={{ "--i": i } as React.CSSProperties} className={cn("relative grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-5 sm:grid-cols-[4rem_minmax(0,1fr)_auto]", !n.readAt && "before:absolute before:top-1/2 before:-left-3 before:size-1.5 before:-translate-y-1/2 before:rounded-full before:bg-accent")}><ProductImage src={images.get(pid(n.href) ?? "") ?? null} alt="" className="size-16 rounded-control" /><div className="min-w-0"><p className="font-medium">{n.href ? <Link href={n.href} className="after:absolute after:inset-0">{n.title}</Link> : n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</p><p className="text-soft">{n.body}</p><p className="mt-1 text-sm text-muted"><Ago iso={n.createdAt.toISOString()} /></p></div>{to && <p className="text-2xl max-sm:col-start-2 max-sm:pt-2 sm:pt-3 sm:pr-3 sm:pl-6"><Afterimage size="sm" now={formatMoney(to, currency)} before={from ? formatMoney(from, currency) : null} /></p>}</li>; })}</ul>
      : <EmptyState title="No alerts yet" tone="asleep" action={<ButtonLink href="/watchlist" variant="primary">Go to your watchlist</ButtonLink>}><p>When a price you&apos;re watching hits your target, it shows up here{v.profile.emailAlerts && v.emailVerified ? " and in your email" : ""}.</p></EmptyState>}</>;
}

import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { PageHead } from "@/components/shell/page";
import { EmptyState } from "@/components/ui/states";
import { db, schema as t } from "@/db";
import { requireViewer } from "@/lib/session";
import { NewList } from "./[id]/tools";
export const metadata: Metadata = { title: "Ghost Lists" };
export default async function Lists() {
  const v = await requireViewer("/lists");
  const lists = await db.select({ id: t.ghostLists.id, name: t.ghostLists.name, n: sql<number>`count(${t.ghostListItems.id})::int` }).from(t.ghostLists).leftJoin(t.ghostListItems, eq(t.ghostListItems.listId, t.ghostLists.id)).where(eq(t.ghostLists.userId, v.id)).groupBy(t.ghostLists.id).orderBy(desc(t.ghostLists.createdAt));
  return <><PageHead title="Ghost Lists" aside={<NewList />}>Buying several things? Put them on one list. We work out which stores to use so the whole order costs least, shipping included.</PageHead>
    {lists.length ? <ul className="divide-y divide-line border-y border-line">{lists.map((l) => <li key={l.id}><Link href={`/lists/${l.id}`} className="flex min-h-18 items-center justify-between gap-4 transition-colors hover:text-accent"><span className="font-display text-xl">{l.name}</span><span className="text-muted">{l.n} {l.n === 1 ? "product" : "products"}</span></Link></li>)}</ul> : <EmptyState title="No lists yet"><p>Make one for a PC build, a move, or gifts. Then add products from their pages.</p></EmptyState>}</>;
}

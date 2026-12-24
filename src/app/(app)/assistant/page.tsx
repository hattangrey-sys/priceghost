import type { Metadata } from "next";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/shell/page";
import { db, schema as t } from "@/db";
import { aiConfigured } from "@/lib/ai/client";
import { getCards, refreshProducts } from "@/lib/catalog/service";
import { isFixtureMode } from "@/lib/sources/registry";
import { one } from "@/lib/params";
import { getMarket, getViewer } from "@/lib/session";
import { Chat, type Msg } from "./chat";
export const metadata: Metadata = { title: "AI assistant" };

export default async function Assistant({ searchParams }: PageProps<"/assistant">) {
  const v = await getViewer(), want = one((await searchParams).c);
  if (!v) return <><PageHead title="Ask before you buy">Describe what you need and your budget. The assistant searches live store prices, compares what it finds and tells you what it would pick.</PageHead><div className="flex gap-3"><ButtonLink variant="primary" href="/signup?next=/assistant">Create a free account</ButtonLink><ButtonLink href="/login?next=/assistant">Sign in</ButtonLink></div><p className="mt-4 text-sm text-muted">Free accounts get 10 messages a day.</p></>;
  const convos = await db.select({ id: t.aiConversations.id, title: t.aiConversations.title }).from(t.aiConversations).where(eq(t.aiConversations.userId, v.id)).orderBy(desc(t.aiConversations.updatedAt)).limit(20);
  const cur = convos.find((c) => c.id === want);
  let messages: Msg[] = [];
  if (cur) {
    const rows = await db.select().from(t.aiMessages).where(and(eq(t.aiMessages.conversationId, cur.id), inArray(t.aiMessages.role, ["user", "assistant"]))).orderBy(asc(t.aiMessages.createdAt)).limit(200);
    const ids = [...new Set(rows.flatMap((r) => r.productIds))].slice(-24), market = await getMarket();
    await refreshProducts(ids, market);
    const cards = await getCards(ids, market);
    messages = rows.map((r) => ({ role: r.role as "user" | "assistant", text: r.text, products: r.productIds.map((id) => cards.find((c) => c.id === id)).filter((c) => !!c) }));
  }
  return <Chat key={cur?.id ?? "new"} initial={messages} conversation={cur?.id ?? null} convos={convos} ai={aiConfigured()} fixture={isFixtureMode()} />;
}

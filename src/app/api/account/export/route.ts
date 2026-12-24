import { eq, inArray } from "drizzle-orm";
import { db, schema as t } from "@/db";
import { problem } from "@/lib/http";
import { getViewer } from "@/lib/session";

/** Everything we hold about the person, as one JSON file. */
export async function GET() {
  const v = await getViewer();
  if (!v) return problem(401, "Sign in first.");
  const mine = <T extends { userId: typeof t.watchItems.userId }>(x: T) => eq(x.userId, v.id);
  const convos = await db.select().from(t.aiConversations).where(eq(t.aiConversations.userId, v.id));
  const lists = await db.select().from(t.ghostLists).where(eq(t.ghostLists.userId, v.id));
  const data = {
    exportedAt: new Date().toISOString(), account: { name: v.name, email: v.email, emailVerified: v.emailVerified, plan: v.plan }, profile: v.profile,
    tracked: await db.select({ product: t.products.title, option: t.productVariants.label, savedPrice: t.watchItems.savedPrice, targetPrice: t.watchItems.targetPrice, currency: t.watchItems.currency, addedAt: t.watchItems.createdAt }).from(t.watchItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.watchItems.variantId)).innerJoin(t.products, eq(t.products.id, t.productVariants.productId)).where(mine(t.watchItems)),
    lists: await Promise.all(lists.map(async (l) => ({ name: l.name, items: await db.select({ product: t.products.title, option: t.productVariants.label, quantity: t.ghostListItems.quantity }).from(t.ghostListItems).innerJoin(t.productVariants, eq(t.productVariants.id, t.ghostListItems.variantId)).innerJoin(t.products, eq(t.products.id, t.productVariants.productId)).where(eq(t.ghostListItems.listId, l.id)) }))),
    notifications: await db.select().from(t.notifications).where(eq(t.notifications.userId, v.id)), searches: await db.select().from(t.searchHistory).where(eq(t.searchHistory.userId, v.id)),
    priceChecks: await db.select({ price: t.shopperReports.price, currency: t.shopperReports.currency, store: t.shopperReports.storeName, at: t.shopperReports.createdAt }).from(t.shopperReports).where(eq(t.shopperReports.userId, v.id)),
    assistant: convos.length ? await db.select({ conversationId: t.aiMessages.conversationId, role: t.aiMessages.role, text: t.aiMessages.text, at: t.aiMessages.createdAt }).from(t.aiMessages).where(inArray(t.aiMessages.conversationId, convos.map((c) => c.id))) : [],
  };
  return new Response(JSON.stringify(data, null, 2), { headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="priceghost-data.json"', "cache-control": "no-store" } });
}

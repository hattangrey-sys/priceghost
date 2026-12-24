"use server";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { act, fail, Id, Money, type Result } from "@/lib/action";
import { getCards } from "@/lib/catalog/service";
import { track } from "@/lib/events";
import { MARKETS, type Market } from "@/lib/sources/types";

const Alert = { target: z.union([z.literal(""), Money]).optional(), drop: z.number().int().min(0).max(90).optional() };

export async function addWatch(input: unknown): Promise<Result<{ id: string }>> {
  return act(z.object({ variantId: Id, watchlistId: Id.optional(), ...Alert }), input, async (v, d) => {
    const [variant] = await db.select().from(t.productVariants).where(eq(t.productVariants.id, d.variantId));
    if (!variant) return fail("We couldn't find that product.");
    const market = v.profile.market as Market;
    const [list] = await db.select().from(t.watchlists).where(and(eq(t.watchlists.userId, v.id), d.watchlistId ? eq(t.watchlists.id, d.watchlistId) : undefined)).orderBy(t.watchlists.createdAt).limit(1);
    if (!list) return fail("We couldn't find that watchlist.");
    const [card] = await getCards([variant.productId], market, { variantIds: [d.variantId], includeUsed: v.profile.includeUsed });
    const target = typeof d.target === "number" ? d.target : null;
    const values = { targetPrice: target, anyDropPercent: d.drop || (target ? null : 5), watchlistId: list.id };
    const id = await db.transaction(async (tx) => {
      // Lock the person's row so two tabs can't slip past the plan limit together.
      await tx.select().from(t.profiles).where(eq(t.profiles.userId, v.id)).for("update");
      const [mine] = await tx.select({ id: t.watchItems.id }).from(t.watchItems).where(and(eq(t.watchItems.userId, v.id), eq(t.watchItems.variantId, d.variantId), eq(t.watchItems.market, market)));
      if (!mine && (await tx.$count(t.watchItems, eq(t.watchItems.userId, v.id))) >= v.limits.tracked) return null;
      const [row] = await tx.insert(t.watchItems).values({ userId: v.id, variantId: d.variantId, market, currency: MARKETS[market].currency, savedPrice: card?.price ?? null, lastCheckedAt: card?.price ? new Date() : null, lastCheckStatus: card?.price ? "ok" : null, ...values })
        .onConflictDoUpdate({ target: [t.watchItems.userId, t.watchItems.variantId, t.watchItems.market], set: { ...values, lastNotifiedPrice: null } }).returning({ id: t.watchItems.id });
      return row.id;
    });
    if (!id) return fail(`You're tracking ${v.limits.tracked} products, the most your plan allows. Remove one or upgrade.`, { upgrade: true });
    track("watch_add", { target: target != null });
    revalidatePath("/watchlist"); revalidatePath("/home");
    return { ok: true, id };
  });
}
export async function removeWatch(input: unknown): Promise<Result> {
  return act(z.object({ variantId: Id }), input, async (v, d) => {
    await db.delete(t.watchItems).where(and(eq(t.watchItems.userId, v.id), eq(t.watchItems.variantId, d.variantId)));
    track("watch_remove"); revalidatePath("/watchlist"); revalidatePath("/home");
    return { ok: true };
  });
}
export async function saveWatchlist(input: unknown): Promise<Result<{ id: string }>> {
  return act(z.object({ id: Id.optional(), name: z.string().trim().min(1, "Give the list a name").max(40, "Keep the name under 40 characters") }), input, async (v, d) => {
    if (!d.id && (await db.$count(t.watchlists, eq(t.watchlists.userId, v.id))) >= v.limits.lists) return fail(`Your plan includes ${v.limits.lists} watchlists.`, { upgrade: true });
    const [clash] = await db.select({ id: t.watchlists.id }).from(t.watchlists).where(and(eq(t.watchlists.userId, v.id), eq(t.watchlists.name, d.name)));
    if (clash && clash.id !== d.id) return fail("You already have a watchlist with that name.");
    const [row] = d.id ? await db.update(t.watchlists).set({ name: d.name }).where(and(eq(t.watchlists.id, d.id), eq(t.watchlists.userId, v.id))).returning() : await db.insert(t.watchlists).values({ userId: v.id, name: d.name }).returning();
    if (!row) return fail("We couldn't find that watchlist.");
    revalidatePath("/watchlist");
    return { ok: true, id: row.id };
  });
}
export async function deleteWatchlist(input: unknown): Promise<Result> {
  return act(z.object({ id: Id }), input, async (v, d) => {
    const mine = await db.select().from(t.watchlists).where(eq(t.watchlists.userId, v.id)).orderBy(t.watchlists.createdAt);
    if (mine.length < 2) return fail("Keep at least one watchlist.");
    if (!mine.some((l) => l.id === d.id)) return fail("We couldn't find that watchlist.");
    await db.delete(t.watchlists).where(and(eq(t.watchlists.id, d.id), eq(t.watchlists.userId, v.id)));
    revalidatePath("/watchlist");
    return { ok: true };
  });
}
export async function moveWatch(input: unknown): Promise<Result> {
  return act(z.object({ itemId: Id, watchlistId: Id }), input, async (v, d) => {
    const [l] = await db.select().from(t.watchlists).where(and(eq(t.watchlists.id, d.watchlistId), eq(t.watchlists.userId, v.id)));
    if (!l) return fail("We couldn't find that watchlist.");
    await db.update(t.watchItems).set({ watchlistId: l.id }).where(and(eq(t.watchItems.id, d.itemId), eq(t.watchItems.userId, v.id)));
    revalidatePath("/watchlist");
    return { ok: true };
  });
}
export async function markRead(input: unknown): Promise<Result> {
  return act(z.object({ ids: z.array(Id).max(200).optional() }), input, async (v, d) => {
    await db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.userId, v.id), d.ids ? inArray(t.notifications.id, d.ids.length ? d.ids : ["00000000-0000-0000-0000-000000000000"]) : undefined));
    revalidatePath("/notifications", "layout");
    return { ok: true };
  });
}

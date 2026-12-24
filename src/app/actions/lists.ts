"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { act, fail, Id, type Result } from "@/lib/action";

const owned = async (userId: string, id: string) => (await db.select().from(t.ghostLists).where(and(eq(t.ghostLists.id, id), eq(t.ghostLists.userId, userId))))[0];
const Name = z.string().trim().min(1, "Give the list a name").max(60, "Keep the name under 60 characters");
const MAX_ITEMS = 40;

export async function createList(input: unknown): Promise<Result<{ id: string }>> {
  return act(z.object({ name: Name, variantId: Id.optional() }), input, async (v, d) => {
    if ((await db.$count(t.ghostLists, eq(t.ghostLists.userId, v.id))) >= v.limits.lists) return fail(`Your plan includes ${v.limits.lists} Ghost Lists.`, { upgrade: true });
    const [l] = await db.insert(t.ghostLists).values({ userId: v.id, name: d.name }).returning();
    if (d.variantId) await db.insert(t.ghostListItems).values({ listId: l.id, variantId: d.variantId });
    revalidatePath("/lists");
    return { ok: true, id: l.id };
  });
}
export async function addToList(input: unknown): Promise<Result<{ id: string }>> {
  return act(z.object({ listId: Id, variantId: Id }), input, async (v, d) => {
    if (!(await owned(v.id, d.listId))) return fail("We couldn't find that list.");
    if ((await db.$count(t.ghostListItems, eq(t.ghostListItems.listId, d.listId))) >= MAX_ITEMS) return fail(`A list holds up to ${MAX_ITEMS} products.`);
    await db.insert(t.ghostListItems).values({ listId: d.listId, variantId: d.variantId }).onConflictDoNothing();
    revalidatePath(`/lists/${d.listId}`);
    return { ok: true, id: d.listId };
  });
}
export async function setQuantity(input: unknown): Promise<Result> {
  return act(z.object({ listId: Id, itemId: Id, quantity: z.number().int().min(0).max(99) }), input, async (v, d) => {
    if (!(await owned(v.id, d.listId))) return fail("We couldn't find that list.");
    const where = and(eq(t.ghostListItems.id, d.itemId), eq(t.ghostListItems.listId, d.listId));
    if (d.quantity === 0) await db.delete(t.ghostListItems).where(where);
    else await db.update(t.ghostListItems).set({ quantity: d.quantity }).where(where);
    revalidatePath(`/lists/${d.listId}`);
    return { ok: true };
  });
}
export async function renameList(input: unknown): Promise<Result> {
  return act(z.object({ id: Id, name: Name }), input, async (v, d) => {
    if (!(await owned(v.id, d.id))) return fail("We couldn't find that list.");
    await db.update(t.ghostLists).set({ name: d.name }).where(eq(t.ghostLists.id, d.id));
    revalidatePath("/lists", "layout");
    return { ok: true };
  });
}
export async function deleteList(input: unknown): Promise<Result> {
  return act(z.object({ id: Id }), input, async (v, d) => {
    await db.delete(t.ghostLists).where(and(eq(t.ghostLists.id, d.id), eq(t.ghostLists.userId, v.id)));
    revalidatePath("/lists", "layout");
    return { ok: true };
  });
}

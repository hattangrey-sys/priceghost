import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { assistant } from "@/lib/ai/assistant";
import { track } from "@/lib/events";
import { problem } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

export const maxDuration = 180;
const Body = z.object({ message: z.string().trim().min(2).max(1000), conversationId: z.uuid().nullish() });

/** Newline-delimited JSON, one chunk per line. */
export async function POST(req: Request) {
  const v = await getViewer();
  if (!v) return problem(401, "Sign in to use the assistant.");
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return problem(400, "Write a question between 2 and 1,000 characters.");
  let convo = p.data.conversationId ?? null;
  if (convo) {
    const [mine] = await db.select().from(t.aiConversations).where(and(eq(t.aiConversations.id, convo), eq(t.aiConversations.userId, v.id)));
    if (!mine) return problem(404, "That conversation no longer exists.");
  }
  const quota = await rateLimit(`ai:${v.id}`, v.limits.aiPerDay, 86400);
  if (!quota.ok) return problem(429, `You've used today's ${v.limits.aiPerDay} messages.${v.plan === "free" ? " Plus includes 100 a day." : ""}`, { upgrade: v.plan === "free" });
  const history = convo ? (await db.select().from(t.aiMessages).where(eq(t.aiMessages.conversationId, convo)).orderBy(desc(t.aiMessages.createdAt)).limit(12)).reverse().map((m) => ({ role: m.role as "user" | "assistant", text: m.text })) : [];
  if (!convo) [{ id: convo }] = await db.insert(t.aiConversations).values({ userId: v.id, title: p.data.message.slice(0, 80) }).returning({ id: t.aiConversations.id });
  const market = await getMarket();
  track("assistant_message");
  const id = convo!, abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    async start(c) {
      const send = (o: object) => { try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { abort.abort(); } };
      send({ type: "start", conversationId: id, remaining: quota.remaining });
      try {
        for await (const chunk of assistant({ message: p.data.message, history, market, userId: v.id, includeUsed: v.profile.includeUsed, signal: abort.signal })) {
          send(chunk);
          // Saved together and only when complete, so history always alternates cleanly.
          if (chunk.type === "done") await db.transaction(async (tx) => {
            const now = Date.now();
            await tx.insert(t.aiMessages).values([{ conversationId: id, role: "user", text: p.data.message, createdAt: new Date(now) }, { conversationId: id, role: "assistant", text: chunk.text, productIds: chunk.products.map((x) => x.id), createdAt: new Date(now + 1) }]);
            await tx.update(t.aiConversations).set({ updatedAt: new Date() }).where(eq(t.aiConversations.id, id));
          });
        }
      } catch (e) { console.error("[assistant]", e); send({ type: "error", text: "The assistant couldn't finish that. Try again." }); }
      try { c.close(); } catch {}
    },
    cancel() { abort.abort(); },
  }), { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}

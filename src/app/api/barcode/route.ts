import { z } from "zod";
import { normalizeGtin } from "@/lib/catalog/match";
import { search } from "@/lib/catalog/service";
import { env } from "@/lib/env";
import { track } from "@/lib/events";
import { problem } from "@/lib/http";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";
import { SourceError } from "@/lib/sources/types";
import { lookupBarcode } from "@/lib/sources/upcitemdb";

export async function POST(req: Request) {
  const body = z.object({ code: z.string().max(40) }).safeParse(await req.json().catch(() => null));
  const gtin = body.success ? normalizeGtin(body.data.code) : null;
  if (!gtin) return problem(400, "That isn't a valid product barcode. Check the digits.");
  const v = await getViewer();
  if (!(await rateLimit(`barcode:${await callerKey(v?.id)}`, 60, 3600)).ok) return problem(429, "Too many scans at once. Try again in a few minutes.");
  track("scan", { kind: "barcode" });
  const market = await getMarket();
  const r = await search({ q: gtin, market });
  const exact = r.cards.filter((c) => c.price);
  if (exact.length) return Response.json({ gtin, status: "matched", cards: exact.slice(0, 4) });
  // The catalogue doesn't know this number. A barcode registry may know its name, which the shopper then confirms.
  if (env.upcitemdb.enabled) {
    try {
      const name = await lookupBarcode(gtin, env.upcitemdb.key);
      if (name) return Response.json({ gtin, status: "named", name: name.title, query: [name.brand, name.model].filter(Boolean).join(" ") || name.title });
    } catch (e) { if (!(e instanceof SourceError)) throw e; }
  }
  const down = r.asked.find((a) => !a.ok);
  if (down && !r.asked.some((a) => a.ok)) return problem(503, down.message ?? "Our price source isn't responding right now.");
  return Response.json({ gtin, status: "unknown" });
}

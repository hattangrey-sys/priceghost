import { aiConfigured, aiProblem } from "@/lib/ai/client";
import { identifyImage, type Identification } from "@/lib/ai/identify";
import { search } from "@/lib/catalog/service";
import { track } from "@/lib/events";
import { imageType, problem, readBody } from "@/lib/http";
import { PLANS } from "@/lib/plans";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

export const maxDuration = 90;
const MAX = 6 * 1024 * 1024;

/** Photo in, candidates out. The image is held in memory for this request only. */
export async function POST(req: Request) {
  const v = await getViewer();
  const limit = v?.limits.imagePerDay ?? PLANS.free.imagePerDay;
  const bytes = await readBody(req, MAX);
  if (!bytes) return problem(413, "That image is over 6 MB. Try a smaller one.");
  const type = imageType(bytes);
  if (!type) return problem(415, "Use a JPEG, PNG or WebP image.");
  const quota = await rateLimit(`image:${await callerKey(v?.id)}`, limit, 86400);
  if (!quota.ok) return problem(429, `You've used today's ${limit} image searches. Type the product's name instead, or come back tomorrow.`);
  const market = await getMarket();
  const base64 = Buffer.from(bytes).toString("base64");
  let id: Identification | null = null, aiNote: string | null = null;
  if (aiConfigured()) {
    try { id = await identifyImage(base64, type); } catch (e) { aiNote = aiProblem(e); }
  }
  track("scan", { kind: "image", identified: id?.confidence ?? "none" });
  if (id && !id.is_product) return Response.json({ identification: id, cards: [], message: "We don't see a product in that image. Try a closer photo with the label showing." });
  const q = id?.search_queries[0];
  const visual = () => search({ q: "", market, image: { mediaType: type, base64 }, includeUsed: v?.profile.includeUsed });
  let r = q && id!.confidence !== "unsure" ? await search({ q, market, includeUsed: v?.profile.includeUsed }) : await visual();
  if (!r.cards.length && q) r = await visual();
  const down = r.asked.find((a) => !a.ok);
  return Response.json({ identification: id, method: r.mode === "image" ? "looks" : "name", query: q ?? null, cards: r.cards.slice(0, 8), message: r.cards.length ? aiNote : down?.message ?? aiNote ?? "We didn't find a match. Try the product's name.", remaining: quota.remaining }, { headers: { "cache-control": "no-store" } });
}

import { createHash, timingSafeEqual } from "node:crypto";
import { departmentBySlug } from "@/lib/catalog/departments";
import { env } from "@/lib/env";
import { problem } from "@/lib/http";
import { checkDeals, checkWatches, importFeeds, purge } from "@/lib/jobs";

export const maxDuration = 300;
const JOBS: Record<string, (q: URLSearchParams) => Promise<unknown>> = { "check-watches": () => checkWatches(), "import-feeds": () => importFeeds(), "check-deals": (q) => checkDeals({ dept: departmentBySlug(q.get("dept"))?.slug }), purge: () => purge() };
const sha = (s: string) => createHash("sha256").update(s).digest();

export async function GET(req: Request, ctx: RouteContext<"/api/cron/[job]">) {
  if (env.cronSecret.length < 16 || !timingSafeEqual(sha(req.headers.get("authorization") ?? ""), sha(`Bearer ${env.cronSecret}`))) return problem(401, "Not allowed");
  const { job } = await ctx.params;
  const run = Object.hasOwn(JOBS, job) ? JOBS[job] : null;
  if (!run) return problem(404, "No such job");
  try { return Response.json({ job, result: await run(new URL(req.url).searchParams) }); } catch (e) { console.error(`[cron:${job}]`, e); return problem(500, "Job failed. See the logs and job_runs."); }
}
export const POST = GET;

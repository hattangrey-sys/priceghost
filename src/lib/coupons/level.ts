import type { AttemptResult } from "@/db/schema";

/** How far an offer can be trusted, from 1 (the store says so) to 5 (it doesn't work). */
export type Level = 1 | 2 | 3 | 4 | 5;
export const LEVEL_LABEL: Record<Level, string> = { 1: "Officially confirmed", 2: "Checkout verified", 3: "Recently community verified", 4: "Listed but unverified", 5: "Expired or failed" };
export type LevelInput = {
  official: boolean; endsAt: Date | null;
  /** Newest first. */
  attempts: { result: AttemptResult; at: Date; message: string | null }[];
  reports: { worked: boolean; at: Date; reporter: string }[];
  now?: number;
};
export type LevelResult = { level: Level; at: Date | null; note: string };
const HOUR = 3600e3, DAY = 24 * HOUR;
export const TEST_FRESH_HOURS = 48, REPORT_FRESH_DAYS = 14;
/** Refusals that mean the code itself is dead, as opposed to "not for you" or "not with that". */
const DEAD: AttemptResult[] = ["expired", "invalid"];

export function levelOf(i: LevelInput): LevelResult {
  const now = i.now ?? Date.now();
  if (i.endsAt && i.endsAt.getTime() <= now) return { level: 5, at: i.endsAt, note: "Past its end date" };
  const tried = i.attempts.filter((a) => a.result !== "unavailable"), last = tried[0];
  const people = new Map<string, { worked: boolean; at: Date }>();
  for (const r of [...i.reports].sort((a, b) => a.at.getTime() - b.at.getTime())) if (now - r.at.getTime() < REPORT_FRESH_DAYS * DAY) people.set(r.reporter, r);
  const yes = [...people.values()].filter((r) => r.worked), no = [...people.values()].filter((r) => !r.worked);
  if (last && DEAD.includes(last.result)) return { level: 5, at: last.at, note: last.result === "expired" ? "The store's cart says it has expired" : "The store's cart didn't accept it" };
  if (last?.result === "applied" && now - last.at.getTime() < TEST_FRESH_HOURS * HOUR) return { level: 2, at: last.at, note: "We tried it in the store's own cart and the discount came off" };
  // People saying it failed isn't proof, but with nobody saying it works we stop offering it.
  if (no.length >= 3 && !yes.length) return { level: 5, at: no.at(-1)!.at, note: `${no.length} shoppers said it didn't work, and nobody said it did` };
  if (i.official) return { level: 1, at: last?.at ?? null, note: last ? REFUSED[last.result] ?? "The store lists it. Our last test is too old to count" : "The store lists it. We haven't tried it at checkout" };
  if (yes.length >= 2 && yes.length > no.length * 2) return { level: 3, at: yes.at(-1)!.at, note: `${yes.length} shoppers said it worked in the past ${REPORT_FRESH_DAYS} days${no.length ? `, and ${no.length} said it didn't` : ""}` };
  return { level: 4, at: last?.at ?? null, note: last ? REFUSED[last.result] ?? "Nobody has confirmed it lately" : "Shared by a shopper. Nobody has confirmed it" };
}
const REFUSED: Partial<Record<AttemptResult, string>> = {
  ineligible: "The store's cart knows this code, but it's only for certain customers", sign_in: "The store's cart knows this code, but you have to be signed in there",
  no_combine: "The store's cart won't add it to the discount already there", not_applied: "The store's cart took nothing off this product",
};

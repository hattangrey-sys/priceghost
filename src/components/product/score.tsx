import type { DealClass, GhostScore } from "@/lib/intel/score";
import { cn } from "@/lib/cn";
import { GhostMark } from "../ghost/ghost";

export const TONE: Record<DealClass, "good" | "even" | "care"> = { "Exceptional Deal": "good", "Great Deal": "good", "Good Deal": "good", "Fair Price": "even", "Wait for a Better Price": "care", Overpriced: "care" };
const text = { good: "text-accent", even: "text-text", care: "text-warn" };

export function ScoreChip({ score, className }: { score: GhostScore; className?: string }) {
  if (score.status === "insufficient") return <span className={cn("text-sm text-muted", className)}>Not enough to score</span>;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", text[TONE[score.classification]], className)}>
      <span className="tnum grid h-6 min-w-8 place-items-center rounded-md border border-current/35 px-1.5 text-[0.8125rem] leading-none"><span className="sr-only">Ghost Score </span>{score.score}</span>
      {score.classification === "Wait for a Better Price" ? "Consider waiting" : score.classification}
    </span>
  );
}

const ZONES = [{ to: 38, name: "Overpriced" }, { to: 60, name: "Fair" }, { to: 74, name: "Good" }, { to: 88, name: "Great" }, { to: 100, name: "Exceptional" }];
/** A ruler, not a dial: you can see how close the price sits to the next verdict. */
export function ScoreScale({ score }: { score: Extract<GhostScore, { status: "scored" }> }) {
  const tone = TONE[score.classification];
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div><p className="text-sm text-muted">Ghost Score</p><p className={cn("mt-1 font-display text-2xl leading-tight", text[tone])}>{score.classification}</p></div>
        <p className="price text-5xl"><span className="sr-only">Score: </span>{score.score}<span className="ml-1 text-lg text-muted" aria-hidden="true">/100</span><span className="sr-only"> out of 100</span></p>
      </div>
      <div className="relative mt-9" aria-hidden="true">
        <span className={cn("absolute -top-7 -translate-x-1/2", text[tone])} style={{ left: `${Math.min(97, Math.max(3, score.score))}%` }}><GhostMark size={24} /></span>
        <div className="flex gap-0.5">{ZONES.map((z, i) => { const from = i ? ZONES[i - 1].to : 0; const here = score.score >= from && (score.score < z.to || z.to === 100); return <span key={z.name} style={{ width: `${z.to - from}%` }} className={cn("h-1.5 rounded-sm", here ? (tone === "good" ? "bg-accent" : tone === "even" ? "bg-text" : "bg-warn") : "bg-line")} />; })}</div>
        <div className="mt-2 flex gap-0.5 text-xs text-muted">{ZONES.map((z, i) => <span key={z.name} style={{ width: `${z.to - (i ? ZONES[i - 1].to : 0)}%` }} className={cn("whitespace-nowrap", i === 4 && "flex justify-end max-sm:hidden")}>{z.name}</span>)}</div>
      </div>
    </div>
  );
}

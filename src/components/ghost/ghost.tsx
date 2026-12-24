import { cn } from "@/lib/cn";

/** The mark: a calm arch whose hem is a price line stepping down. */
export const GHOST_BODY = "M4.5 21.4V11.2a7.5 7.5 0 0 1 15 0v9.1c0 .9-1 1.4-1.7.8l-1.5-1.3a1.4 1.4 0 0 0-1.9 0l-1.5 1.4a1.4 1.4 0 0 1-1.9 0l-1.5-1.4a1.4 1.4 0 0 0-1.9 0l-1.6 1.9c-.5.6-1.5.3-1.5-.3Z";

export function GhostMark({ size = 24, className, style }: { size?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg style={style} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={cn("shrink-0", className)}>
      <path d={GHOST_BODY} fill="currentColor" />
      <rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" fill="var(--color-ink)" />
      <rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" fill="var(--color-ink)" />
    </svg>
  );
}

/** Moves only while something is really happening. `looking` is used by pending states, never as decoration. */
export function Ghost({ size = 72, state = "idle", className }: { size?: number; state?: "idle" | "looking" | "asleep"; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={cn("shrink-0 overflow-visible", className)}>
      {state === "looking" && [3, 2, 1].map((n) => <path key={n} d={GHOST_BODY} fill="var(--color-accent)" opacity={0.16 / n} transform={`translate(${n * 2.4} 0)`} />)}
      <g className={state === "looking" ? "[transform-box:fill-box] animate-[float_1.8s_ease-in-out_infinite]" : undefined}>
        <path d={GHOST_BODY} fill={state === "looking" ? "var(--color-accent)" : "none"} stroke={state === "looking" ? "none" : "var(--color-edge)"} strokeWidth=".7" />
        <g fill={state === "looking" ? "var(--color-ink)" : "var(--color-soft)"} className={state === "looking" ? "animate-[look_1.8s_ease-in-out_infinite]" : undefined}>
          {state === "asleep"
            ? <><rect x="8.4" y="11.4" width="2.8" height=".8" rx=".4" /><rect x="12.8" y="11.4" width="2.8" height=".8" rx=".4" /></>
            : <><rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" /><rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" /></>}
        </g>
      </g>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display text-[1.1875rem] font-medium tracking-[-0.02em]", className)}>
      <GhostMark size={26} className="text-accent" />PriceGhost
    </span>
  );
}

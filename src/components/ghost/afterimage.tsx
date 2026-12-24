import { cn } from "@/lib/cn";

/**
 * Signature price treatment. The higher price lingers behind the lower one.
 * Echoes are decoration, so the older figure is always written out nearby too.
 */
export function Afterimage({ now, before, className, size }: { now: string; before?: string | null; className?: string; size?: "sm" | "wide" }) {
  return (
    <span className={cn("after price", size === "sm" && "after-sm", size === "wide" && "after-wide", className)}>
      {before && [3, 2, 1].map((n) => <span key={n} aria-hidden="true" className={`echo e${n}`}>{before}</span>)}
      <span>{now}</span>
    </span>
  );
}

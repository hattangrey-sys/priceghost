import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Ghost } from "../ghost/ghost";

export function EmptyState({ title, children, action, tone = "idle", page, className }: { page?: boolean; title: string; children?: ReactNode; action?: ReactNode; tone?: "idle" | "asleep"; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-5 py-10 sm:flex-row sm:items-center sm:gap-8", className)}>
      <Ghost size={88} state={tone} />
      <div className="max-w-md">{page ? <h1 className="text-3xl">{title}</h1> : <h2 className="text-xl">{title}</h2>}{children && <div className="mt-2 text-muted">{children}</div>}{action && <div className="mt-5 flex flex-wrap gap-3">{action}</div>}</div>
    </div>
  );
}
export function Notice({ tone = "info", children, className }: { tone?: "info" | "warn" | "bad"; children: ReactNode; className?: string }) {
  return (
    <div role={tone === "bad" ? "alert" : undefined} className={cn("flex gap-3 rounded-control border px-4 py-3 text-[0.9375rem]", tone === "info" ? "border-line bg-raised text-soft" : tone === "warn" ? "border-warn/35 bg-warn/8 text-text" : "border-bad/40 bg-bad/8 text-text", className)}>
      <span aria-hidden="true" className={cn("mt-[0.5rem] size-2 shrink-0 rounded-full", tone === "info" ? "bg-muted" : tone === "warn" ? "bg-warn" : "bg-bad")} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden="true" className={cn("shimmer rounded-control", className)} />;
export function CardGridSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: n }, (_, i) => <div key={i}><Skeleton className="aspect-square rounded-card" /><Skeleton className="mt-4 h-4 w-4/5" /><Skeleton className="mt-2 h-7 w-24" /></div>)}
    </div>
  );
}
/** Shown by Suspense for exactly as long as the server is asking stores. */
export function Searching({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div role="status">
      <div className="mb-8 flex items-center gap-4"><Ghost size={44} state="looking" /><p className="text-lg text-soft">{label}</p></div>
      {children ?? <CardGridSkeleton />}
    </div>
  );
}

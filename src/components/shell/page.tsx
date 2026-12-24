import { useId, type ReactNode } from "react";
import { cn } from "@/lib/cn";
export function PageHead({ title, children, aside, className }: { title: ReactNode; children?: ReactNode; aside?: ReactNode; className?: string }) {
  return <header className={cn("mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4", className)}><div className="min-w-0"><h1 className="text-[2rem] sm:text-4xl">{title}</h1>{children && <div className="measure mt-3 text-soft">{children}</div>}</div>{aside && <div className="flex flex-wrap gap-3">{aside}</div>}</header>;
}
export function Section({ title, aside, children, className, id }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const h = useId();
  return <section id={id} aria-labelledby={h} className={cn("mt-14 first:mt-0", className)}><div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 id={h} className="text-[1.375rem]">{title}</h2>{aside && <div className="text-sm text-muted">{aside}</div>}</div>{children}</section>;
}

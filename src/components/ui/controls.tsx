"use client";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; className?: string; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-text">{label}</label>
      {children({ id, "aria-describedby": note, "aria-invalid": error ? true : undefined })}
      {error ? <p id={`${id}-e`} role="alert" className="mt-1.5 text-sm text-bad">{error}</p> : hint ? <p id={`${id}-h`} className="mt-1.5 text-sm text-muted">{hint}</p> : null}
    </div>
  );
}
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn("field", className)} {...p} />;
export function MoneyInput({ className, symbol = "$", ...p }: ComponentProps<"input"> & { symbol?: string }) {
  return (
    <span className="relative block">
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3.5 grid place-items-center text-muted">{symbol}</span>
      <input inputMode="decimal" autoComplete="off" className={cn("field tnum pl-8", className)} {...p} />
    </span>
  );
}
export function Select({ className, children, ...p }: ComponentProps<"select">) {
  return (
    <span className="relative block">
      <select className={cn("field appearance-none pr-10", className)} {...p}>{children}</select>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute inset-y-0 right-3.5 my-auto size-4 text-muted" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg>
    </span>
  );
}
export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6 py-4">
      <div className="min-w-0"><p id={id} className="font-medium">{label}</p>{description && <p id={`${id}-d`} className="mt-0.5 text-sm text-muted">{description}</p>}</div>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} aria-describedby={description ? `${id}-d` : undefined} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors duration-200 focus-visible:rounded-full disabled:opacity-45", checked ? "border-accent bg-accent" : "border-edge bg-raised")}>
        <span className={cn("absolute top-1/2 left-0.5 size-5 -translate-y-1/2 rounded-full transition-transform duration-200 ease-out-soft", checked ? "translate-x-[1.3rem] bg-on-accent" : "translate-x-0 bg-soft")} />
      </button>
    </div>
  );
}

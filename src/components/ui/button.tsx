import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

const base = "inline-flex items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap select-none transition-[background-color,border-color,color,transform,opacity] duration-150 active:scale-[0.985] disabled:opacity-45 disabled:pointer-events-none aria-disabled:opacity-45 focus-visible:rounded-control";
const variants = {
  primary: "bg-accent text-on-accent hover:bg-accent-press",
  secondary: "border border-edge bg-transparent text-text hover:bg-hover hover:border-[#7a877c]",
  quiet: "text-soft hover:text-text hover:bg-hover",
  danger: "border border-bad/60 text-bad hover:bg-bad/10",
};
const sizes = { sm: "min-h-9 px-3 text-sm", md: "min-h-11 px-4 text-[0.9375rem]", lg: "min-h-13 px-6 text-base", icon: "size-11" };
type Look = { variant?: keyof typeof variants; size?: keyof typeof sizes; busy?: boolean };
export const buttonClass = ({ variant = "secondary", size = "md" }: Look = {}, className?: string) => cn(base, variants[variant], sizes[size], className);

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("size-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}
export function Button({ variant, size, busy, className, children, disabled, type = "button", ...p }: ComponentProps<"button"> & Look) {
  return <button type={type} className={buttonClass({ variant, size }, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>{busy && <Spinner />}{children}</button>;
}
export function ButtonLink({ variant, size, className, ...p }: ComponentProps<typeof Link> & Look) {
  return <Link className={buttonClass({ variant, size }, className)} {...p} />;
}

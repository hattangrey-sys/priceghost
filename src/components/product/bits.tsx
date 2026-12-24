"use client";
import { useEffect, useRef, useState } from "react";
import { animate } from "motion/react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { GhostMark } from "../ghost/ghost";

/** Photos come from each store's own server and are never copied to ours. */
export function ProductImage({ src, alt, className, eager }: { src: string | null; alt: string; className?: string; eager?: boolean }) {
  const [bad, setBad] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // The error can fire before hydration, so check once on mount too.
  useEffect(() => { const i = ref.current; if (i?.complete && i.naturalWidth === 0) setBad(true); }, []);
  return (
    <div className={cn("relative grid place-items-center overflow-hidden rounded-card bg-[#eef0ec]", className)}>
      {src && !bad
        // eslint-disable-next-line @next/next/no-img-element
        ? <img ref={ref} src={src} alt={alt} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} className="absolute inset-0 size-full object-contain p-[7%] mix-blend-multiply" />
        : <GhostMark size={40} className="text-[#b9c0b7]" />}
      {(!src || bad) && <span className="sr-only">{alt}, no photo available</span>}
    </div>
  );
}

/** Counts from the reference price to the real one, once. The final figure is in the HTML from the start. */
export function CountPrice({ value, from, currency, className }: { value: number; from?: number | null; currency: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !from || from === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = animate(from, value, { duration: 0.7, ease: [0.2, 0.8, 0.2, 1], onUpdate: (n) => { el.textContent = formatMoney(Math.round(n), currency); } });
    return () => { c.stop(); el.textContent = formatMoney(value, currency); };
  }, [value, from, currency]);
  return <><span ref={ref} aria-hidden="true" className={cn("tnum", className)}>{formatMoney(value, currency)}</span><span className="sr-only">{formatMoney(value, currency)}</span></>;
}

export function Ago({ iso, prefix = "" }: { iso: string; prefix?: string }) {
  const say = () => {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} ${Math.round(m / 1440) === 1 ? "day" : "days"} ago`;
  };
  const [text, set] = useState(say);
  useEffect(() => { const i = setInterval(() => set(say()), 30000); return () => clearInterval(i); });
  return <time dateTime={iso} suppressHydrationWarning>{prefix}{text}</time>;
}

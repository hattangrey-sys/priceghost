"use client";
import { ArrowRight, ScanLine, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import { GHOST_BODY } from "../ghost/ghost";
import { Spinner } from "../ui/button";

/** The ghost sits in the field and reads along: its eyes turn to the text on focus and it glows only while a search is running. */
export function SearchBar({ big, initial, autoFocus, paying: withPaying, id = "q" }: { big?: boolean; initial?: string; autoFocus?: boolean; paying?: boolean; id?: string }) {
  const params = useSearchParams(), router = useRouter(), ref = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(initial ?? params.get("q") ?? ""), [pay, setPay] = useState(params.get("paying") ?? ""), [busy, go] = useTransition(), [focus, setFocus] = useState(false);
  const urlQ = params.get("q");
  const [seen, setSeen] = useState(urlQ);
  if (urlQ !== seen) { setSeen(urlQ); if (urlQ != null) setQ(urlQ); }
  useEffect(() => {
    if (big) return;
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); ref.current?.focus(); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [big]);
  return (
    <form role="search" action="/search" onSubmit={(e) => { e.preventDefault(); const s = q.trim(); if (!s) return ref.current?.focus(); const price = withPaying || s === params.get("q") ? pay.trim() : ""; // a price belongs to the search it was typed with
      go(() => router.push(`/search?${new URLSearchParams({ q: s, ...(price ? { paying: price.trim().replace(/[^\d.]/g, "") } : {}) })}`)); ref.current?.blur(); }}>
      <div className={cn("relative flex items-center rounded-card border bg-raised transition-[border-color,box-shadow] duration-200", focus ? "border-accent shadow-[0_0_0_3px_rgb(183_255_74/0.14)]" : "border-edge hover:border-[#7a877c]", big ? "min-h-16" : "min-h-12")}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("ml-3.5 shrink-0 transition-colors duration-200", big ? "size-8" : "size-6", focus || busy ? "text-accent" : "text-edge")}><path d={GHOST_BODY} fill="currentColor" /><g className="transition-transform duration-300 ease-out-soft" style={{ transform: focus ? "translate(1.8px, 0.6px)" : "none" }} fill="var(--color-ink)"><rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" /><rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" /></g></svg>
        <label htmlFor={id} className="sr-only">Search for a product, or paste a link or barcode</label>
        <input ref={ref} id={id} name="q" type="search" value={q} maxLength={2000} autoFocus={autoFocus} autoComplete="off" enterKeyHint="search" onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} placeholder={big ? "Product or link" : "Search or paste a link"} className={cn("min-w-0 flex-1 self-stretch bg-transparent px-3 text-text placeholder:text-muted focus-visible:outline-none", big && "text-lg sm:px-4 sm:text-xl")} />
        {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(""); ref.current?.focus(); }} className="grid size-10 shrink-0 place-items-center text-muted hover:text-text"><X size={17} /></button>}
        {!q && <Link href="/scan" aria-label="Scan a barcode or photo" className="grid size-11 shrink-0 place-items-center text-muted hover:text-text"><ScanLine size={20} /></Link>}
        <button type="submit" aria-label="Search" className={cn("m-1.5 grid shrink-0 place-items-center rounded-control bg-accent text-on-accent transition-[background-color,transform] hover:bg-accent-press active:scale-95", big ? "size-12" : "size-9")}>{busy ? <Spinner /> : <ArrowRight size={big ? 22 : 18} />}</button>
      </div>
      {withPaying && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-soft">
          <label htmlFor={`${id}-pay`}>Already looking at one? The price is</label>
          <span className="relative"><span aria-hidden="true" className="absolute inset-y-0 left-3 grid place-items-center text-muted">$</span><input id={`${id}-pay`} name="paying" inputMode="decimal" autoComplete="off" value={pay} onChange={(e) => setPay(e.target.value)} placeholder="Optional" className="field tnum w-32 pl-7" /></span>
        </div>
      )}
    </form>
  );
}

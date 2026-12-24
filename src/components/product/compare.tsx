"use client";
import { Check, Plus, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "../ui/button";
import { useToast } from "../ui/toast";
import { ProductImage } from "./bits";

type Item = { id: string; title: string; imageUrl: string | null };
const Ctx = createContext<{ items: Item[]; toggle: (i: Item) => void; clear: () => void }>({ items: [], toggle: () => {}, clear: () => {} });
const MAX = 4, KEY = "pg_compare", NONE: Item[] = [];
let store: Item[] | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const read = () => {
  if (!store) { try { const s = JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); store = Array.isArray(s) ? s.slice(0, MAX) : NONE; } catch { store = NONE; } }
  return store;
};
const save = (l: Item[]) => { store = l; try { sessionStorage.setItem(KEY, JSON.stringify(l)); } catch {} listeners.forEach((f) => f()); };

export function CompareProvider({ children }: { children: ReactNode }) {
  const items = useSyncExternalStore(subscribe, read, () => NONE);
  const toast = useToast();
  const toggle = (i: Item) => {
    if (items.some((x) => x.id === i.id)) save(items.filter((x) => x.id !== i.id));
    else if (items.length >= MAX) toast(`Compare up to ${MAX} products at a time`, { tone: "bad" });
    else save([...items, { id: i.id, title: i.title, imageUrl: i.imageUrl }]);
  };
  return <Ctx.Provider value={{ items, toggle, clear: () => save([]) }}>{children}</Ctx.Provider>;
}
export function CompareToggle({ item, className, label }: { item: Item; className?: string; label?: boolean }) {
  const { items, toggle } = useContext(Ctx);
  const on = items.some((x) => x.id === item.id);
  if (label) return <Button variant="secondary" aria-pressed={on} onClick={() => toggle(item)}>{on ? <Check size={17} /> : <Plus size={17} />}{on ? "In comparison" : "Compare"}</Button>;
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? "Remove from" : "Add to"} comparison: ${item.title}`} onClick={() => toggle(item)}
      className={cn("grid size-10 place-items-center rounded-control transition-[background-color,opacity,transform] duration-150 active:scale-95", on ? "bg-ink text-accent" : "bg-ink/85 text-text md:pointer-fine:opacity-0 md:pointer-fine:group-hover:opacity-100 md:pointer-fine:focus-visible:opacity-100", className)}>{on ? <Check size={18} /> : <Plus size={18} />}</button>
  );
}
/** Someone who opens Compare from a menu has already picked their products, so show those. */
export function CompareSaved({ children }: { children: ReactNode }) {
  const { items } = useContext(Ctx), router = useRouter(), ids = items.length > 1 ? items.map((i) => i.id).join(",") : null;
  useEffect(() => { if (ids) router.replace(`/compare?ids=${ids}`); }, [ids, router]);
  return ids ? <p role="status" className="text-soft">Opening your comparison</p> : children;
}
export function CompareTray() {
  const { items, toggle, clear } = useContext(Ctx);
  const router = useRouter(), path = usePathname();
  // It would cover the comparison itself, and the assistant's message box.
  if (!items.length || path === "/compare" || path.startsWith("/assistant")) return null;
  return (
    <div role="region" aria-label="Comparison" className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl animate-rise items-center gap-3 rounded-card border border-line bg-hover p-2.5 shadow-[0_16px_40px_rgb(0_0_0/0.55)] md:bottom-5">
      <ul className="flex min-w-0 flex-1 gap-2">{items.map((i) => (
        <li key={i.id} className="relative"><ProductImage src={i.imageUrl} alt={i.title} className="size-12 rounded-lg" />
          <button type="button" onClick={() => toggle(i)} aria-label={`Remove ${i.title}`} className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-line bg-ink text-soft hover:text-text"><X size={12} /></button></li>
      ))}</ul>
      <Button variant="quiet" size="sm" onClick={clear}>Clear</Button>
      <Button variant="primary" size="sm" disabled={items.length < 2} onClick={() => { router.push(`/compare?ids=${items.map((i) => i.id).join(",")}`); }}>{items.length < 2 ? "Add one more" : `Compare ${items.length}`}</Button>
    </div>
  );
}

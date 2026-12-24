"use client";
import { SlidersHorizontal } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Spinner } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, MoneyInput, Select } from "@/components/ui/controls";

const SORT = { relevant: "Most relevant", total: "Lowest total cost", rated: "Highest rated", value: "Best value", discount: "Biggest verified saving", stores: "Sold by most stores" };
type Props = { brands: [string, number][]; stores: [string, number][]; sort: string; active: number; count: number; specs?: { name: string; values: [string, number][] }[]; wear?: boolean; colours?: string[] };

export function Filters({ brands, stores, sort, active, count, specs = [], wear, colours }: Props) {
  const p = useSearchParams(), path = usePathname(), router = useRouter(), [busy, go] = useTransition(), [open, setOpen] = useState(false);
  const push = (n: URLSearchParams) => go(() => router.push(`${path}?${n}`, { scroll: false }));
  const has = (k: string, v: string) => (p.get(k) ?? "").split("|").includes(v);
  const apply = (f: FormData) => {
    const n = new URLSearchParams();
    for (const k of ["q", "paying", "sort"]) if (p.get(k)) n.set(k, p.get(k)!);
    for (const k of ["min", "max", "cond", "rating", "stock", "size", "color", "for"]) { const v = String(f.get(k) ?? "").trim(); if (v) n.set(k, v); }
    for (const k of ["brand", "store", "spec"]) { const v = f.getAll(k).map(String); if (v.length) n.set(k, v.join("|")); }
    setOpen(false); push(n);
  };
  return (
    <div className="mb-8 flex flex-wrap items-center gap-3">
      <p className="mr-auto flex items-center gap-2 text-muted" aria-live="polite">{busy && <Spinner />}{count} {count === 1 ? "product" : "products"}</p>
      <Button size="sm" onClick={() => setOpen(true)}><SlidersHorizontal size={16} />Filters{active > 0 && ` (${active})`}</Button>
      <label className="w-56"><span className="sr-only">Sort by</span><Select value={sort} className="min-h-9 py-1.5 text-sm" onChange={(e) => { const n = new URLSearchParams(p); n.set("sort", e.target.value); push(n); }}>{Object.entries(SORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
      <Dialog open={open} onClose={() => setOpen(false)} title="Filters">
        <form action={apply} className="space-y-6">
          <div className="grid grid-cols-2 gap-3"><Field label="From">{(f) => <MoneyInput {...f} name="min" defaultValue={p.get("min") ?? ""} />}</Field><Field label="To">{(f) => <MoneyInput {...f} name="max" defaultValue={p.get("max") ?? ""} />}</Field></div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Condition">{(f) => <Select {...f} name="cond" defaultValue={p.get("cond") ?? ""}><option value="">Any</option><option value="new">New</option><option value="refurbished">Refurbished</option><option value="used">Used</option></Select>}</Field>
            <Field label="Rating">{(f) => <Select {...f} name="rating" defaultValue={p.get("rating") ?? ""}><option value="">Any</option><option value="4">4.0 and up</option><option value="4.5">4.5 and up</option></Select>}</Field>
          </div>
          {(wear || colours) && <div className="grid grid-cols-2 gap-3">
            {wear && <Field label="Size" hint="As stores write it, like 12 or M">{(f) => <input {...f} name="size" maxLength={12} autoComplete="off" defaultValue={p.get("size") ?? ""} className="field" />}</Field>}
            {wear && <Field label="For">{(f) => <Select {...f} name="for" defaultValue={p.get("for") ?? ""}><option value="">Anyone</option><option value="women">Women</option><option value="men">Men</option><option value="unisex">Unisex</option></Select>}</Field>}
            {colours && <Field label="Colour">{(f) => <Select {...f} name="color" defaultValue={p.get("color") ?? ""}><option value="">Any</option>{colours.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>}
          </div>}
          {specs.map((s) => <Group key={s.name} has={has} k="spec" items={s.values} label={s.name} prefix={`${s.name}:`} />)}
          {specs.length > 0 && <p className="-mt-3 text-sm text-muted">Read from what stores write. Products that don&apos;t say are left out when you choose one.</p>}
          <Group has={has} k="brand" items={brands} label="Brand" /><Group has={has} k="store" items={stores} label="Store" />
          <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" name="stock" value="1" defaultChecked={p.get("stock") === "1"} className="size-4 accent-accent" />Only show products I can buy now</label>
          <div className="flex gap-3"><Button type="submit" variant="primary">Show results</Button>{active > 0 && <Button variant="quiet" onClick={() => { const n = new URLSearchParams(); for (const k of ["q", "paying", "sort"]) if (p.get(k)) n.set(k, p.get(k)!); setOpen(false); push(n); }}>Clear filters</Button>}</div>
        </form>
      </Dialog>
    </div>
  );
}
function Group({ k, items, label, has, prefix = "" }: { prefix?: string; k: string; items: [string, number][]; label: string; has: (k: string, v: string) => boolean }) {
  if (items.length < 2) return null;
  return <fieldset><legend className="mb-1.5 text-sm font-medium">{label}</legend><div className="grid max-h-44 grid-cols-2 gap-x-4 overflow-y-auto">{items.map(([v, c]) => <label key={v} className="flex min-h-10 items-center gap-2.5 text-[0.9375rem] text-soft"><input type="checkbox" name={k} value={`${prefix}${v}`} defaultChecked={has(k, `${prefix}${v}`)} className="size-4 shrink-0 accent-accent" /><span className="truncate">{v}</span><span className="tnum text-sm text-muted">{c}</span></label>)}</div></fieldset>;
}

"use client";
import { Bell, BellRing, ListPlus, Share2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { addToList, createList } from "@/app/actions/lists";
import { addWatch, removeWatch } from "@/app/actions/watch";
import { formatMoney } from "@/lib/money";
import { Button } from "../ui/button";
import { Field, Input, MoneyInput, Select } from "../ui/controls";
import { Dialog } from "../ui/dialog";
import { useToast } from "../ui/toast";

function useLoginJump() {
  const path = usePathname(), q = useSearchParams(), router = useRouter();
  return () => router.push(`/login?next=${encodeURIComponent(path + (q.size ? `?${q}` : ""))}`);
}
export type WatchInfo = { targetPrice: number | null; anyDropPercent: number | null; watchlistId: string } | null;

export function WatchButton({ variantId, title, price, currency, watch, signedIn, lists, suggest, size = "md", variant = "secondary" }: { variantId: string; title: string; price: number | null; currency: string; watch: WatchInfo; signedIn: boolean; lists: { id: string; name: string }[]; suggest?: number | null; size?: "sm" | "md" | "lg"; variant?: "primary" | "secondary" }) {
  const [open, setOpen] = useState(false), [busy, go] = useTransition();
  const [mode, setMode] = useState<"target" | "drop">(watch?.targetPrice || !watch ? "target" : "drop");
  const [err, setErr] = useState<{ text: string; upgrade?: true } | null>(null);
  const login = useLoginJump(), toast = useToast(), router = useRouter();
  const start = watch?.targetPrice ?? suggest ?? (price ? Math.floor((price * 0.9) / 100) * 100 : null);
  const save = (f: FormData) => go(async () => {
    setErr(null);
    const r = await addWatch({ variantId, watchlistId: f.get("list") || undefined, ...(mode === "target" ? { target: String(f.get("target") ?? "") } : { drop: Number(f.get("drop")) }) });
    if (!r.ok) return setErr({ text: r.error, upgrade: r.upgrade });
    setOpen(false); router.refresh();
    toast(watch ? "Alert updated" : "Now watching this price");
  });
  return (
    <>
      <Button size={size} variant={variant} aria-pressed={!!watch} onClick={() => (signedIn ? setOpen(true) : login())}>{watch ? <BellRing size={17} className="text-accent" /> : <Bell size={17} />}{watch ? "Watching" : "Watch price"}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={watch ? "Change this alert" : "Watch this price"}>
        <p className="-mt-2 mb-5 line-clamp-2 text-muted">{title}{price ? `, now ${formatMoney(price, currency)}` : ""}</p>
        <form action={save} className="space-y-5">
          <fieldset><legend className="mb-2 text-sm font-medium">Tell me when</legend>
            <div className="grid grid-cols-2 gap-2">{([["target", "It hits my price"], ["drop", "It drops by"]] as const).map(([k, l]) => <label key={k} className="flex min-h-12 items-center gap-2.5 rounded-control border border-edge px-3.5 has-checked:border-accent has-checked:bg-accent/8"><input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} className="accent-accent" />{l}</label>)}</div>
          </fieldset>
          {mode === "target" ? <Field label="My price" hint={suggest ? "Suggested from the lowest price we've seen" : undefined}>{(p) => <MoneyInput {...p} name="target" required defaultValue={start ? (start / 100).toFixed(2) : ""} />}</Field>
            : <Field label="Drop size">{(p) => <Select {...p} name="drop" defaultValue={String(watch?.anyDropPercent ?? 10)}>{[5, 10, 15, 20, 30, 40].map((n) => <option key={n} value={n}>{n}% below today&apos;s price</option>)}</Select>}</Field>}
          {lists.length > 1 && <Field label="Watchlist">{(p) => <Select {...p} name="list" defaultValue={watch?.watchlistId ?? lists[0].id}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}
          {err && <p role="alert" className="text-sm text-bad">{err.text} {err.upgrade && <Link href="/plus" className="link">See Plus</Link>}</p>}
          <div className="flex flex-wrap gap-3"><Button type="submit" variant="primary" busy={busy}>{watch ? "Save alert" : "Start watching"}</Button>
            {watch && <Button variant="quiet" disabled={busy} onClick={() => go(async () => { const r = await removeWatch({ variantId }); if (!r.ok) return setErr({ text: r.error }); setOpen(false); router.refresh(); toast("Stopped watching"); })}>Stop watching</Button>}</div>
        </form>
      </Dialog>
    </>
  );
}

export function ListButton({ variantId, lists, signedIn }: { variantId: string; lists: { id: string; name: string }[]; signedIn: boolean }) {
  const [open, setOpen] = useState(false), [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null);
  const login = useLoginJump(), toast = useToast(), router = useRouter();
  const done = (id: string, name: string) => { setOpen(false); router.refresh(); toast(`Added to ${name}`, { action: { label: "Open list", run: () => router.push(`/lists/${id}`) } }); };
  return (
    <>
      <Button onClick={() => (signedIn ? (setErr(null), setOpen(true)) : login())}><ListPlus size={18} />Add to list</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add to a Ghost List">
        <p className="-mt-2 mb-5 text-muted">Put everything you need on one list and we&apos;ll find the cheapest way to buy it all.</p>
        {lists.length > 0 && <ul className="mb-5 divide-y divide-line rounded-control border border-line">{lists.map((l) => <li key={l.id}><button type="button" disabled={busy} className="flex min-h-12 w-full items-center px-4 text-left hover:bg-hover" onClick={() => go(async () => { const r = await addToList({ listId: l.id, variantId }); if (r.ok) done(l.id, l.name); else setErr(r.error); })}>{l.name}</button></li>)}</ul>}
        <form action={(f) => go(async () => { const name = String(f.get("name")); const r = await createList({ name, variantId }); if (r.ok) done(r.id, name); else setErr(r.error); })} className="flex items-end gap-2">
          <Field label="New list" className="flex-1">{(p) => <Input {...p} name="name" required maxLength={60} placeholder="PC build" />}</Field><Button type="submit" busy={busy}>Create</Button>
        </form>
        {err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
      </Dialog>
    </>
  );
}
export function ShareButton({ title, path, code }: { title: string; path: string; code?: string }) {
  const toast = useToast();
  const share = async () => {
    const url = `${location.origin}${path}${code ? `${path.includes("?") ? "&" : "?"}ref=${code}` : ""}`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, url }); } catch {} return; }
    try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(`Copy this link: ${url}`, { tone: "bad" }); }
  };
  return <Button onClick={share}><Share2 size={17} />Share</Button>;
}

"use client";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createList, deleteList, renameList, setQuantity } from "@/app/actions/lists";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

export function NewList() {
  const [open, setOpen] = useState(false), [err, setErr] = useState<string | null>(null), [busy, go] = useTransition(), router = useRouter();
  return <><Button variant="primary" onClick={() => { setErr(null); setOpen(true); }}><Plus size={17} />New list</Button><Dialog open={open} onClose={() => setOpen(false)} title="New Ghost List"><form action={(f) => go(async () => { const r = await createList({ name: f.get("name") }); if (r.ok) { setOpen(false); router.push(`/lists/${r.id}`); } else setErr(r.error); })} className="space-y-5"><Field label="Name" error={err}>{(p) => <Input {...p} name="name" required maxLength={60} placeholder="PC build" />}</Field><Button type="submit" variant="primary" busy={busy}>Create list</Button></form></Dialog></>;
}
export function EditList({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false), [err, setErr] = useState<string | null>(null), [sure, setSure] = useState(false), [busy, go] = useTransition(), router = useRouter(), toast = useToast();
  return <><Button size="sm" onClick={() => { setErr(null); setSure(false); setOpen(true); }}>Edit list</Button><Dialog open={open} onClose={() => setOpen(false)} title="Edit list"><form action={(f) => go(async () => { const r = await renameList({ id, name: f.get("name") }); if (r.ok) { setOpen(false); router.refresh(); } else setErr(r.error); })} className="space-y-5"><Field label="Name" error={err}>{(p) => <Input {...p} name="name" required maxLength={60} defaultValue={name} />}</Field><div className="flex flex-wrap gap-3"><Button type="submit" variant="primary" busy={busy}>Save name</Button><Button variant="danger" disabled={busy} onClick={() => { if (!sure) return setSure(true); go(async () => { const r = await deleteList({ id }); if (r.ok) { router.push("/lists"); toast("List deleted"); } else setErr(r.error); }); }}>{sure ? "Yes, delete it" : "Delete list"}</Button></div></form></Dialog></>;
}
export function Quantity({ listId, itemId, value, title }: { listId: string; itemId: string; value: number; title: string }) {
  const [busy, go] = useTransition(), toast = useToast();
  const set = (n: number) => go(async () => { const r = await setQuantity({ listId, itemId, quantity: n }); if (!r.ok) toast(r.error, { tone: "bad" }); });
  const b = "grid size-10 place-items-center text-muted hover:text-text disabled:opacity-40";
  return <div role="group" aria-label={`Quantity of ${title}`} className="inline-flex items-center rounded-control border border-edge"><button type="button" className={b} disabled={busy} aria-label={value === 1 ? "Remove from list" : "One fewer"} onClick={() => set(value - 1)}>{value === 1 ? <Trash2 size={16} /> : <Minus size={16} />}</button><span className="tnum min-w-6 text-center" aria-live="polite">{value}</span><button type="button" className={b} disabled={busy || value >= 99} aria-label="One more" onClick={() => set(value + 1)}><Plus size={16} /></button></div>;
}

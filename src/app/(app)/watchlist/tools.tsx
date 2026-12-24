"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteWatchlist, moveWatch, saveWatchlist } from "@/app/actions/watch";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

export function ListTools({ current, canDelete }: { current: { id: string; name: string }; canDelete: boolean }) {
  const [open, setOpen] = useState<"new" | "edit" | null>(null), [err, setErr] = useState<string | null>(null), [busy, go] = useTransition(), [sure, setSure] = useState(false), router = useRouter(), toast = useToast();
  const show = (k: "new" | "edit") => { setErr(null); setSure(false); setOpen(k); };
  return (
    <><Button size="sm" onClick={() => show("edit")}>Edit list</Button><Button size="sm" onClick={() => show("new")}>New list</Button>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open === "new" ? "New watchlist" : "Edit watchlist"}>
        <form action={(f) => go(async () => { const r = await saveWatchlist({ id: open === "edit" ? current.id : undefined, name: f.get("name") }); if (!r.ok) return setErr(r.error); setOpen(null); toast(open === "edit" ? "List renamed" : "List created"); if (open === "new") router.push(`/watchlist?l=${r.id}`); else router.refresh(); })} className="space-y-5">
          <Field label="Name" error={err}>{(p) => <Input {...p} name="name" required maxLength={40} defaultValue={open === "edit" ? current.name : ""} placeholder="Holiday gifts" />}</Field>
          <div className="flex flex-wrap gap-3"><Button type="submit" variant="primary" busy={busy}>{open === "new" ? "Create list" : "Save name"}</Button>
            {open === "edit" && canDelete && <Button variant="danger" disabled={busy} onClick={() => { if (!sure) return setSure(true); go(async () => { const r = await deleteWatchlist({ id: current.id }); if (!r.ok) return setErr(r.error); setOpen(null); router.push("/watchlist"); toast("List deleted"); }); }}>{sure ? "Delete it and its alerts" : "Delete list"}</Button>}</div>
        </form>
      </Dialog></>
  );
}
export function MoveTo({ itemId, lists }: { itemId: string; lists: { id: string; name: string }[] }) {
  const [busy, go] = useTransition(), toast = useToast(), router = useRouter();
  return <select aria-label="Move to another watchlist" disabled={busy} value="" onChange={(e) => { const l = lists.find((x) => x.id === e.target.value)!; go(async () => { const r = await moveWatch({ itemId, watchlistId: l.id }); if (r.ok) { toast(`Moved to ${l.name}`); router.refresh(); } else toast(r.error, { tone: "bad" }); }); }} className="min-h-9 rounded-control bg-transparent px-2 text-sm text-muted hover:text-text"><option value="" disabled>Move to</option>{lists.map((l) => <option key={l.id} value={l.id} className="bg-card">{l.name}</option>)}</select>;
}

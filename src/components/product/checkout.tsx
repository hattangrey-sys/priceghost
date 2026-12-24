"use client";
import { Check, Copy, Flag, ThumbsDown, ThumbsUp } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { reportProblem, setRegion, shareCoupon, voteCoupon } from "@/app/actions/deals";
import type { ReportKind } from "@/db/schema";
import { cn } from "@/lib/cn";
import { Button } from "../ui/button";
import { Field, Input, Select } from "../ui/controls";
import { Dialog } from "../ui/dialog";
import { useToast } from "../ui/toast";

const refreshed = new Map<string, number>();
/** The stores' answers can change the figures above, so draw the page once more. The timer rules out a loop. */
export function RefreshOnce({ on }: { on: string }) {
  const router = useRouter();
  useEffect(() => {
    if (Date.now() - (refreshed.get(on) ?? 0) < 120_000) return;
    refreshed.set(on, Date.now()); router.refresh();
  }, [on, router]);
  return null;
}

export function RegionPicker({ value, regions }: { value: string; regions: { code: string; name: string }[] }) {
  const [busy, go] = useTransition(), toast = useToast();
  return (
    <label className="inline-flex items-center gap-2 text-sm text-muted">Delivered to
      <select value={value} disabled={busy} onChange={(e) => go(async () => { const r = await setRegion(e.target.value); if (!r.ok) toast(r.error, { tone: "bad" }); })} className="min-h-10 rounded-control border border-edge bg-raised px-2 text-sm text-text disabled:opacity-50">{regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select>
    </label>
  );
}

export function CopyCode({ code, dead }: { code: string; dead?: boolean }) {
  const [done, set] = useState(false), toast = useToast();
  return (
    <button type="button" aria-label={`Copy code ${code}`} onClick={async () => { try { await navigator.clipboard.writeText(code); set(true); setTimeout(() => set(false), 2000); } catch { toast(`Copy this code: ${code}`, { tone: "bad" }); } }}
      className={cn("tnum inline-flex min-h-11 items-center gap-2.5 rounded-control border border-dashed px-3.5 font-medium tracking-wide transition-colors hover:bg-hover", dead ? "border-edge text-muted line-through" : "border-accent/70 text-text")}>
      {code}{done ? <Check size={16} className="text-accent" aria-hidden="true" /> : <Copy size={16} className="text-muted" aria-hidden="true" />}<span className="sr-only" aria-live="polite">{done && "Copied"}</span>
    </button>
  );
}

export function CouponVote({ couponId, variantId, listingId, code }: { couponId: string; variantId: string; listingId: string; code: string }) {
  const [said, set] = useState<null | "yes" | "no" | "expired">(null), [busy, go] = useTransition(), toast = useToast();
  const vote = (worked: boolean) => go(async () => { const r = await voteCoupon({ couponId, variantId, listingId, worked }); if (r.ok) set(worked ? "yes" : "no"); else toast(r.error, { tone: "bad" }); });
  const expired = () => go(async () => { const r = await reportProblem({ kind: "coupon_expired", couponId, variantId, listingId }); if (r.ok) set("expired"); else toast(r.error, { tone: "bad" }); });
  if (said) return <p role="status" className="text-sm text-soft">{said === "yes" ? "Thanks. That helps the next person." : "Thanks. We'll try it again ourselves."}</p>;
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Did ${code} work?`}>
      <span className="mr-1 text-sm text-muted">Did it work?</span>
      <Button size="sm" variant="quiet" disabled={busy} onClick={() => vote(true)}><ThumbsUp size={15} aria-hidden="true" />Yes</Button>
      <Button size="sm" variant="quiet" disabled={busy} onClick={() => vote(false)}><ThumbsDown size={15} aria-hidden="true" />No</Button>
      <Button size="sm" variant="quiet" disabled={busy} onClick={expired}>It&apos;s expired</Button>
    </div>
  );
}

export function ShareCode({ stores, signedIn }: { stores: { listingId: string; name: string }[]; signedIn: boolean }) {
  const [open, setOpen] = useState(false), [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null);
  const router = useRouter(), path = usePathname(), q = useSearchParams(), toast = useToast();
  if (!stores.length) return null;
  return (
    <>
      <Button size="sm" onClick={() => (signedIn ? (setErr(null), setOpen(true)) : router.push(`/login?next=${encodeURIComponent(path + (q.size ? `?${q}` : ""))}`))}>Share a code</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Share a code">
        <p className="-mt-2 mb-5 text-muted">Only codes meant for everyone, please. We&apos;ll try it in the store&apos;s cart if the store allows that, and list it as unverified until something confirms it.</p>
        <form className="space-y-4" action={(f) => go(async () => { setErr(null); const r = await shareCoupon({ listingId: f.get("store"), code: f.get("code"), about: f.get("about"), ends: f.get("ends") }); if (!r.ok) return setErr(r.error); setOpen(false); toast(r.note); router.refresh(); })}>
          <Field label="Store">{(p) => <Select {...p} name="store">{stores.map((s) => <option key={s.listingId} value={s.listingId}>{s.name}</option>)}</Select>}</Field>
          <Field label="Code">{(p) => <Input {...p} name="code" required minLength={3} maxLength={24} autoCapitalize="characters" autoComplete="off" spellCheck={false} className="uppercase" />}</Field>
          <Field label="What it does" hint="Include any limits, like a minimum order or new customers only.">{(p) => <Input {...p} name="about" required minLength={5} maxLength={300} placeholder="10% off orders over $50" />}</Field>
          <Field label="Ends on (optional)">{(p) => <Input {...p} name="ends" type="date" />}</Field>
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
          <Button type="submit" variant="primary" busy={busy}>Share it</Button>
        </form>
      </Dialog>
    </>
  );
}

const PROBLEMS: [ReportKind, string][] = [["wrong_price", "The price is wrong"], ["unavailable", "It's not in stock"], ["wrong_shipping", "The delivery cost is wrong"], ["wrong_version", "It's a different version"], ["misleading_discount", "The discount is misleading"], ["suspicious_seller", "The seller seems suspicious"]];
export function ReportButton({ variantId, stores }: { variantId: string; stores: { listingId: string; name: string }[] }) {
  const [open, setOpen] = useState(false), [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null), toast = useToast();
  if (!stores.length) return null;
  return (
    <>
      <Button variant="quiet" onClick={() => { setErr(null); setOpen(true); }}><Flag size={16} aria-hidden="true" />Report a problem</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="What's wrong?">
        <p className="-mt-2 mb-5 text-muted">A report makes us check the store again right away. It doesn&apos;t change anything by itself.</p>
        <form className="space-y-4" action={(f) => go(async () => { setErr(null); const r = await reportProblem({ kind: f.get("kind"), listingId: f.get("store"), variantId, note: f.get("note") || undefined }); if (!r.ok) return setErr(r.error); setOpen(false); toast("Thanks. We're checking it now"); })}>
          <Field label="Problem">{(p) => <Select {...p} name="kind">{PROBLEMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
          <Field label="Store">{(p) => <Select {...p} name="store">{stores.map((s) => <option key={s.listingId} value={s.listingId}>{s.name}</option>)}</Select>}</Field>
          <Field label="Anything else? (optional)">{(p) => <Input {...p} name="note" maxLength={400} />}</Field>
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}
          <Button type="submit" variant="primary" busy={busy}>Send</Button>
        </form>
      </Dialog>
    </>
  );
}

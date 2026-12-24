"use client";
import { useState, useTransition } from "react";
import { joinWaitlist } from "@/app/actions/account";
import { Button } from "../ui/button";
import { Field, Input } from "../ui/controls";
export function Waitlist({ compact, initial, label = "Tell me" }: { compact?: boolean; initial?: string; label?: string }) {
  const [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null), [done, setDone] = useState(false);
  if (done) return <p role="status" className="animate-rise text-accent">You&apos;re on the list. We&apos;ll email you once.</p>;
  return <form action={(f) => go(async () => { setErr(null); const r = await joinWaitlist({ email: f.get("email") }); if (r.ok) setDone(true); else setErr(r.error); })} className={compact ? "space-y-3" : "flex max-w-md items-end gap-2"}><Field label="Email" error={err} className="flex-1">{(p) => <Input {...p} name="email" type="email" required defaultValue={initial} autoComplete="email" placeholder="you@example.com" />}</Field><Button type="submit" busy={busy}>{label}</Button></form>;
}

"use client";
import { useState, useTransition } from "react";
import { finishOnboarding } from "@/app/actions/account";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Select, Switch } from "@/components/ui/controls";
import { Notice } from "@/components/ui/states";
import { DEPARTMENTS } from "@/lib/catalog/departments";
export function Onboarding({ name, email, mail, next, initial }: { name: string; email: string; mail: boolean; next: string; initial: { market: string; interests: string[]; emailAlerts: boolean } }) {
  const [d, set] = useState(initial), [err, setErr] = useState<string | null>(null), [busy, go] = useTransition();
  const done = () => go(async () => { const r = await finishOnboarding(d); if (r.ok) location.assign(next); else setErr(r.error); });
  return <><h1 className="text-4xl">Hi {name}. Two quick things</h1>
    <div className="mt-8 space-y-7"><Field label="Where do you shop?">{(p) => <Select {...p} value={d.market} onChange={(e) => set({ ...d, market: e.target.value })}><option value="CA">Canada, prices in CAD</option><option value="US">United States, prices in USD</option></Select>}</Field>
      <fieldset><legend className="text-sm font-medium">What do you buy most?</legend><p className="mb-3 text-sm text-muted">Optional. Picks the deals on your home page.</p><div className="flex flex-wrap gap-2">{DEPARTMENTS.map((c) => { const on = d.interests.includes(c.slug); return <button key={c.slug} type="button" aria-pressed={on} onClick={() => set({ ...d, interests: on ? d.interests.filter((x) => x !== c.slug) : [...d.interests, c.slug] })} className={buttonClass({ size: "sm" }, on ? "border-accent! bg-accent/10" : "text-soft")}>{c.label}</button>; })}</div></fieldset>
      <Switch label="Email me price drops" description={mail ? `Only for products you choose to watch. Confirm ${email} from the message we sent.` : "Email isn't set up on this server yet. Alerts will show in the app."} disabled={!mail} checked={d.emailAlerts && mail} onChange={(x) => set({ ...d, emailAlerts: x })} />
      {err && <Notice tone="bad">{err}</Notice>}<Button variant="primary" size="lg" busy={busy} onClick={done} className="w-full">Save and continue</Button></div></>;
}

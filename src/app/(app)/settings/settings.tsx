"use client";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { clearHistory, removePush, savePreferences, savePush } from "@/app/actions/account";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { authClient, authMessage } from "@/lib/auth-client";
import { DEPARTMENTS } from "@/lib/catalog/departments";

type P = { market: string; interests: string[]; preferredRetailers: string[]; includeUsed: boolean; emailAlerts: boolean; pushAlerts: boolean; personalize: boolean };
const Block = ({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) => <section id={id} aria-labelledby={`${id}-h`} className="grid scroll-mt-24 gap-x-12 gap-y-5 border-t border-line py-10 first:border-t-0 first:pt-0 lg:grid-cols-[16rem_minmax(0,36rem)]"><div><h2 id={`${id}-h`} className="text-xl">{title}</h2>{note && <p className="mt-1.5 text-sm text-muted">{note}</p>}</div><div>{children}</div></section>;
const key = (b64: string) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export function Settings({ v, stores, mail, pushKey }: { v: { name: string; email: string; emailVerified: boolean; profile: P; hasPlus: boolean }; stores: { name: string; domain: string }[]; mail: boolean; pushKey: string | null }) {
  const [p, setP] = useState<P>(v.profile), [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null), [pw, setPw] = useState<string | null>(null), [del, setDel] = useState(false), [delErr, setDelErr] = useState<string | null>(null), [working, setWorking] = useState(false), [pick, setPick] = useState("");
  const toast = useToast(), router = useRouter();
  const canPush = useSyncExternalStore(() => () => {}, () => "serviceWorker" in navigator && "PushManager" in window, () => false);
  // Show the change at once, put it back if the server refuses.
  const save = (patch: Partial<P>, msg = "Saved") => { const before = p; setP({ ...p, ...patch }); go(async () => { const r = await savePreferences(patch); if (r.ok) toast(msg); else { setP(before); toast(r.error, { tone: "bad" }); } }); };
  const push = async (on: boolean) => {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return toast("Push alerts need the installed version of this site. Reload and try again.", { tone: "bad" });
      const cur = await reg.pushManager.getSubscription();
      if (!on) { await cur?.unsubscribe(); const r = await removePush({ endpoint: cur?.endpoint ?? null }); if (r.ok) { setP({ ...p, pushAlerts: false }); toast("Push alerts are off"); } return; }
      if ((await Notification.requestPermission()) !== "granted") return toast("Notifications are blocked. Allow them in your browser's site settings.", { tone: "bad" });
      const s = cur ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(pushKey!) })), r = await savePush(s.toJSON());
      if (r.ok) { setP({ ...p, pushAlerts: true }); toast("Push alerts are on for this device"); } else toast(r.error, { tone: "bad" });
    } catch { toast("Your browser didn't accept push alerts.", { tone: "bad" }); }
  };
  const chosen = p.preferredRetailers.map((d) => stores.find((s) => s.domain === d) ?? { domain: d, name: d });
  return (
    <div>
      <Block id="account" title="Account">
        <form action={(f) => go(async () => { setErr(null); const r = await savePreferences({ name: String(f.get("name")) }); if (r.ok) { toast("Name saved"); router.refresh(); } else setErr(r.error); })} className="flex items-end gap-2"><Field label="Name" error={err} className="flex-1">{(x) => <Input {...x} name="name" defaultValue={v.name} required maxLength={60} autoComplete="name" />}</Field><Button type="submit" busy={busy}>Save</Button></form>
        <p className="mt-5"><span className="block text-sm font-medium">Email</span><span className="text-soft">{v.email}</span></p>
        {!v.emailVerified && <Notice tone="warn" className="mt-3">{mail ? <>This address isn&apos;t confirmed, so we can&apos;t email you alerts. <button type="button" className="link" onClick={async () => { const { error } = await authClient.sendVerificationEmail({ email: v.email, callbackURL: "/settings" }); toast(error ? authMessage(error) : "Confirmation email sent", { tone: error ? "bad" : "ok" }); }}>Send the link again</button></> : "Email isn't set up on this server yet, so addresses can't be confirmed. Alerts still appear in your notifications."}</Notice>}
        <details className="mt-6"><summary className="min-h-8 text-soft hover:text-text">Change password</summary><form className="mt-4 space-y-4" onSubmit={async (e) => { e.preventDefault(); const el = e.currentTarget, f = new FormData(el); setPw(null); setWorking(true); const { error } = await authClient.changePassword({ currentPassword: String(f.get("cur")), newPassword: String(f.get("new")), revokeOtherSessions: true }); setWorking(false); if (error) setPw(authMessage(error)); else { el.reset(); toast("Password changed. Other devices were signed out."); } }}><Field label="Current password">{(x) => <Input {...x} name="cur" type="password" required autoComplete="current-password" />}</Field><Field label="New password" hint="At least 10 characters" error={pw}>{(x) => <Input {...x} name="new" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />}</Field><Button type="submit" busy={working}>Change password</Button></form></details>
      </Block>
      <Block id="shopping" title="Shopping">
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Country and currency">{(x) => <Select {...x} value={p.market} onChange={(e) => { save({ market: e.target.value }); router.refresh(); }}><option value="CA">Canada, CAD</option><option value="US">United States, USD</option></Select>}</Field></div>
        <fieldset className="mt-6"><legend className="mb-2 text-sm font-medium">What you shop for</legend><div className="flex flex-wrap gap-2">{DEPARTMENTS.map((c) => { const on = p.interests.includes(c.slug); return <button key={c.slug} type="button" aria-pressed={on} onClick={() => save({ interests: on ? p.interests.filter((i) => i !== c.slug) : [...p.interests, c.slug] })} className={buttonClass({ size: "sm" }, on ? "border-accent! bg-accent/10" : "text-soft")}>{c.label}</button>; })}</div></fieldset>
        <div className="mt-6"><Field label="Stores you like" hint="We point these out on product pages. They don't move up the ranking.">{(x) => <span className="flex gap-2"><Select {...x} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a store</option>{stores.filter((s) => !p.preferredRetailers.includes(s.domain)).map((s) => <option key={s.domain} value={s.domain}>{s.name}</option>)}</Select><Button disabled={!pick} onClick={() => { save({ preferredRetailers: [...p.preferredRetailers, pick] }); setPick(""); }}>Add</Button></span>}</Field>
          {chosen.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{chosen.map((s) => <li key={s.domain}><button type="button" onClick={() => save({ preferredRetailers: p.preferredRetailers.filter((d) => d !== s.domain) })} className={buttonClass({ size: "sm" })} aria-label={`Remove ${s.name}`}>{s.name}<span aria-hidden="true">×</span></button></li>)}</ul>}</div>
        <div className="mt-4"><Switch label="Consider used and refurbished" description="Lets the best price be one that isn't new. Always labelled." checked={p.includeUsed} onChange={(x) => save({ includeUsed: x })} /></div>
      </Block>
      <Block id="alerts" title="Alerts" note="Price drops always appear in your notifications.">
        <div className="-mt-4 divide-y divide-line"><Switch label="Email me" description={!mail ? "Email isn't set up on this server yet." : !v.emailVerified ? "Confirm your address first." : `Sent to ${v.email}`} disabled={!mail} checked={p.emailAlerts && mail} onChange={(x) => save({ emailAlerts: x })} />
          <Switch label="Push to this device" description={!pushKey ? "Push isn't set up on this server yet." : !canPush ? "This browser can't receive push. On iPhone, add PriceGhost to your home screen first." : "Arrives even when PriceGhost is closed."} disabled={!pushKey || !canPush} checked={p.pushAlerts} onChange={push} /></div>
      </Block>
      <Block id="privacy" title="Privacy and data">
        <div className="-mt-4"><Switch label="Personalize my home page" description="Uses products you opened and searches you ran. Turning this off deletes both." checked={p.personalize} onChange={(x) => save({ personalize: x }, x ? "Personalization is on" : "Personalization is off and history deleted")} /></div>
        <div className="mt-3 flex flex-wrap gap-3"><Button onClick={() => go(async () => { const r = await clearHistory(); toast(r.ok ? "Search and view history cleared" : r.error, { tone: r.ok ? "ok" : "bad" }); })}>Clear history</Button><a href="/api/account/export" download className={buttonClass()}>Download my data</a></div>
      </Block>
      <Block id="delete" title="Delete account">
        <p className="text-soft">Removes your profile, watchlists, alerts, lists and conversations right away. This can&apos;t be undone.</p>
        {v.hasPlus && <Notice tone="warn" className="mt-4">Cancel Plus first from the Plus page, or you&apos;ll keep being billed.</Notice>}
        <Button variant="danger" className="mt-5" disabled={v.hasPlus} onClick={() => { setDelErr(null); setDel(true); }}>Delete my account</Button>
        <Dialog open={del} onClose={() => setDel(false)} title="Delete your account?"><form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setDelErr(null); setWorking(true); const { error } = await authClient.deleteUser({ password: String(new FormData(e.currentTarget).get("password")) }); if (error) { setWorking(false); setDelErr(authMessage(error)); } else location.assign("/"); }}><p className="text-soft">Everything you saved will be gone. Enter your password to confirm.</p><Field label="Password" error={delErr}>{(x) => <Input {...x} name="password" type="password" required autoComplete="current-password" />}</Field><Button type="submit" variant="danger" busy={working}>Delete everything</Button></form></Dialog>
      </Block>
    </div>
  );
}

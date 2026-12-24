"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/controls";
import { Notice } from "@/components/ui/states";
import { authClient, authMessage } from "@/lib/auth-client";

function useForm(run: (f: FormData) => Promise<string | null>) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  return { busy, err, onSubmit: async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setErr(null); let m: string | null; try { m = await run(f); } catch { m = "We couldn't reach PriceGhost. Check your connection and try again."; } if (m) { setErr(m); setBusy(false); } } };
}
const s = (f: FormData, k: string) => String(f.get(k) ?? "");
const Shell = ({ title, children, sub }: { title: string; sub?: ReactNode; children: ReactNode }) => <><h1 className="text-4xl">{title}</h1>{sub && <p className="mt-3 text-soft">{sub}</p>}<div className="mt-8">{children}</div></>;
const Err = ({ e }: { e: string | null }) => (e ? <Notice tone="bad">{e}</Notice> : null);

export function Login({ next, reset }: { next: string; reset?: boolean }) {
  const f = useForm(async (d) => { const { error } = await authClient.signIn.email({ email: s(d, "email"), password: s(d, "password") }); if (error) return authMessage(error); location.assign(next); return null; });
  return <Shell title="Welcome back">{reset && <Notice className="mb-5">Password changed. Sign in with the new one.</Notice>}<form onSubmit={f.onSubmit} className="space-y-5"><Err e={f.err} /><Field label="Email">{(p) => <Input {...p} name="email" type="email" required autoComplete="email" />}</Field><Field label="Password">{(p) => <Input {...p} name="password" type="password" required autoComplete="current-password" />}</Field><Button type="submit" variant="primary" size="lg" busy={f.busy} className="w-full">Sign in</Button></form>
    <p className="mt-6 flex flex-wrap justify-between gap-3 text-muted"><Link href="/forgot" className="link">Forgot your password?</Link><Link href={`/signup?next=${encodeURIComponent(next)}`} className="link">Create an account</Link></p></Shell>;
}
export function Signup({ next, invited }: { next: string; invited: boolean }) {
  const f = useForm(async (d) => { const { error } = await authClient.signUp.email({ name: s(d, "name").trim(), email: s(d, "email"), password: s(d, "password"), callbackURL: "/settings" }); if (error) return authMessage(error); location.assign(`/onboarding?next=${encodeURIComponent(next)}`); return null; });
  return <Shell title="Create your account" sub={invited ? "A friend invited you, so you start with 5 extra tracked products." : "Free. Watch prices, build lists and ask the assistant."}><form onSubmit={f.onSubmit} className="space-y-5"><Err e={f.err} /><Field label="First name">{(p) => <Input {...p} name="name" required maxLength={60} autoComplete="given-name" />}</Field><Field label="Email">{(p) => <Input {...p} name="email" type="email" required autoComplete="email" />}</Field><Field label="Password" hint="At least 10 characters">{(p) => <Input {...p} name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />}</Field><Button type="submit" variant="primary" size="lg" busy={f.busy} className="w-full">Create account</Button></form>
    <p className="mt-4 text-sm text-muted">By creating an account you agree to the <Link href="/terms" className="link">terms</Link> and <Link href="/privacy" className="link">privacy policy</Link>.</p><p className="mt-6 text-muted">Have an account? <Link href={`/login?next=${encodeURIComponent(next)}`} className="link">Sign in</Link></p></Shell>;
}
export function Forgot({ mail }: { mail: boolean }) {
  const [sent, setSent] = useState(false);
  const f = useForm(async (d) => { const { error } = await authClient.requestPasswordReset({ email: s(d, "email"), redirectTo: "/reset" }); if (error) return authMessage(error); setSent(true); return null; });
  if (!mail) return <Shell title="Reset your password"><Notice tone="warn">Email isn&apos;t set up on this server yet, so we can&apos;t send a reset link.</Notice><p className="mt-6"><Link href="/login" className="link">Back to sign in</Link></p></Shell>;
  if (sent) return <Shell title="Check your email" sub="If there's an account for that address, a reset link is on its way. It works for one hour."><Link href="/login" className="link">Back to sign in</Link></Shell>;
  return <Shell title="Reset your password" sub="We'll email you a link to choose a new one."><form onSubmit={f.onSubmit} className="space-y-5"><Err e={f.err} /><Field label="Email">{(p) => <Input {...p} name="email" type="email" required autoComplete="email" />}</Field><Button type="submit" variant="primary" size="lg" busy={f.busy} className="w-full">Send the link</Button></form><p className="mt-6"><Link href="/login" className="link">Back to sign in</Link></p></Shell>;
}
export function Reset({ token }: { token: string | null }) {
  const f = useForm(async (d) => { const { error } = await authClient.resetPassword({ newPassword: s(d, "password"), token: token! }); if (error) return authMessage(error); location.assign("/login?reset=1"); return null; });
  if (!token) return <Shell title="This link has expired" sub="Reset links work once, for one hour."><Link href="/forgot" className="link">Get a new link</Link></Shell>;
  return <Shell title="Choose a new password"><form onSubmit={f.onSubmit} className="space-y-5"><Err e={f.err} /><Field label="New password" hint="At least 10 characters">{(p) => <Input {...p} name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />}</Field><Button type="submit" variant="primary" size="lg" busy={f.busy} className="w-full">Save password</Button></form></Shell>;
}

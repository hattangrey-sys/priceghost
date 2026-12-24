"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { authClient, authMessage } from "@/lib/auth-client";
export function SignOut() { const [busy, set] = useState(false), toast = useToast(); return <Button busy={busy} onClick={async () => { set(true); const { error } = await authClient.signOut(); if (error) { set(false); toast(authMessage(error), { tone: "bad" }); } else location.assign("/"); }}>Sign out</Button>; }
export function ShareLink({ url }: { url: string }) { const toast = useToast(); return <div className="flex max-w-lg gap-2"><input readOnly aria-label="Your invite link" value={url} onFocus={(e) => e.target.select()} className="field min-w-0 text-soft" /><Button onClick={async () => { try { await navigator.clipboard.writeText(url); toast("Invite link copied"); } catch { toast("Select the link and copy it", { tone: "bad" }); } }}>Copy</Button></div>; }

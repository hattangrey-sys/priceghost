"use client";
import { useTransition } from "react";
import { resolveReport } from "@/app/actions/deals";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
export function ResolveReport({ id }: { id: string }) {
  const [busy, go] = useTransition(), toast = useToast();
  const send = (confirmed: boolean) => go(async () => { const r = await resolveReport({ id, confirmed }); if (!r.ok) toast(r.error, { tone: "bad" }); });
  return <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => send(true)}>Confirm</Button><Button size="sm" variant="quiet" disabled={busy} onClick={() => send(false)}>Dismiss</Button></div>;
}

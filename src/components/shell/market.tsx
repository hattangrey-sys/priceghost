"use client";
import { useTransition } from "react";
import { setMarket } from "@/app/actions/account";
import { useToast } from "../ui/toast";
export function MarketPicker({ market, className }: { market: string; className?: string }) {
  const [busy, go] = useTransition(), toast = useToast();
  return (
    <label className={className}><span className="sr-only">Country for prices</span>
      <select value={market} disabled={busy} onChange={(e) => go(async () => { const r = await setMarket(e.target.value); if (!r.ok) toast(r.error, { tone: "bad" }); })} className="min-h-10 w-full rounded-control bg-transparent px-2 text-sm text-muted hover:text-text disabled:opacity-50"><option value="CA" className="bg-card">Canada, CAD</option><option value="US" className="bg-card">United States, USD</option></select>
    </label>
  );
}

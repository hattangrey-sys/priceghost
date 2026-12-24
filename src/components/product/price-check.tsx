"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { runPriceCheck } from "@/app/actions/check";
import type { PriceCheck as Check } from "@/lib/catalog/check";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { Afterimage } from "../ghost/afterimage";
import { Button, buttonClass } from "../ui/button";
import { Field, Input, MoneyInput } from "../ui/controls";
import { ScoreScale } from "./score";

/** For someone standing in a store or on another site: is the price in front of me any good? */
export function PriceCheck({ productId, variantId, initial }: { productId: string; variantId: string; initial?: string }) {
  const [busy, go] = useTransition(), [err, setErr] = useState<string | null>(null), [res, setRes] = useState<Check | null>(null);
  const [price, setPrice] = useState(initial ?? ""), auto = useRef(false);
  const run = (p: string, store?: string) => go(async () => {
    setErr(null);
    const r = await runPriceCheck({ productId, variantId, price: p, store });
    if (r.ok) setRes(r.check); else { setRes(null); setErr(r.error); }
  });
  useEffect(() => { if (initial && !auto.current) { auto.current = true; run(initial); } });
  const money = (n: number) => formatMoney(n, res!.currency);
  return (
    <div>
      <form action={(f) => run(price, String(f.get("store") ?? ""))} className="grid gap-4 sm:grid-cols-2">
        <Field label="Price you're seeing">{(p) => <MoneyInput {...p} name="price" required value={price} onChange={(e) => setPrice(e.target.value)} placeholder="399.99" />}</Field>
        <Field label="Where (optional)">{(p) => <Input {...p} name="store" maxLength={60} placeholder="Store name" />}</Field>
        <Button type="submit" variant="primary" busy={busy} className="sm:col-span-2">Check price</Button>
      </form>
      {err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
      <div aria-live="polite">
        {res && (
          <div className="mt-6 animate-rise border-t border-line pt-6">
            {res.better ? <>
              <p className="text-soft">Don&apos;t pay {money(res.price)} yet. {res.better.retailer.name} has it for</p>
              <p className="mt-5 text-5xl"><Afterimage now={money(res.better.total!)} before={money(res.price)} /></p>
              <p className="mt-3 text-soft"><strong className="font-medium text-accent">{money(res.saving)} less</strong> ({res.percent}%){res.better.shipping == null ? ", before shipping, which the store doesn't publish" : res.better.shipping === 0 ? ", with free shipping" : ", shipping included"}.</p>
              <a href={`/go/${res.better.id}`} target="_blank" rel="nofollow noopener sponsored" className={buttonClass({ variant: "primary" }, "mt-5")}>Go to {res.better.retailer.name}</a>
            </> : <p className={cn("font-display text-2xl")}>{res.storesCompared ? "We didn't find it cheaper anywhere." : "We can't compare this one yet."}</p>}
            {res.score.status === "scored" && <div className="mt-8"><ScoreScale score={res.score} /></div>}
            <p className="mt-5 text-soft">{res.verdict}</p>
          </div>
        )}
      </div>
    </div>
  );
}

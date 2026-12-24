"use client";
import Form from "next/form";
import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, MoneyInput, Select } from "@/components/ui/controls";
import { DEAL_SORTS, type DealFilters } from "@/lib/deals/filters";

export function DealFiltersForm({ f, slug, stores, home }: { f: DealFilters; slug: string; stores: [string, string][]; home: string }) {
  return (
    <details open={f.active || undefined} className="mb-6 rounded-card border border-line">
      <summary className="flex min-h-12 items-center justify-between px-4 font-medium sm:px-5 [&::-webkit-details-marker]:hidden">Filter and sort<span className="text-sm font-normal text-muted">{f.active ? "On" : "Off"}</span></summary>
      <Form action="/deals" scroll={false} className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
        {slug && <input type="hidden" name="c" value={slug} />}
        <Field label="Sort by">{(p) => <Select {...p} name="sort" defaultValue={f.sort}>{Object.entries(DEAL_SORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        <Field label="Most you'd pay">{(p) => <MoneyInput {...p} name="max" defaultValue={f.max ? (f.max / 100).toFixed(0) : ""} />}</Field>
        <Field label="Deal quality">{(p) => <Select {...p} name="quality" defaultValue={f.quality ?? ""}><option value="">Good and better</option><option value="excellent">Excellent and better</option><option value="exceptional">Exceptional only</option></Select>}</Field>
        <Field label="Store">{(p) => <Select {...p} name="store" defaultValue={f.store ?? ""}><option value="">Any store</option>{stores.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>}</Field>
        <Field label="Coupons">{(p) => <Select {...p} name="coupon" defaultValue={f.coupon ? "1" : ""}><option value="">With or without</option><option value="1">Has a working code</option></Select>}</Field>
        <Field label="Checked">{(p) => <Select {...p} name="checked" defaultValue={f.checked ?? ""}><option value="">All</option><option value="yes">Confirmed in the store&apos;s cart</option><option value="no">Not confirmed</option></Select>}</Field>
        <Field label="Condition">{(p) => <Select {...p} name="cond" defaultValue={f.condition ?? ""}><option value="">All</option><option value="new">New</option><option value="used">Used or refurbished</option></Select>}</Field>
        <Field label="Ships from">{(p) => <Select {...p} name="from" defaultValue={f.from}><option value="home">{home === "Canada" ? "Canada only" : "US only"}</option><option value="all">Include abroad and unknown</option></Select>}</Field>
        <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-4"><Button type="submit" variant="primary">Apply</Button>{f.active && <Link href={slug ? `/deals?c=${slug}` : "/deals"} scroll={false} className={buttonClass({ variant: "quiet" })}>Clear</Link>}</div>
      </Form>
    </details>
  );
}

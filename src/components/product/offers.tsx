import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { LEVEL_LABEL, type Level } from "@/lib/coupons/level";
import type { CouponView } from "@/lib/coupons/service";
import { cn } from "@/lib/cn";
import type { StorePlan } from "@/lib/deals/final";
import type { Region } from "@/lib/pricing";
import type { SellerView } from "@/lib/trust/service";
import { RISK_LABEL } from "@/lib/trust/assess";
import { buttonClass } from "../ui/button";
import { Ago } from "./bits";
import { CopyCode, CouponVote } from "./checkout";

type Money = (n: number) => string;

/** Who the seller is, with the reasons a click away. */
export function SellerNote({ seller: s, name }: { seller: SellerView; name: string }) {
  const bad = s.risk === "elevated" || s.risk === "counterfeit";
  return (
    <details className="group/s text-sm">
      <summary className={cn("inline-flex min-h-7 items-center gap-1.5 [&::-webkit-details-marker]:hidden", bad ? "text-warn" : s.risk === "incomplete" ? "text-muted" : "text-soft")}>
        <span className="underline decoration-edge underline-offset-3 group-hover/s:decoration-accent">{RISK_LABEL[s.risk]}</span><span className="tnum text-muted"><span className="sr-only">Seller score </span>{s.score}/100</span>
      </summary>
      <div className="mt-1.5 mb-1 text-muted">
        <ul aria-label={`What we know about ${name}`} className="space-y-0.5">{s.reasons.map((r) => <li key={r.text} className={cn(r.points < 0 && "text-warn")}>{r.text}</li>)}{!s.reasons.length && <li>We haven&apos;t found anything about this store yet.</li>}</ul>
        {s.risk === "counterfeit" && <p className="mt-1">This is a warning sign, not proof that anything is fake.</p>}
      </div>
    </details>
  );
}

const LEVEL_TONE: Record<Level, string> = { 1: "border-accent/50 text-accent", 2: "border-accent/50 text-accent", 3: "border-edge text-text", 4: "border-edge text-muted", 5: "border-bad/40 text-bad" };
export const LevelTag = ({ level }: { level: Level }) => <span className={cn("inline-flex min-h-6 items-center rounded-md border px-2 text-[0.8125rem] font-medium", LEVEL_TONE[level])}>{LEVEL_LABEL[level]}</span>;

function Coupon({ c, plan, status, money, variantId }: { c: CouponView; plan: StorePlan; status: { text: string; saving?: number; sure?: boolean; dead?: boolean }; money: Money; variantId: string }) {
  const name = plan.offer.retailer.name, ends = c.endsAt ? new Date(c.endsAt).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Toronto" }) : null;
  return (
    <li className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2.5"><LevelTag level={c.level} /><span className="text-sm text-muted">{name}</span></div>
          <h3 className={cn("mt-2.5 text-lg", status.dead && "text-muted")}>{c.title}</h3>
          <p className={cn("mt-1", status.sure ? "text-accent" : "text-soft")}>{status.saving ? <>{status.sure ? "Takes" : "Could take"} {money(status.saving)} off. </> : null}{status.text}</p>
          {c.restrictions.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-soft">{c.restrictions.map((r) => <li key={r.text}>{r.text}</li>)}</ul>}
          <p className="mt-2 text-sm text-muted">{c.note}{c.at && <>, <Ago iso={new Date(c.at).toISOString()} /></>}. {ends ? `${c.level === 5 && c.note.toLowerCase().includes("date") ? "Ended" : "Ends"} ${ends}. ` : "No end date given. "}From {c.sourceLabel.toLowerCase()}, <Ago iso={c.seenAt} />.</p>
          <details className="mt-1 text-sm text-muted"><summary className="inline-flex min-h-7 items-center underline decoration-edge underline-offset-3 [&::-webkit-details-marker]:hidden">Original wording</summary><p className="measure mt-1 break-words">&ldquo;{c.sourceText}&rdquo;</p></details>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.code && <CopyCode code={c.code} dead={status.dead} />}
          {!status.dead && <a href={`/go/${plan.offer.id}`} target="_blank" rel="nofollow noopener sponsored" className={buttonClass({}, "")}>Go to store<span className="sr-only">, {name}</span><ExternalLink size={16} aria-hidden="true" /></a>}
        </div>
      </div>
      {c.code && c.level !== 5 && <div className="mt-2"><CouponVote couponId={c.id} variantId={variantId} listingId={plan.offer.id} code={c.code} /></div>}
    </li>
  );
}

export function CouponList({ plans, money, variantId, empty }: { plans: StorePlan[]; money: Money; variantId: string; empty: ReactNode }) {
  type Row = { c: CouponView; plan: StorePlan; order: number; status: { text: string; saving?: number; sure?: boolean; dead?: boolean } };
  const rows: Row[] = plans.flatMap((plan) => {
    const r = plan.result, find = (id: string) => plan.coupons.find((c) => c.id === id)!, used = new Set(r.sure.offers.map((o) => o.id));
    const why = new Map<string, { order: number; status: Row["status"] }>([...r.maybe.map((m) => [m.offer.id, { order: 2 + m.offer.level, status: { text: `${m.why}, so it isn't in the total.`, saving: m.saving } }] as [string, { order: number; status: Row["status"] }]), ...r.included.map((o) => [o.id, { order: 8, status: { text: "Already counted in the price above." } }] as [string, { order: number; status: Row["status"] }]), ...r.later.map((o) => [o.offer.id, { order: 9, status: { text: `${o.why}.` } }] as [string, { order: number; status: Row["status"] }]), ...r.no.map((o) => [o.offer.id, { order: o.offer.level === 5 ? 21 : 20, status: { text: `${o.why}.`, dead: true } }] as [string, { order: number; status: Row["status"] }])]);
    return plan.coupons.map((c): Row => {
      const known = why.get(c.id);
      if (known) return { c, plan, ...known };
      const price = plan.offer.price!, saving = c.tested && c.valueType !== "fixed" ? Math.round((price * c.tested.share) / 10_000) : c.valueType === "fixed" ? Math.min(price, c.value ?? 0) : undefined;
      return { c: find(c.id), plan, order: used.has(c.id) ? 0 : 1, status: { sure: true, saving, text: used.has(c.id) ? "Counted in the total above." : "Works, but another code saves more here." } };
    });
  }).sort((a, b) => a.order - b.order || (b.status.saving ?? 0) - (a.status.saving ?? 0));
  const live = rows.filter((r) => !r.status.dead), dead = rows.filter((r) => r.status.dead);
  if (!rows.length) return <div className="panel p-6 text-soft">{empty}</div>;
  const draw = (list: Row[]) => <ul className="divide-y divide-line">{list.map((r) => <Coupon key={r.c.id} c={r.c} plan={r.plan} status={r.status} money={money} variantId={variantId} />)}</ul>;
  return (
    <div className="panel">
      {live.length ? draw(live) : <div className="p-5 text-soft">{empty}</div>}
      {dead.length > 0 && <details className="border-t border-line"><summary className="flex min-h-12 items-center px-4 text-sm font-medium sm:px-5 [&::-webkit-details-marker]:hidden"><span className="underline decoration-edge underline-offset-3">{dead.length} that {dead.length === 1 ? "doesn't" : "don't"} apply here or stopped working</span></summary>{draw(dead)}</details>}
    </div>
  );
}

/** The best store's full sum, then what each other store comes to. */
export function FinalPrice({ plans, money, region }: { plans: StorePlan[]; money: Money; region: Region }) {
  const [top, ...rest] = plans;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="panel p-5 sm:p-7">
        <p className="text-soft">Lowest at <strong className="font-medium text-text">{top.offer.retailer.name}</strong></p>
        <p className="price mt-4 text-5xl">{money(top.total)}</p>
        <p className="mt-2 text-sm text-muted">{top.plan.shipping == null ? "Delivery isn't included, because the store doesn't give the cost" : "Delivery included"}, before tax</p>
        <dl className="mt-6 space-y-2 border-t border-line pt-5">
          {top.lines.map((l) => <div key={l.label} className="flex justify-between gap-4"><dt className="text-soft">{l.label}{l.note && <span className="block text-sm text-muted">{l.note}</span>}</dt><dd className={cn("tnum shrink-0", l.kind === "discount" && "text-accent")}>{l.amount == null ? "Not given" : l.kind === "shipping" && l.amount === 0 ? "Free" : l.amount < 0 ? `\u2212${money(-l.amount)}` : money(l.amount)}</dd></div>)}
          <div className="flex justify-between gap-4 border-t border-line pt-3 font-medium"><dt>Total before tax</dt><dd className="tnum">{money(top.total)}</dd></div>
          {top.tax != null && <><div className="flex justify-between gap-4 text-soft"><dt>{region.taxName}, estimated for {region.name}</dt><dd className="tnum">{money(top.tax)}</dd></div>
          <div className="flex justify-between gap-4 font-medium"><dt>About what you&apos;d pay</dt><dd className="tnum">{money(top.withTax!)}</dd></div></>}
        </dl>
        <p className="mt-4 text-sm text-muted">{top.checked ? <>The store&apos;s own cart gave us this price <Ago iso={top.offer.cart!.at} />.</> : "This store's cart couldn't be checked, so this comes from its listing."}{top.offer.seller.origin !== "domestic" && " It may come from abroad, which can add duty, tax and a brokerage fee that aren't in this total."}</p>
      </div>
      <div className="panel p-5 sm:p-7">
        <h3 className="text-lg">Other stores, all costs in</h3>
        {rest.length ? <ul className="mt-4 divide-y divide-line">{rest.map((p) => (
          <li key={p.offer.id} className="flex items-baseline justify-between gap-4 py-3 first:pt-0"><div className="min-w-0"><p className="truncate font-medium">{p.offer.retailer.name}</p><p className="text-sm text-muted">{[money(p.offer.price!), p.plan.offers.length > 0 && `with ${p.plan.offers.map((o) => o.code ?? o.title).join(" and ")}`, p.plan.shipping == null ? "plus unknown delivery" : p.plan.shipping === 0 ? "free delivery" : `plus ${money(p.plan.shipping)} delivery`].filter(Boolean).join(", ")}{!p.checked && ". Cart not checked"}</p></div><p className="price shrink-0 text-xl">{money(p.total)}</p></li>))}</ul>
          : <p className="mt-3 text-muted">No other store we&apos;d suggest has this one right now.</p>}
      </div>
    </div>
  );
}

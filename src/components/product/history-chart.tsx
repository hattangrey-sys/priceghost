"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { availableRanges, inRange, RANGES, type DayPoint, type RangeKey } from "@/lib/intel/stats";
import { formatMoney } from "@/lib/money";
import { GHOST_BODY } from "../ghost/ghost";

const DAY = 864e5, H = 260, L = 58, R = 14, T = 26, B = 30;
const LABEL: Record<RangeKey, string> = { "7d": "7 days", "30d": "30 days", "90d": "90 days", "6m": "6 months", "1y": "1 year" };
const day = (d: string, y = false) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" });
/** Round tick steps so the axis reads $300, $350, $400 rather than whatever the data happened to be. */
function ticks(lo: number, hi: number) {
  const span = Math.max(hi - lo, hi * 0.04, 100), raw = span / 3, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw)!;
  const a = Math.floor((lo - span * 0.06) / step) * step, out: number[] = [];
  for (let v = Math.max(0, a); v < hi + step; v += step) out.push(v);
  return out;
}

export function HistoryChart({ points, currency, limitDays, planNote }: { points: DayPoint[]; currency: string; limitDays: number; planNote?: React.ReactNode }) {
  const ranges = useMemo(() => availableRanges(points), [points]);
  const open = ranges.filter((r) => RANGES[r] <= limitDays);
  const [range, setRange] = useState<RangeKey | undefined>(open.includes("90d") ? "90d" : open.at(-1));
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const svg = useRef<SVGSVGElement>(null), box = useRef<HTMLDivElement>(null), id = useId();
  // One drawing unit per pixel, so labels and strokes keep their size on every screen.
  const [W, setW] = useState(720);
  useEffect(() => { if (!box.current) return; const o = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width)))); o.observe(box.current); return () => o.disconnect(); }, [table]);
  const data = useMemo(() => (range ? inRange(points, range) : points), [points, range]);
  const money = (n: number) => formatMoney(n, currency);
  if (data.length < 2 || !range) return null;

  const x0 = Date.parse(data[0].day), x1 = Date.parse(data.at(-1)!.day), prices = data.map((p) => p.price);
  const yt = ticks(Math.min(...prices), Math.max(...prices)), lo = yt[0], hi = yt.at(-1)!;
  const x = (d: string) => L + ((Date.parse(d) - x0) / Math.max(DAY, x1 - x0)) * (W - L - R), y = (p: number) => T + ((hi - p) / (hi - lo)) * (H - T - B);
  // Steps, because a price holds until it changes. A gap over 3 days without a check breaks the line.
  const segs: DayPoint[][] = [];
  data.forEach((p, i) => { if (!i || Date.parse(p.day) - Date.parse(data[i - 1].day) > 3 * DAY) segs.push([]); segs.at(-1)!.push(p); });
  const path = segs.map((s) => s.map((p, i) => (i ? `H${x(p.day).toFixed(1)}V${y(p.price).toFixed(1)}` : `M${x(p.day).toFixed(1)} ${y(p.price).toFixed(1)}`)).join("")).join("");
  const low = data[prices.lastIndexOf(Math.min(...prices))], hover = at == null ? null : data[at];
  const gaps = segs.length - 1;
  const pick = (cx: number) => {
    const b = svg.current!.getBoundingClientRect(), px = ((cx - b.left) / b.width) * W;
    let best = 0;
    data.forEach((p, i) => { if (Math.abs(x(p.day) - px) < Math.abs(x(data[best].day) - px)) best = i; });
    setAt(best);
  };
  const xl = [data[0].day, data[Math.floor(data.length / 2)].day, data.at(-1)!.day];
  return (
    <figure>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Period" className="flex gap-1">
          {ranges.map((r) => <button key={r} type="button" disabled={!open.includes(r)} aria-pressed={r === range} onClick={() => { setRange(r); setAt(null); }} className={cn("min-h-10 rounded-control px-3 text-sm transition-colors disabled:opacity-50", r === range ? "bg-hover text-text" : "text-muted hover:text-text")}>{LABEL[r]}</button>)}
        </div>
        <button type="button" onClick={() => setTable(!table)} aria-pressed={table} className="min-h-10 rounded-control px-3 text-sm text-muted hover:text-text">{table ? "Show chart" : "Show as table"}</button>
      </div>
      {table ? (
        <div className="mt-4 max-h-80 overflow-auto rounded-control border border-line" tabIndex={0} role="region" aria-label="Price history table">
          <table className="tnum w-full text-left text-sm"><thead className="sticky top-0 bg-raised"><tr><th scope="col" className="px-4 py-2.5 font-medium">Day</th><th scope="col" className="px-4 py-2.5 font-medium">Lowest price</th><th scope="col" className="px-4 py-2.5 font-medium">Stores checked</th></tr></thead>
            <tbody>{[...data].reverse().map((p) => <tr key={p.day} className="border-t border-line"><td className="px-4 py-2">{day(p.day, true)}</td><td className="px-4 py-2">{money(p.price)}</td><td className="px-4 py-2 text-muted">{p.retailers}</td></tr>)}</tbody></table>
        </div>
      ) : (
        <div ref={box} className="relative mt-3">
          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-labelledby={`${id}t`} height={H} className="block w-full touch-pan-y select-none"
            onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); setAt((a) => Math.min(data.length - 1, Math.max(0, (a ?? data.length - 1) + (a == null ? 0 : d)))); } }}>
            <title id={`${id}t`}>{`Lowest price each day from ${day(data[0].day, true)} to ${day(data.at(-1)!.day, true)}. Low ${money(low.price)} on ${day(low.day)}. Latest ${money(data.at(-1)!.price)}. Use arrow keys to step through days.`}</title>
            {yt.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-line)" /><text x={L - 10} y={y(v) + 4} textAnchor="end" className="tnum fill-muted text-[13px]">{formatMoney(v, currency, { whole: true })}</text></g>)}
            {xl.map((d, i) => <text key={i} x={x(d)} y={H - 8} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} className="fill-muted text-[13px]">{day(d)}</text>)}
            <path d={path} fill="none" stroke="var(--color-text)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {segs.filter((s) => s.length === 1).map((s) => <circle key={s[0].day} cx={x(s[0].day)} cy={y(s[0].price)} r="3" fill="var(--color-text)" />)}
            <g transform={`translate(${Math.min(W - R - 12, Math.max(L + 12, x(low.day))) - 10} ${y(low.price) - 25})`}><svg width="20" height="20" viewBox="0 0 24 24"><path d={GHOST_BODY} fill="var(--color-accent)" stroke="var(--color-card)" strokeWidth="1.5" /><rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" fill="var(--color-ink)" /><rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" fill="var(--color-ink)" /></svg></g>
            {hover && <g><line x1={x(hover.day)} x2={x(hover.day)} y1={T - 6} y2={H - B} stroke="var(--color-edge)" /><circle cx={x(hover.day)} cy={y(hover.price)} r="5" fill="var(--color-text)" stroke="var(--color-card)" strokeWidth="2" /></g>}
          </svg>
          {hover && <div aria-live="polite" className="pointer-events-none absolute top-0 rounded-control border border-line bg-hover px-3 py-2 text-sm shadow-lg" style={{ left: `${(x(hover.day) / W) * 100}%`, transform: `translateX(${x(hover.day) > W * 0.6 ? "calc(-100% - 10px)" : "10px"})` }}><p className="tnum font-medium">{money(hover.price)}</p><p className="whitespace-nowrap text-muted">{day(hover.day, true)}, {hover.retailers} {hover.retailers === 1 ? "store" : "stores"}</p></div>}
        </div>
      )}
      <figcaption className="mt-3 text-sm text-muted">
        The ghost marks the lowest price we recorded. We checked on {data.length} of {Math.round((x1 - x0) / DAY) + 1} days{gaps > 0 ? `, so the line breaks where we have no data` : ""}. Shipping is not included.{planNote && open.length < ranges.length && <> {planNote}</>}
      </figcaption>
    </figure>
  );
}

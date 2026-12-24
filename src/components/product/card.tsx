import Link from "next/link";
import type { ReactNode } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ProductCard as Card } from "@/lib/catalog/service";
import { formatMoney } from "@/lib/money";
import { Afterimage } from "../ghost/afterimage";
import { ProductImage } from "./bits";
import { CompareToggle } from "./compare";
import { ScoreChip } from "./score";

export const productHref = (c: { id: string; variantId?: string }, paying?: string) => `/p/${c.id}?${new URLSearchParams({ ...(c.variantId ? { v: c.variantId } : {}), ...(paying ? { paying } : {}) })}`;
/** The echo is only drawn from prices we checked, never from a store's own "was" price. */
const echo = (c: Card) => (c.price && c.usual && c.usual.price > c.price * 1.02 ? c.usual.price : null);

export function ProductCard({ card: c, i = 0, paying, eager, note }: { card: Card; i?: number; note?: ReactNode; paying?: { raw: string; minor: number } | null; eager?: boolean }) {
  const typical = echo(c), money = (n: number) => formatMoney(n, c.currency);
  return (
    <article className="group relative flex min-w-0 flex-col" style={{ "--i": i } as React.CSSProperties}>
      <div className="relative">
        <ProductImage src={c.imageUrl} alt="" eager={eager} className="aspect-square transition-transform duration-300 ease-out-soft group-hover:-translate-y-0.5" />
        <CompareToggle item={{ id: c.id, title: c.title, imageUrl: c.imageUrl }} className="absolute top-2 right-2 z-10" />
      </div>
      <div className="mt-3.5 flex flex-1 flex-col">
        <h3 className="line-clamp-2 min-h-[2lh] font-sans text-[0.9375rem] leading-snug font-normal tracking-normal text-soft group-hover:text-text">
          <Link href={productHref(c, paying?.raw)} className="after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-accent">{c.title}</Link>
        </h3>
        <p className="mt-0.5 min-h-[1lh] truncate text-sm text-muted">{c.variantLabel !== "Standard" && c.variantLabel}</p>
        <div className="pt-2">
          {c.price ? (
            <>
              <p className="pt-3 text-[1.625rem]"><Afterimage size="sm" now={money(c.price)} before={typical ? money(typical) : null} /></p>
              <p className="mt-2 truncate text-sm text-muted">{c.retailer}{c.stores > 1 && (c.isLowest ? `, lowest of ${c.stores} stores` : `, ${c.stores} stores compared`)}{c.condition && c.condition !== "new" && c.condition !== "unknown" && `, ${c.condition}`}</p>
              {typical && <p className="text-sm text-muted">{c.usual!.kind === "regular" ? "Regularly" : "Typically"} {money(typical)}</p>}
              {c.unit && <p className="tnum text-sm text-muted">{money(c.unit.price)} {c.unit.per === "each" ? "each" : `per ${c.unit.per}`}</p>}
              {paying && <p className={cn("text-sm font-medium", c.price < paying.minor ? "text-accent" : "text-soft")}>{c.price < paying.minor ? `${money(paying.minor - c.price)} less than your price` : c.price === paying.minor ? "Same as your price" : "Your price is lower"}</p>}
            </>
          ) : c.usedFrom ? <><p className="price pt-3 text-[1.625rem]">{money(c.usedFrom)}</p><p className="mt-2 text-sm text-muted">Used or refurbished only</p></> : <p className="text-[0.9375rem] text-muted">No current price</p>}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {c.price != null && <ScoreChip score={c.score} />}
            {c.rating && <span className="inline-flex items-center gap-1 text-sm text-muted"><Star size={13} className="fill-current" aria-hidden="true" /><span className="sr-only">Rated </span>{c.rating.value.toFixed(1)}<span className="sr-only"> of 5</span> ({c.rating.count.toLocaleString("en-CA")})</span>}
          </div>
          {c.relation === "similar" && <p className="mt-1.5 text-sm text-warn">Similar, not the exact item</p>}
          {c.price != null && c.best?.seller.origin === "international" && <p className="mt-1.5 text-sm text-warn">Ships from abroad, duty may be extra</p>}
          {c.farBelow && <p className="mt-1.5 text-sm text-warn">Far cheaper than the others. Check it&apos;s genuine and the same size</p>}
          {c.split && <p className="mt-1.5 text-sm text-warn">Stores disagree widely, check the seller</p>}
          {c.score.status === "scored" && c.score.tooLow && !note && <p className="mt-1.5 text-sm text-warn">Unusually low, check the seller</p>}
          {c.claim?.verdict === "inflated" && <p className="mt-1.5 text-sm text-warn">Store&apos;s {c.claim.claimedPercent}% off claim looks inflated</p>}
          {c.score.status === "scored" && c.score.wait && !note && <p className="mt-1.5 text-sm text-muted">Often drops lower, consider waiting</p>}
          {note && <div className="mt-2.5 space-y-0.5 border-t border-line pt-2.5 text-sm text-muted">{note}</div>}
        </div>
      </div>
    </article>
  );
}
export function CardGrid({ cards, paying, className }: { cards: Card[]; paying?: { raw: string; minor: number } | null; className?: string }) {
  return <div className={cn("stagger grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-5 lg:grid-cols-3 xl:grid-cols-4", className)}>{cards.map((c, i) => <ProductCard key={c.id} card={c} i={i} paying={paying} eager={i < 4} />)}</div>;
}
export function CardRow({ cards }: { cards: Card[] }) {
  return <div className="scroll-x stagger -mx-5 flex snap-x gap-4 px-5 pt-1 pb-2 md:-mx-8 md:px-8">{cards.map((c, i) => <div key={c.id} className="w-[44vw] max-w-56 min-w-40 shrink-0 snap-start scroll-ml-5 md:scroll-ml-8"><ProductCard card={c} i={i} /></div>)}</div>;
}

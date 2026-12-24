import Link from "next/link";
import type { ReactNode } from "react";
import { Filters } from "@/app/(app)/search/filters";
import { ButtonLink } from "@/components/ui/button";
import { Retry } from "@/components/ui/retry";
import { EmptyState, Notice } from "@/components/ui/states";
import { COLOURS, type Browse } from "@/lib/catalog/browse";
import { formatMoney } from "@/lib/money";
import type { Market } from "@/lib/sources/types";
import { CardGrid } from "./card";

const WHO = { Female: "women", Male: "men", Unisex: "unisex" } as Record<string, string>;
/** The list both search and category pages end in. Everything it says about the search comes from what was really asked. */
export function ProductResults({ r, market, pay, empty, children }: { r: Browse; market: Market; pay?: { raw: string; minor: number } | null; empty?: ReactNode; children?: ReactNode }) {
  const cur = market === "US" ? "USD" : "CAD", money = (n: number) => formatMoney(n, cur, { whole: true }), failed = r.asked.filter((a) => !a.ok), p = r.parsed;
  const size = p.attributes?.find((a) => a.name === "Size")?.values[0], colour = p.attributes?.find((a) => a.name === "Color")?.values[0], who = p.attributes?.find((a) => a.name === "Target gender")?.values[0];
  const read = [colour?.toLowerCase(), who && WHO[who], size && `size ${size}`, p.minPrice && `over ${money(p.minPrice)}`, p.maxPrice && `under ${money(p.maxPrice)}`, p.condition].filter(Boolean);
  const exact = r.cards.filter((c) => c.relation === "exact"), similar = r.cards.filter((c) => c.relation !== "exact"), split = exact.length > 0 && similar.length > 0 && r.sort === "relevant";
  return (
    <>
      {r.notice && <Notice className="mb-6">{r.notice}</Notice>}
      {p.fits && r.cards.length > 0 && <Notice tone="warn" className="mb-6">We can&apos;t confirm that any of these fit your {p.fits}. Check the exact model, year, voltage and connector with the store before you order.</Notice>}
      {p.unnamed && <Notice className="mb-6">We can&apos;t tell which one you mean. Add its name, paste a link to it or <Link href="/scan" className="link">scan its barcode</Link> to compare that exact item.</Notice>}
      {failed.length > 0 && r.cards.length > 0 && <Notice tone="warn" className="mb-6">{failed.map((f) => f.source).join(", ")} didn&apos;t answer, so better prices may be missing.</Notice>}
      {size && r.wear && r.cards.length > 0 && <p className="mb-5 text-sm text-muted">Stores write sizes in their own way. Check whether {size} means men&apos;s, women&apos;s or European before you pay.</p>}
      {children}
      {(r.cards.length > 0 || r.active > 0) && <Filters brands={r.facets.brands} stores={r.facets.stores} sort={r.sort} active={r.active} count={r.cards.length} specs={r.specs} wear={r.wear} colours={r.colours ? COLOURS : undefined} />}
      {read.length > 0 && r.cards.length > 0 && <p className="-mt-4 mb-6 text-sm text-muted">Showing {read.join(", ")}</p>}
      {!r.cards.length ? (
        failed.length && failed.length === r.asked.length
          ? <EmptyState tone="asleep" title="We couldn't check prices" action={<Retry />}><p>{failed[0].message}</p></EmptyState>
          : !r.asked.length ? <EmptyState tone="asleep" title="No price source is connected"><p>This server has no store catalogue set up yet, so there is nothing to search.</p></EmptyState>
          : <EmptyState title={r.active ? "Nothing fits those filters" : "No match"} action={<ButtonLink href="/scan">Scan it instead</ButtonLink>}><p>{r.active ? "Try a wider price range or fewer filters." : read.length ? "Nothing we found fits that size, budget or condition. Try changing one of them, or search the product's name alone." : empty ?? "Check the spelling, or try the brand and model number. Some large stores don't share their prices with us yet."}</p></EmptyState>
      ) : split ? <>
        <CardGrid cards={exact} paying={pay} />
        <h2 className="mt-16 mb-6 text-[1.375rem]">Similar products</h2><CardGrid cards={similar} paying={pay} />
      </> : <CardGrid cards={r.cards} paying={pay} />}
      {r.accessories > 0 && <p className="mt-10 text-muted">We left out {r.accessories} {r.accessories === 1 ? "accessory" : "accessories"}. Add &ldquo;case&rdquo; or &ldquo;charger&rdquo; to your search to see them.</p>}
    </>
  );
}

import Link from "next/link";
import { Wordmark } from "@/components/ghost/ghost";
import { ButtonLink } from "@/components/ui/button";
import { getViewer } from "@/lib/session";
export default async function Marketing({ children }: { children: React.ReactNode }) {
  const v = await getViewer();
  return <><header className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-5 md:px-8"><Link href="/" aria-label="PriceGhost"><Wordmark /></Link><nav aria-label="Site" className="flex items-center gap-1"><Link href="/how-it-works" className="hidden min-h-11 items-center px-3 text-muted hover:text-text sm:flex">How it works</Link><Link href="/plus" className="hidden min-h-11 items-center px-3 text-muted hover:text-text sm:flex">Pricing</Link>{v ? <ButtonLink href="/home" size="sm">Open PriceGhost</ButtonLink> : <><Link href="/login" className="flex min-h-11 items-center px-3 whitespace-nowrap text-muted hover:text-text">Sign in</Link><ButtonLink href="/signup" size="sm">Sign up</ButtonLink></>}</nav></header>
    <main id="main" tabIndex={-1} className="outline-none">{children}</main>
    <footer className="mx-auto mt-28 max-w-7xl border-t border-line px-5 py-10 md:px-8"><div className="flex flex-wrap items-start justify-between gap-x-12 gap-y-6"><div><Wordmark /><p className="mt-3 max-w-sm text-sm text-muted">Some store links pay us a commission. We label them, and they never change a score or an order.</p></div><nav aria-label="Footer" className="flex flex-wrap gap-x-6 text-muted">{[["/how-it-works", "How it works"], ["/plus", "Pricing"], ["/help", "Help"], ["/privacy", "Privacy"], ["/terms", "Terms"]].map(([h, l]) => <Link key={h} href={h} className="flex min-h-11 items-center hover:text-text">{l}</Link>)}</nav></div></footer></>;
}

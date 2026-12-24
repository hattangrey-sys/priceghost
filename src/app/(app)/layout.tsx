import { and, eq, isNull } from "drizzle-orm";
import { Bell, UserRound } from "lucide-react";
import Link from "next/link";
import { after } from "next/server";
import { Suspense } from "react";
import { Wordmark, GhostMark } from "@/components/ghost/ghost";
import { SearchBar } from "@/components/product/search-bar";
import { MarketPicker } from "@/components/shell/market";
import { BottomNav, SideNav, TopBar, TopSearch } from "@/components/shell/nav";
import { db, schema as t } from "@/db";
import { housekeeping } from "@/lib/jobs";
import { getMarket, getViewer } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  after(housekeeping);
  const v = await getViewer(), market = await getMarket();
  const unread = v ? await db.$count(t.notifications, and(eq(t.notifications.userId, v.id), isNull(t.notifications.readAt))) : 0;
  return (
    <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-[calc(100dvh-var(--banner,0px))] flex-col border-r border-line px-3.5 py-5 md:flex">
        <Link href="/home" className="mb-8 px-2.5"><Wordmark /></Link>
        <SideNav unread={unread} signedIn={!!v} />
        <MarketPicker market={market} className="mt-3 block border-t border-line pt-3" />
      </aside>
      <div className="min-w-0">
        <TopBar>
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-5 md:px-8">
            <Link href="/home" aria-label="PriceGhost home" className="-ml-1 grid size-10 shrink-0 place-items-center md:hidden"><GhostMark size={28} className="text-accent" /></Link>
            <TopSearch><Suspense fallback={<div className="h-12" />}><SearchBar id="top-q" /></Suspense></TopSearch>
            {v && <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative grid size-11 shrink-0 place-items-center text-muted hover:text-text md:hidden"><Bell size={21} />{unread > 0 && <span className="absolute top-2 right-2.5 size-2.5 rounded-full border-2 border-ink bg-accent" />}</Link>}
            <Link href={v ? "/profile" : "/login"} aria-label={v ? "Profile" : "Sign in"} className="-mr-2 grid size-11 shrink-0 place-items-center text-muted hover:text-text md:hidden"><UserRound size={21} /></Link>
          </div>
        </TopBar>
        <main id="main" tabIndex={-1} className="mx-auto min-h-[calc(100dvh-4rem)] max-w-7xl px-5 pt-8 pb-20 outline-none md:px-8 md:pt-10">{children}</main>
        <footer className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 px-5 pb-28 text-sm text-muted md:px-8 md:pb-8">
          <MarketPicker market={market} className="-ml-2 md:hidden" />
          {[["/how-it-works", "How it works"], ["/plus", "Plus"], ["/help", "Help"], ["/privacy", "Privacy"], ["/terms", "Terms"]].map(([h, l]) => <Link key={h} href={h} className="flex min-h-11 items-center hover:text-text">{l}</Link>)}
        </footer>
      </div>
      <BottomNav />
    </div>
  );
}

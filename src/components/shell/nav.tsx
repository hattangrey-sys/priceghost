"use client";
import { Bell, Bookmark, Compass, House, ListChecks, MessageCircle, ScanLine, Tag, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const MAIN = [
  { href: "/home", label: "Home", icon: House }, { href: "/explore", label: "Explore", icon: Compass }, { href: "/scan", label: "Scan", icon: ScanLine }, { href: "/deals", label: "Deals", icon: Tag },
  { href: "/watchlist", label: "Watchlist", icon: Bookmark }, { href: "/lists", label: "Ghost Lists", icon: ListChecks }, { href: "/assistant", label: "AI assistant", icon: MessageCircle },
];
const useOn = () => { const p = usePathname(); return (h: string) => p === h || p.startsWith(`${h}/`); };

export function SideNav({ unread, signedIn }: { unread: number; signedIn: boolean }) {
  const on = useOn();
  const row = (h: string, label: string, Icon: typeof House, badge?: number) => (
    <Link key={h} href={h} aria-current={on(h) ? "page" : undefined} className={cn("relative flex min-h-11 items-center gap-3 rounded-control px-3 text-[0.9375rem] transition-colors duration-150", on(h) ? "bg-card text-text" : "text-muted hover:bg-raised hover:text-text")}>
      <Icon size={19} strokeWidth={1.75} className={on(h) ? "text-accent" : undefined} aria-hidden="true" />{label}
      {badge ? <span className="tnum ml-auto rounded-md bg-accent px-1.5 text-xs leading-5 font-medium text-on-accent"><span className="sr-only">Unread: </span>{badge > 99 ? "99+" : badge}</span> : null}
    </Link>
  );
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
      {MAIN.map((n) => row(n.href, n.label, n.icon))}
      <div className="mt-auto flex flex-col gap-1 pt-6">{signedIn && row("/notifications", "Notifications", Bell, unread)}{row(signedIn ? "/profile" : "/login", signedIn ? "Profile" : "Sign in", UserRound)}</div>
    </nav>
  );
}
/** Home has its own large search, so the bar there is only for the phone layout. */
export function TopBar({ children }: { children: React.ReactNode }) {
  return <div className={cn("sticky top-0 z-20 border-b border-line bg-ink/92 backdrop-blur-md", usePathname() === "/home" && "md:hidden")}>{children}</div>;
}
export function TopSearch({ children }: { children: React.ReactNode }) {
  const p = usePathname();
  return <div className="min-w-0 flex-1 md:max-w-xl">{p === "/home" ? <Link href="/home" className="font-display text-[1.0625rem] font-medium tracking-[-0.02em] md:hidden">PriceGhost</Link> : children}</div>;
}
export function BottomNav() {
  const on = useOn();
  const items = [MAIN[0], MAIN[1], MAIN[2], MAIN[4], { ...MAIN[6], label: "Ask" }];
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
      <div className="mx-auto grid h-16 max-w-md grid-cols-5">
        {items.map(({ href, label, icon: Icon }) => href === "/scan" ? (
          <Link key={href} href={href} aria-current={on(href) ? "page" : undefined} className="flex flex-col items-center justify-center gap-0.5 text-[0.6875rem]"><span className="grid h-8 w-12 place-items-center rounded-control bg-accent text-on-accent transition-transform active:scale-95"><Icon size={20} aria-hidden="true" /></span><span className={on(href) ? "text-text" : "text-muted"}>{label}</span></Link>
        ) : (
          <Link key={href} href={href} aria-current={on(href) ? "page" : undefined} className={cn("flex flex-col items-center justify-center gap-1 text-[0.6875rem] transition-colors", on(href) ? "text-text" : "text-muted")}><Icon size={21} strokeWidth={1.75} className={on(href) ? "text-accent" : undefined} aria-hidden="true" />{label}</Link>
        ))}
      </div>
    </nav>
  );
}

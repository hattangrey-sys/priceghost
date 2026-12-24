import Link from "next/link";
import { GhostMark, Wordmark } from "@/components/ghost/ghost";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-12"><Link href="/" className="w-fit py-2"><Wordmark /></Link><main id="main" className="m-auto w-full max-w-md py-12">{children}</main></div>
      <div aria-hidden="true" className="relative hidden overflow-hidden border-l border-line bg-raised lg:block">
        {[5, 4, 3, 2, 1].map((n) => <GhostMark key={n} size={560} className="absolute top-1/2 left-1/2 text-accent" style={{ transform: `translate(calc(-50% + ${n * 26}px), calc(-46% - ${n * 26}px))`, opacity: 0.09 / n }} />)}
        <GhostMark size={560} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[46%] text-accent" />
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { FAQ } from "@/lib/faq";
import { env } from "@/lib/env";
export const metadata: Metadata = { title: "Help" };
export default function Page() {
  return <div className="mx-auto max-w-3xl px-5 pt-14 md:px-8"><h1 className="text-5xl">Help</h1><dl className="mt-10 divide-y divide-line border-y border-line">{FAQ.map((f) => <div key={f.q} className="py-7"><dt className="font-display text-xl">{f.q}</dt><dd className="mt-2 text-soft">{f.a}</dd></div>)}</dl>
    <h2 className="mt-14 text-2xl">Still stuck?</h2><p className="mt-2 text-soft">{env.supportEmail ? <>Email <a className="link" href={`mailto:${env.supportEmail}`}>{env.supportEmail}</a>. If a price or match is wrong, include the product&apos;s link.</> : "Our support address isn't open yet."} The <Link href="/how-it-works" className="link">full method</Link> covers scoring in detail.</p></div>;
}

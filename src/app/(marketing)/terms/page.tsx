import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { PRICE } from "@/lib/plans";
export const metadata: Metadata = { title: "Terms" };
export default function Page() {
  const m = (n: number) => formatMoney(n, PRICE.currency);
  return (
    <article className="prose-pg mx-auto max-w-3xl px-5 pt-14 md:px-8">
      <h1 className="text-5xl text-text">Terms</h1>
      <p>Effective December 24, 2026. These terms are between you and {env.legalName || "PriceGhost"}.</p>
      <h2>What we do, and don&apos;t</h2>
      <p>We compare prices and give an opinion about them. We don&apos;t sell products. When you buy, your contract is with the store, which handles payment, delivery, returns and warranty.</p>
      <h2>Prices can change</h2>
      <p>We show when each price was checked. A store can change it, or refuse an order, after that. The price on the store&apos;s checkout page is the one that counts. Scores and assistant answers are guidance and can be wrong.</p>
      <h2>Your account</h2>
      <p>Use a real email address, keep your password private, and be old enough to agree to these terms where you live, or have a parent or guardian agree for you. We may close accounts that attack, overload or copy the service in bulk.</p>
      <h2>Plus</h2>
      <p>Plus costs {m(PRICE.monthly)} a month or {m(PRICE.yearly)} a year, plus tax, and renews until you cancel. Cancel any time from the Plus page and you keep it until the period you paid for ends. Consumer laws in your province may give you more rights, and these terms don&apos;t reduce them.</p>
      <h2>Commissions</h2>
      <p>Some store links pay us a commission. They are labelled, and they don&apos;t affect scores or order. See <Link href="/how-it-works#money">how we make money</Link>.</p>
      <h2>Liability</h2>
      <p>The service is provided as it is. As far as the law allows, we aren&apos;t responsible for losses that come from relying on a price, match or score that turned out to be wrong.</p>
      <h2>Changes and law</h2>
      <p>If we make a change that matters, we&apos;ll tell account holders by email before it applies. The laws of Canada and of the province where we operate apply.</p>
      {env.supportEmail && <p>Questions? Write to <a href={`mailto:${env.supportEmail}`}>{env.supportEmail}</a>.</p>}
    </article>
  );
}

import type { Metadata } from "next";
import { env } from "@/lib/env";
export const metadata: Metadata = { title: "Privacy" };
export default function Page() {
  const who = env.legalName || "PriceGhost";
  return (
    <article className="prose-pg mx-auto max-w-3xl px-5 pt-14 md:px-8">
      <h1 className="text-5xl text-text">Privacy</h1>
      <p>Effective December 24, 2026. &ldquo;We&rdquo; means {who}. The short version: we keep what the product needs, we don&apos;t sell data, and you can take it or delete it at any time.</p>
      <h2>What we keep</h2>
      <ul>
        <li><strong>Account:</strong> name, email, a scrambled password and your sign-in sessions, including IP address and browser.</li>
        <li><strong>Preferences:</strong> country, categories, preferred stores and alert settings.</li>
        <li><strong>What you save:</strong> watchlists, target prices, Ghost Lists and assistant conversations.</li>
        <li><strong>Prices you report:</strong> what you type into a price check, with the store name if you add it.</li>
        <li><strong>History, if personalization is on:</strong> products you opened and searches you ran. Searches are deleted after 180 days. Turning personalization off deletes both.</li>
        <li><strong>Plus:</strong> your plan and our payment provider&apos;s customer number. We never see your card.</li>
      </ul>
      <p>We also count events such as &ldquo;a search happened&rdquo;. Those counts carry no name, no account number and no search text. Clicks to stores are counted per store, for the same reason.</p>
      <h2>Photos</h2>
      <p>Photos you scan are sent to be recognised and then discarded. We don&apos;t store them. Barcode scanning with your camera happens on your device.</p>
      <h2>Who else sees data</h2>
      <ul>
        <li><strong>Store catalogues</strong> receive your search words or photo and your country, but not who you are.</li>
        <li><strong>Our AI provider, Anthropic,</strong> receives photos you scan and messages you send the assistant, with the prices we looked up. It can keep them for up to 30 days for safety checks.</li>
        <li><strong>Our email, payment and hosting providers</strong> receive what they need to do their job.</li>
        <li><strong>Stores you visit</strong> have their own policies. Some store links tell the store or its affiliate network that you came from us.</li>
      </ul>
      <h2>Cookies</h2>
      <p>We use cookies for signing in, remembering your country and crediting an invite. There are no advertising or tracking cookies.</p>
      <h2>Your choices</h2>
      <p>In Settings you can correct your details, clear history, download everything or delete your account. Deletion takes effect right away in our live database. Backups expire on our hosting provider&apos;s schedule.</p>
      <p>You also have rights under Canadian privacy law, including the right to complain to the Office of the Privacy Commissioner of Canada.</p>
      <h2>Contact</h2>
      <p>{env.supportEmail ? <>Write to <a href={`mailto:${env.supportEmail}`}>{env.supportEmail}</a>.</> : "Our contact address will be listed here before we open to the public."}</p>
    </article>
  );
}

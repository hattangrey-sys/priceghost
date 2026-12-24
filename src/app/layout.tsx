import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { CompareProvider, CompareTray } from "@/components/product/compare";
import { ServiceWorker } from "@/components/shell/service-worker";
import { ToastProvider } from "@/components/ui/toast";
import { env } from "@/lib/env";
import { isFixtureMode } from "@/lib/sources/registry";
import "./globals.css";

const geist = localFont({ src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", variable: "--font-geist", weight: "100 900", display: "swap" });
const funnel = localFont({ src: "../../node_modules/@fontsource-variable/funnel-display/files/funnel-display-latin-wght-normal.woff2", variable: "--font-funnel", weight: "300 800", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: { default: "PriceGhost: the best price doesn't hide", template: "%s | PriceGhost" },
  description: "Search, scan or paste a link. PriceGhost compares real store prices in Canada, checks whether the discount is honest, and tells you if it's worth buying.",
  applicationName: "PriceGhost", appleWebApp: { capable: true, title: "PriceGhost", statusBarStyle: "black-translucent" }, formatDetection: { telephone: false },
  openGraph: { siteName: "PriceGhost", type: "website", locale: "en_CA" }, twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#080a09", colorScheme: "dark", viewportFit: "cover", width: "device-width", initialScale: 1 };
// Every page depends on the visitor, their country or a live price, and carries a per-request CSP nonce.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA" className={`${geist.variable} ${funnel.variable}`}>
      <body style={isFixtureMode() ? ({ "--banner": "2.1rem" } as React.CSSProperties) : undefined}>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-70 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2.5 focus:text-on-accent">Skip to content</a>
        {isFixtureMode() && <p role="note" className="relative z-50 bg-warn px-4 py-1.5 text-center text-sm font-medium text-on-accent">Test data. These products, stores and prices are invented.</p>}
        <ToastProvider><CompareProvider>{children}<CompareTray /></CompareProvider></ToastProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}

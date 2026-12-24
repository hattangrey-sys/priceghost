import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
export default function robots(): MetadataRoute.Robots {
  // Product pages stay out of search engines: their prices expire within minutes.
  const open = ["/$", "/how-it-works", "/plus", "/help", "/privacy", "/terms"];
  // Link-preview bots may read them, or shared deal reports would have no card. The pages themselves are noindex.
  const previews = ["Twitterbot", "facebookexternalhit", "LinkedInBot", "Slackbot-LinkExpanding", "Discordbot", "WhatsApp", "TelegramBot"];
  return { rules: [{ userAgent: "*", allow: open, disallow: "/" }, { userAgent: previews, allow: [...open, "/p/"], disallow: "/" }], sitemap: `${env.appUrl}/sitemap.xml` };
}

import "server-only";
import { siteUrl } from "./site";

const bool = (v: string | undefined) => v === "1" || v === "true";

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  appUrl: siteUrl(),
  authSecret: process.env.BETTER_AUTH_SECRET ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  adminEmails: (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  isProd: process.env.NODE_ENV === "production",

  /** When set, the catalogue talks to the local fixture server and every page carries a test-data banner. */
  fixtureUrl: process.env.FIXTURE_CATALOG_URL ?? "",

  shopify: {
    enabled: process.env.SHOPIFY_CATALOG_ENABLED !== "0",
    url: process.env.SHOPIFY_CATALOG_URL ?? "https://catalog.shopify.com/api/ucp/mcp",
    token: process.env.SHOPIFY_CATALOG_TOKEN ?? "",
    profileUrl: process.env.UCP_AGENT_PROFILE_URL ?? "",
  },
  ebay: {
    clientId: process.env.EBAY_CLIENT_ID ?? "",
    clientSecret: process.env.EBAY_CLIENT_SECRET ?? "",
    campaignId: process.env.EBAY_CAMPAIGN_ID ?? "",
    baseUrl: process.env.EBAY_BASE_URL ?? "https://api.ebay.com",
  },
  upcitemdb: { key: process.env.UPCITEMDB_KEY ?? "", enabled: bool(process.env.UPCITEMDB_ENABLED) || !!process.env.UPCITEMDB_KEY },
  feedsJson: process.env.AFFILIATE_FEEDS_JSON ?? "",
  /** Coupon feeds from affiliate networks. Each needs the owner's own approved publisher account. */
  impact: { sid: process.env.IMPACT_ACCOUNT_SID ?? "", token: process.env.IMPACT_AUTH_TOKEN ?? "" },
  awin: { publisherId: process.env.AWIN_PUBLISHER_ID ?? "", token: process.env.AWIN_API_TOKEN ?? "" },
  /** Comma list of source ids that have given written permission to retain price history. */
  historyConsent: (process.env.HISTORY_CONSENT_SOURCES ?? "").split(",").map((s) => s.trim()).filter(Boolean),

  anthropic: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE),
  aiModel: process.env.PRICEGHOST_AI_MODEL ?? "claude-opus-5-6",

  supportEmail: process.env.SUPPORT_EMAIL ?? "",
  legalName: process.env.LEGAL_NAME ?? "",

  resendKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "",
  vapid: {
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "",
    privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
    subject: process.env.VAPID_SUBJECT ?? "",
  },
  stripe: {
    secret: process.env.STRIPE_SECRET_KEY ?? "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
    priceMonthly: process.env.STRIPE_PRICE_MONTHLY ?? "",
    priceYearly: process.env.STRIPE_PRICE_YEARLY ?? "",
  },
};

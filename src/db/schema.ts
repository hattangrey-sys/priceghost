import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, smallint, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull().defaultNow();

/* ───────────── Auth (Better Auth) ───────────── */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [index("session_user_idx").on(t.userId)]);
export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("account_user_idx").on(t.userId)]);
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

/* ───────────── People ───────────── */
export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  market: text("market").notNull().default("CA"),
  interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
  preferredRetailers: text("preferred_retailers").array().notNull().default(sql`'{}'::text[]`),
  includeUsed: boolean("include_used").notNull().default(false),
  emailAlerts: boolean("email_alerts").notNull().default(true),
  pushAlerts: boolean("push_alerts").notNull().default(false),
  personalize: boolean("personalize").notNull().default(true),
  onboardedAt: ts("onboarded_at"),
  referralCode: text("referral_code").notNull().unique(),
  referredBy: text("referred_by"),
  bonusTracked: integer("bonus_tracked").notNull().default(0),
  createdAt: created(),
});
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: created(),
}, (t) => [index("push_user_idx").on(t.userId)]);
export const subscriptions = pgTable("subscriptions", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id").unique(),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  status: text("status").notNull().default("none"),
  interval: text("interval"),
  currentPeriodEnd: ts("current_period_end"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  lastEventAt: ts("last_event_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/* ───────────── Catalogue ───────────── */
export type Spec = { name: string; value: string };
export type VariantOption = { name: string; label: string };

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  brand: text("brand"),
  model: text("model"),
  category: text("category"),
  description: text("description"),
  imageUrl: text("image_url"),
  specs: jsonb("specs").$type<Spec[]>().notNull().default([]),
  features: jsonb("features").$type<string[]>().notNull().default([]),
  ratingValue: real("rating_value"),
  ratingCount: integer("rating_count"),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  index("products_fts_idx").using("gin", sql`to_tsvector('simple', ${t.title} || ' ' || coalesce(${t.brand}, '') || ' ' || coalesce(${t.model}, ''))`),
  index("products_category_idx").on(t.category),
]);

/** Which outside record a product came from. One product can have several. */
export const productSources = pgTable("product_sources", {
  source: text("source").notNull(),
  externalId: text("external_id").notNull(),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  /** Set when this record was joined to one version of a product another record created. */
  variantId: uuid("variant_id").references((): AnyPgColumn => productVariants.id, { onDelete: "cascade" }),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.source, t.externalId] }), index("product_sources_product_idx").on(t.productId)]);

export const productVariants = pgTable("product_variants", {
  id: uuid("id").primaryKey().defaultRandom(),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  /** Normalised option set, e.g. "color=black|storage=256gb". "default" when no options are stated. */
  key: text("key").notNull(),
  label: text("label").notNull(),
  options: jsonb("options").$type<VariantOption[]>().notNull().default([]),
  createdAt: created(),
}, (t) => [uniqueIndex("variant_product_key_uq").on(t.productId, t.key)]);

export const productIdentifiers = pgTable("product_identifiers", {
  type: text("type").notNull(),
  value: text("value").notNull(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.type, t.value] }), index("identifier_variant_idx").on(t.variantId)]);

export const retailers = pgTable("retailers", {
  id: uuid("id").primaryKey().defaultRandom(),
  domain: text("domain").notNull().unique(),
  name: text("name").notNull(),
  createdAt: created(),
});

/** Times a store asked far less than most others for one product. Two different products and we stop trusting its prices. */
export const retailerFlags = pgTable("retailer_flags", {
  retailerId: uuid("retailer_id").notNull().references(() => retailers.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.retailerId, t.productId] })]);

export const conditionEnum = pgEnum("condition", ["new", "refurbished", "used", "unknown"]);
export const availabilityEnum = pgEnum("availability", ["in_stock", "out_of_stock", "preorder", "backorder", "unknown"]);
export const matchEnum = pgEnum("match_type", ["exact", "similar"]);

export const listings = pgTable("listings", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: text("source").notNull(),
  externalId: text("external_id").notNull(),
  market: text("market").notNull(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
  retailerId: uuid("retailer_id").notNull().references(() => retailers.id),
  title: text("title").notNull(),
  url: text("url").notNull(),
  imageUrl: text("image_url"),
  condition: conditionEnum("condition").notNull().default("unknown"),
  availability: availabilityEnum("availability").notNull().default("unknown"),
  /** Null once the source's price-retention window has lapsed. */
  price: integer("price"),
  listPrice: integer("list_price"),
  shipping: integer("shipping"),
  currency: text("currency").notNull(),
  deliveryNote: text("delivery_note"),
  sellerRating: real("seller_rating"),
  matchType: matchEnum("match_type").notNull(),
  matchConfidence: real("match_confidence").notNull(),
  verifiedAt: ts("verified_at").notNull(),
  createdAt: created(),
}, (t) => [
  uniqueIndex("listing_source_uq").on(t.source, t.externalId, t.market),
  index("listing_variant_idx").on(t.variantId, t.market),
  index("listing_verified_idx").on(t.verifiedAt),
  check("listing_price_positive", sql`${t.price} is null or ${t.price} > 0`),
  check("listing_confidence_range", sql`${t.matchConfidence} between 0 and 1`),
]);

/**
 * Ghost History. Rows are only written for sources whose policy allows retention
 * (enforced in recordObservation). Denormalised so it outlives the listing.
 */
export const priceObservations = pgTable("price_observations", {
  id: uuid("id").primaryKey().defaultRandom(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
  retailerId: uuid("retailer_id").notNull().references(() => retailers.id),
  source: text("source").notNull(),
  market: text("market").notNull(),
  condition: conditionEnum("condition").notNull(),
  price: integer("price").notNull(),
  listPrice: integer("list_price"),
  currency: text("currency").notNull(),
  inStock: boolean("in_stock").notNull(),
  observedAt: ts("observed_at").notNull().defaultNow(),
}, (t) => [
  index("obs_variant_time_idx").on(t.variantId, t.market, t.observedAt),
  check("obs_price_positive", sql`${t.price} > 0`),
]);

/** Prices shoppers told us they were looking at. First-party, never shown as verified. */
export const shopperReports = pgTable("shopper_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  market: text("market").notNull(),
  price: integer("price").notNull(),
  currency: text("currency").notNull(),
  storeName: text("store_name"),
  createdAt: created(),
}, (t) => [index("reports_variant_idx").on(t.variantId, t.createdAt), check("report_price_positive", sql`${t.price} > 0`)]);

/** Short-lived record of which products answered a query, to avoid re-asking a source within its TTL. */
export const searchCache = pgTable("search_cache", {
  key: text("key").primaryKey(),
  productIds: jsonb("product_ids").$type<string[]>().notNull(),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  expiresAt: ts("expires_at").notNull(),
}, (t) => [index("search_cache_exp_idx").on(t.expiresAt)]);

/* ───────────── Watch, alerts, lists ───────────── */
export const watchlists = pgTable("watchlists", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: created(),
}, (t) => [uniqueIndex("watchlist_user_name_uq").on(t.userId, t.name)]);

export const watchItems = pgTable("watch_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  watchlistId: uuid("watchlist_id").notNull().references(() => watchlists.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
  market: text("market").notNull(),
  currency: text("currency").notNull(),
  /** Price the person saw when they saved it, and their goal. Their own record, not catalogue data. */
  savedPrice: integer("saved_price"),
  targetPrice: integer("target_price"),
  anyDropPercent: smallint("any_drop_percent"),
  /** Highest-water state so one drop produces one alert. */
  lastNotifiedPrice: integer("last_notified_price"),
  lastCheckedAt: ts("last_checked_at"),
  lastCheckStatus: text("last_check_status"),
  createdAt: created(),
}, (t) => [
  uniqueIndex("watch_user_variant_uq").on(t.userId, t.variantId, t.market),
  index("watch_due_idx").on(t.lastCheckedAt),
  index("watch_variant_idx").on(t.variantId),
]);

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  href: text("href"),
  data: jsonb("data").$type<{ from?: number; to?: number; currency?: string }>().notNull().default({}),
  readAt: ts("read_at"),
  emailedAt: ts("emailed_at"),
  createdAt: created(),
}, (t) => [index("notif_user_idx").on(t.userId, t.createdAt)]);

export const ghostLists = pgTable("ghost_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: created(),
}, (t) => [index("ghost_list_user_idx").on(t.userId)]);
export const ghostListItems = pgTable("ghost_list_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  listId: uuid("list_id").notNull().references(() => ghostLists.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
  quantity: smallint("quantity").notNull().default(1),
  createdAt: created(),
}, (t) => [uniqueIndex("ghost_list_item_uq").on(t.listId, t.variantId), check("qty_range", sql`${t.quantity} between 1 and 99`)]);

/* ───────────── Activity ───────────── */
export const searchHistory = pgTable("search_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  query: text("query").notNull(),
  category: text("category"),
  createdAt: created(),
}, (t) => [index("search_history_user_idx").on(t.userId, t.createdAt)]);
export const productViews = pgTable("product_views", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  viewedAt: ts("viewed_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.productId] }), index("views_user_time_idx").on(t.userId, t.viewedAt)]);
export const affiliateClicks = pgTable("affiliate_clicks", {
  id: uuid("id").primaryKey().defaultRandom(),
  retailerDomain: text("retailer_domain").notNull(),
  source: text("source").notNull(),
  affiliate: boolean("affiliate").notNull(),
  createdAt: created(),
}, (t) => [index("clicks_time_idx").on(t.createdAt)]);
/** Product analytics. Deliberately carries no user id, IP or query text. */
export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  props: jsonb("props").$type<Record<string, string | number | boolean>>().notNull().default({}),
  createdAt: created(),
}, (t) => [index("events_name_time_idx").on(t.name, t.createdAt)]);
export const aiConversations = pgTable("ai_conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  createdAt: created(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("ai_conv_user_idx").on(t.userId, t.updatedAt)]);
export const aiMessages = pgTable("ai_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => aiConversations.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  text: text("text").notNull(),
  productIds: jsonb("product_ids").$type<string[]>().notNull().default([]),
  createdAt: created(),
}, (t) => [index("ai_msg_conv_idx").on(t.conversationId, t.createdAt)]);
export const waitlist = pgTable("waitlist", {
  email: text("email").primaryKey(),
  code: text("code").notNull().unique(),
  referredBy: text("referred_by"),
  createdAt: created(),
});
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: ts("reset_at").notNull(),
}, (t) => [index("rate_reset_idx").on(t.resetAt)]);
/** Better Auth sign-in throttling, shared by every server instance. */
export const rateLimit = pgTable("auth_rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});
export const jobRuns = pgTable("job_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  job: text("job").notNull(),
  ok: boolean("ok").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  durationMs: integer("duration_ms").notNull(),
  createdAt: created(),
}, (t) => [index("job_runs_time_idx").on(t.job, t.createdAt)]);

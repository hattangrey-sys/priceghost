CREATE TABLE "cart_quotes" (
	"listing_id" uuid NOT NULL,
	"region" text NOT NULL,
	"status" text NOT NULL,
	"subtotal" integer,
	"automatic" integer,
	"automatic_titles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"shipping" integer,
	"shipping_title" text,
	"detail" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_quotes_listing_id_region_pk" PRIMARY KEY("listing_id","region")
);
--> statement-breakpoint
CREATE TABLE "coupon_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"variant_id" uuid,
	"method" text NOT NULL,
	"result" text NOT NULL,
	"store_code" text,
	"store_message" text,
	"share" integer,
	"with_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"reporter" text NOT NULL,
	"worked" boolean NOT NULL,
	"day" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_restrictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"amount" integer,
	"values" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"kind" text NOT NULL,
	"official" boolean NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_ok" boolean,
	"last_detail" text
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"retailer_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"external_id" text NOT NULL,
	"market" text NOT NULL,
	"kind" text NOT NULL,
	"code" text,
	"title" text NOT NULL,
	"source_text" text NOT NULL,
	"source_url" text,
	"value_type" text NOT NULL,
	"value" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"submitted_by" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_tested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"source" text NOT NULL,
	"method" text NOT NULL,
	"ok" boolean NOT NULL,
	"detail" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"variant_id" uuid,
	"retailer_id" uuid,
	"listing_id" uuid,
	"coupon_id" uuid,
	"market" text NOT NULL,
	"reporter" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL,
	"retailer_id" uuid NOT NULL,
	"market" text NOT NULL,
	"category" text,
	"classification" text NOT NULL,
	"score" smallint NOT NULL,
	"trust_score" smallint,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text NOT NULL,
	"failures" smallint DEFAULT 0 NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "final_prices" (
	"listing_id" uuid NOT NULL,
	"region" text NOT NULL,
	"lines" jsonb NOT NULL,
	"total" integer,
	"coupon_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "final_prices_listing_id_region_pk" PRIMARY KEY("listing_id","region")
);
--> statement-breakpoint
CREATE TABLE "product_coupons" (
	"coupon_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"applies" text NOT NULL,
	"reason" text NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_coupons_coupon_id_variant_id_pk" PRIMARY KEY("coupon_id","variant_id")
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "ships_from" text;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "host" text;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "policies" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "trust" jsonb;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "trust_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "store_down_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "store_down_reason" text;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "offers_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cart_quotes" ADD CONSTRAINT "cart_quotes_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_attempts" ADD CONSTRAINT "coupon_attempts_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_attempts" ADD CONSTRAINT "coupon_attempts_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_reports" ADD CONSTRAINT "coupon_reports_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_restrictions" ADD CONSTRAINT "coupon_restrictions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_retailer_id_retailers_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."retailers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_source_id_coupon_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."coupon_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_submitted_by_user_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_checks" ADD CONSTRAINT "deal_checks_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_reports" ADD CONSTRAINT "deal_reports_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_reports" ADD CONSTRAINT "deal_reports_retailer_id_retailers_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."retailers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_reports" ADD CONSTRAINT "deal_reports_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_reports" ADD CONSTRAINT "deal_reports_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_retailer_id_retailers_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."retailers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_prices" ADD CONSTRAINT "final_prices_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_coupons" ADD CONSTRAINT "product_coupons_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_coupons" ADD CONSTRAINT "product_coupons_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quote_time_idx" ON "cart_quotes" USING btree ("checked_at");--> statement-breakpoint
CREATE INDEX "attempt_coupon_idx" ON "coupon_attempts" USING btree ("coupon_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "coupon_report_uq" ON "coupon_reports" USING btree ("coupon_id","reporter","day");--> statement-breakpoint
CREATE INDEX "restriction_coupon_idx" ON "coupon_restrictions" USING btree ("coupon_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coupon_source_uq" ON "coupons" USING btree ("source_id","retailer_id","external_id","market");--> statement-breakpoint
CREATE INDEX "coupon_retailer_idx" ON "coupons" USING btree ("retailer_id","market","status");--> statement-breakpoint
CREATE INDEX "deal_check_idx" ON "deal_checks" USING btree ("deal_id","created_at");--> statement-breakpoint
CREATE INDEX "deal_report_idx" ON "deal_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "deal_report_shop_idx" ON "deal_reports" USING btree ("retailer_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "deal_uq" ON "deals" USING btree ("variant_id","retailer_id","market");--> statement-breakpoint
CREATE INDEX "deal_status_idx" ON "deals" USING btree ("market","status","verified_at");--> statement-breakpoint
ALTER TABLE "coupon_sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupon_restrictions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupon_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "coupon_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_coupons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cart_quotes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "final_prices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deal_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deal_reports" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "finds" (
	"variant_id" uuid NOT NULL,
	"market" text NOT NULL,
	"kind" text NOT NULL,
	"department" text NOT NULL,
	"topic" text NOT NULL,
	"rank" smallint DEFAULT 0 NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finds_variant_id_market_pk" PRIMARY KEY("variant_id","market")
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"topic" text NOT NULL,
	"market" text NOT NULL,
	"department" text NOT NULL,
	"products" integer NOT NULL,
	"stores" integer NOT NULL,
	"found" smallint NOT NULL,
	"misses" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"brands" text[] DEFAULT '{}'::text[] NOT NULL,
	"rounds" integer DEFAULT 1 NOT NULL,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scans_topic_market_pk" PRIMARY KEY("topic","market")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_id" text;--> statement-breakpoint
ALTER TABLE "finds" ADD CONSTRAINT "finds_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "find_dept_idx" ON "finds" USING btree ("market","department","kind","rank");--> statement-breakpoint
CREATE INDEX "scan_dept_idx" ON "scans" USING btree ("market","department","scanned_at");--> statement-breakpoint
ALTER TABLE "finds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The twelve old categories became twenty departments. What people already picked carries over.
UPDATE "profiles" SET "interests" = (
	SELECT coalesce(array_agg(DISTINCT CASE i
		WHEN 'headphones' THEN 'electronics' WHEN 'laptops' THEN 'electronics' WHEN 'phones' THEN 'electronics' WHEN 'tvs' THEN 'electronics'
		WHEN 'monitors' THEN 'electronics' WHEN 'storage' THEN 'electronics' WHEN 'outdoors' THEN 'winter' WHEN 'toys' THEN 'baby' ELSE i END), '{}'::text[])
	FROM unnest("interests") AS i) WHERE cardinality("interests") > 0;--> statement-breakpoint
UPDATE "products" SET "category" = CASE "category"
	WHEN 'headphones' THEN 'electronics' WHEN 'laptops' THEN 'electronics' WHEN 'phones' THEN 'electronics' WHEN 'tvs' THEN 'electronics'
	WHEN 'monitors' THEN 'electronics' WHEN 'storage' THEN 'electronics' WHEN 'outdoors' THEN 'winter' WHEN 'toys' THEN 'baby' ELSE "category" END WHERE "category" IS NOT NULL;

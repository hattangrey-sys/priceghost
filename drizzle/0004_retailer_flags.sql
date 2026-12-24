CREATE TABLE "retailer_flags" (
	"retailer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retailer_flags_retailer_id_product_id_pk" PRIMARY KEY("retailer_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "retailer_flags" ADD CONSTRAINT "retailer_flags_retailer_id_retailers_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."retailers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retailer_flags" ADD CONSTRAINT "retailer_flags_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retailer_flags" ENABLE ROW LEVEL SECURITY;
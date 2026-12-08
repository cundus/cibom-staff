CREATE TYPE "public"."production_batch_status" AS ENUM('ACTIVE', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."purchase_status" AS ENUM('ACTIVE', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."raw_material_category" AS ENUM('MAIN', 'CONSUMABLE', 'PACKAGING');--> statement-breakpoint
CREATE TYPE "public"."raw_material_movement_type" AS ENUM('PURCHASE', 'PURCHASE_VOID', 'PRODUCTION_USE', 'PRODUCTION_VOID', 'ADJUSTMENT');--> statement-breakpoint
CREATE TABLE "product_recipe_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"qty_required" integer NOT NULL,
	CONSTRAINT "product_recipe_items_qty_required_positive" CHECK ("product_recipe_items"."qty_required" > 0)
);
--> statement-breakpoint
CREATE TABLE "product_recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_yield" integer DEFAULT 1 NOT NULL,
	"notes" text,
	"updated_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_recipes_batch_yield_positive" CHECK ("product_recipes"."batch_yield" > 0)
);
--> statement-breakpoint
CREATE TABLE "production_batch_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"qty_used" integer NOT NULL,
	"unit_cost_cents" integer DEFAULT 0 NOT NULL,
	"total_cost" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "production_batch_materials_qty_used_positive" CHECK ("production_batch_materials"."qty_used" > 0),
	CONSTRAINT "production_batch_materials_unit_cost_non_negative" CHECK ("production_batch_materials"."unit_cost_cents" >= 0),
	CONSTRAINT "production_batch_materials_total_cost_non_negative" CHECK ("production_batch_materials"."total_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "production_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_code" text NOT NULL,
	"product_id" uuid NOT NULL,
	"production_date" timestamp with time zone DEFAULT now() NOT NULL,
	"qty_produced" integer NOT NULL,
	"qty_rejected" integer DEFAULT 0 NOT NULL,
	"qty_remaining" integer NOT NULL,
	"total_material_cost" integer DEFAULT 0 NOT NULL,
	"unit_hpp" integer DEFAULT 0 NOT NULL,
	"note" text,
	"status" "production_batch_status" DEFAULT 'ACTIVE' NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_id" uuid,
	"void_reason" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_batches_qty_produced_positive" CHECK ("production_batches"."qty_produced" > 0),
	CONSTRAINT "production_batches_qty_rejected_non_negative" CHECK ("production_batches"."qty_rejected" >= 0),
	CONSTRAINT "production_batches_qty_remaining_valid" CHECK ("production_batches"."qty_remaining" >= 0 and "production_batches"."qty_remaining" <= "production_batches"."qty_produced"),
	CONSTRAINT "production_batches_total_material_cost_non_negative" CHECK ("production_batches"."total_material_cost" >= 0),
	CONSTRAINT "production_batches_unit_hpp_non_negative" CHECK ("production_batches"."unit_hpp" >= 0),
	CONSTRAINT "production_batches_void_consistent" CHECK (("production_batches"."status" = 'VOID') = ("production_batches"."voided_at" is not null and "production_batches"."void_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "raw_material_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"type" "raw_material_movement_type" NOT NULL,
	"qty_delta" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"unit_cost_cents" integer DEFAULT 0 NOT NULL,
	"reference_type" text,
	"reference_id" text,
	"note" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_material_movements_qty_delta_non_zero" CHECK ("raw_material_movements"."qty_delta" <> 0),
	CONSTRAINT "raw_material_movements_balance_non_negative" CHECK ("raw_material_movements"."balance_after" >= 0),
	CONSTRAINT "raw_material_movements_unit_cost_non_negative" CHECK ("raw_material_movements"."unit_cost_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "raw_material_purchase_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"purchase_qty" integer NOT NULL,
	"usage_qty" integer NOT NULL,
	"total_cost" integer NOT NULL,
	"unit_cost_cents" integer NOT NULL,
	CONSTRAINT "raw_material_purchase_items_purchase_qty_positive" CHECK ("raw_material_purchase_items"."purchase_qty" > 0),
	CONSTRAINT "raw_material_purchase_items_usage_qty_positive" CHECK ("raw_material_purchase_items"."usage_qty" > 0),
	CONSTRAINT "raw_material_purchase_items_total_cost_positive" CHECK ("raw_material_purchase_items"."total_cost" > 0),
	CONSTRAINT "raw_material_purchase_items_unit_cost_non_negative" CHECK ("raw_material_purchase_items"."unit_cost_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "raw_material_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_date" timestamp with time zone DEFAULT now() NOT NULL,
	"supplier_name" text,
	"business_unit_id" uuid,
	"payment_method" "finance_payment_method" DEFAULT 'CASH' NOT NULL,
	"total_amount" integer NOT NULL,
	"receipt_photo_key" text,
	"finance_entry_id" uuid,
	"note" text,
	"status" "purchase_status" DEFAULT 'ACTIVE' NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_id" uuid,
	"void_reason" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_material_purchases_total_amount_positive" CHECK ("raw_material_purchases"."total_amount" > 0),
	CONSTRAINT "raw_material_purchases_void_consistent" CHECK (("raw_material_purchases"."status" = 'VOID') = ("raw_material_purchases"."voided_at" is not null and "raw_material_purchases"."void_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "raw_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"category" "raw_material_category" DEFAULT 'MAIN' NOT NULL,
	"business_unit_id" uuid,
	"purchase_unit" text NOT NULL,
	"usage_unit" text NOT NULL,
	"conversion_factor" integer DEFAULT 1 NOT NULL,
	"stock_qty" integer DEFAULT 0 NOT NULL,
	"min_stock_qty" integer DEFAULT 0 NOT NULL,
	"avg_unit_cost_cents" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_materials_conversion_factor_positive" CHECK ("raw_materials"."conversion_factor" > 0),
	CONSTRAINT "raw_materials_stock_non_negative" CHECK ("raw_materials"."stock_qty" >= 0),
	CONSTRAINT "raw_materials_min_stock_non_negative" CHECK ("raw_materials"."min_stock_qty" >= 0),
	CONSTRAINT "raw_materials_avg_cost_non_negative" CHECK ("raw_materials"."avg_unit_cost_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "stock_allocation_items" ADD COLUMN "production_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "product_recipe_items" ADD CONSTRAINT "product_recipe_items_recipe_id_product_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."product_recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_recipe_items" ADD CONSTRAINT "product_recipe_items_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_recipes" ADD CONSTRAINT "product_recipes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_recipes" ADD CONSTRAINT "product_recipes_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batch_materials" ADD CONSTRAINT "production_batch_materials_batch_id_production_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."production_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batch_materials" ADD CONSTRAINT "production_batch_materials_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_voided_by_id_users_id_fk" FOREIGN KEY ("voided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_movements" ADD CONSTRAINT "raw_material_movements_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_movements" ADD CONSTRAINT "raw_material_movements_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchase_items" ADD CONSTRAINT "raw_material_purchase_items_purchase_id_raw_material_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."raw_material_purchases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchase_items" ADD CONSTRAINT "raw_material_purchase_items_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchases" ADD CONSTRAINT "raw_material_purchases_business_unit_id_business_units_id_fk" FOREIGN KEY ("business_unit_id") REFERENCES "public"."business_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchases" ADD CONSTRAINT "raw_material_purchases_finance_entry_id_finance_entries_id_fk" FOREIGN KEY ("finance_entry_id") REFERENCES "public"."finance_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchases" ADD CONSTRAINT "raw_material_purchases_voided_by_id_users_id_fk" FOREIGN KEY ("voided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_material_purchases" ADD CONSTRAINT "raw_material_purchases_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_business_unit_id_business_units_id_fk" FOREIGN KEY ("business_unit_id") REFERENCES "public"."business_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_recipe_items_recipe_idx" ON "product_recipe_items" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "product_recipe_items_material_idx" ON "product_recipe_items" USING btree ("raw_material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_recipe_items_recipe_material_unique" ON "product_recipe_items" USING btree ("recipe_id","raw_material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_recipes_product_unique" ON "product_recipes" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "production_batch_materials_batch_idx" ON "production_batch_materials" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "production_batch_materials_material_idx" ON "production_batch_materials" USING btree ("raw_material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_batches_batch_code_unique" ON "production_batches" USING btree ("batch_code");--> statement-breakpoint
CREATE INDEX "production_batches_product_idx" ON "production_batches" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "production_batches_production_date_idx" ON "production_batches" USING btree ("production_date");--> statement-breakpoint
CREATE INDEX "production_batches_status_date_idx" ON "production_batches" USING btree ("status","production_date");--> statement-breakpoint
CREATE INDEX "raw_material_movements_material_created_idx" ON "raw_material_movements" USING btree ("raw_material_id","created_at");--> statement-breakpoint
CREATE INDEX "raw_material_movements_type_idx" ON "raw_material_movements" USING btree ("type");--> statement-breakpoint
CREATE INDEX "raw_material_movements_reference_idx" ON "raw_material_movements" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE INDEX "raw_material_purchase_items_purchase_idx" ON "raw_material_purchase_items" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "raw_material_purchase_items_material_idx" ON "raw_material_purchase_items" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "raw_material_purchases_purchase_date_idx" ON "raw_material_purchases" USING btree ("purchase_date");--> statement-breakpoint
CREATE INDEX "raw_material_purchases_business_unit_idx" ON "raw_material_purchases" USING btree ("business_unit_id");--> statement-breakpoint
CREATE INDEX "raw_material_purchases_status_date_idx" ON "raw_material_purchases" USING btree ("status","purchase_date");--> statement-breakpoint
CREATE UNIQUE INDEX "raw_materials_name_unique" ON "raw_materials" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "raw_materials_business_unit_idx" ON "raw_materials" USING btree ("business_unit_id");--> statement-breakpoint
CREATE INDEX "raw_materials_category_idx" ON "raw_materials" USING btree ("category");--> statement-breakpoint
ALTER TABLE "stock_allocation_items" ADD CONSTRAINT "stock_allocation_items_production_batch_id_production_batches_id_fk" FOREIGN KEY ("production_batch_id") REFERENCES "public"."production_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_allocation_items_batch_idx" ON "stock_allocation_items" USING btree ("production_batch_id");
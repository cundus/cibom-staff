CREATE TABLE "stock_allocation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"allocation_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"unit_price" integer NOT NULL,
	"unit_hpp" integer DEFAULT 0 NOT NULL,
	"allocated_qty" integer NOT NULL,
	"reported_qty" integer,
	"approved_qty" integer,
	CONSTRAINT "stock_allocation_items_allocated_positive" CHECK ("stock_allocation_items"."allocated_qty" > 0),
	CONSTRAINT "stock_allocation_items_reported_non_negative" CHECK ("stock_allocation_items"."reported_qty" is null or "stock_allocation_items"."reported_qty" >= 0),
	CONSTRAINT "stock_allocation_items_approved_non_negative" CHECK ("stock_allocation_items"."approved_qty" is null or "stock_allocation_items"."approved_qty" >= 0),
	CONSTRAINT "stock_allocation_items_unit_price_non_negative" CHECK ("stock_allocation_items"."unit_price" >= 0),
	CONSTRAINT "stock_allocation_items_unit_hpp_non_negative" CHECK ("stock_allocation_items"."unit_hpp" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"allocation_date" text NOT NULL,
	"type" "stock_allocation_type" DEFAULT 'INITIAL' NOT NULL,
	"branch_id" uuid,
	"staff_id" uuid,
	"shift_id" uuid,
	"status" "stock_allocation_status" DEFAULT 'PENDING' NOT NULL,
	"note" text,
	"discrepancy_note" text,
	"resolve_note" text,
	"created_by_id" uuid,
	"received_by_id" uuid,
	"resolved_by_id" uuid,
	"received_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_allocations_target_required" CHECK ("stock_allocations"."branch_id" is not null or "stock_allocations"."staff_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "shift_stock" DROP CONSTRAINT "shift_stock_sold_within_opening";--> statement-breakpoint
ALTER TABLE "shift_stock" ADD COLUMN "restocked_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_stock" ADD COLUMN "waste_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "is_fallback_allocation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_allocation_items" ADD CONSTRAINT "stock_allocation_items_allocation_id_stock_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."stock_allocations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocation_items" ADD CONSTRAINT "stock_allocation_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_received_by_id_users_id_fk" FOREIGN KEY ("received_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_allocation_items_allocation_idx" ON "stock_allocation_items" USING btree ("allocation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_allocation_items_allocation_product_unique" ON "stock_allocation_items" USING btree ("allocation_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_allocations_date_status_idx" ON "stock_allocations" USING btree ("allocation_date","status");--> statement-breakpoint
CREATE INDEX "stock_allocations_staff_status_idx" ON "stock_allocations" USING btree ("staff_id","status");--> statement-breakpoint
CREATE INDEX "stock_allocations_branch_status_idx" ON "stock_allocations" USING btree ("branch_id","status");--> statement-breakpoint
CREATE INDEX "stock_allocations_shift_idx" ON "stock_allocations" USING btree ("shift_id");--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_restocked_non_negative" CHECK ("shift_stock"."restocked_qty" >= 0);--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_waste_non_negative" CHECK ("shift_stock"."waste_qty" >= 0);--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_sold_within_opening" CHECK ("shift_stock"."sold_qty" >= 0 and "shift_stock"."sold_qty" <= ("shift_stock"."opening_stock" + "shift_stock"."restocked_qty"));

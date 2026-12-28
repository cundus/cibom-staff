CREATE TABLE "restock_material_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"allocation_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"material_name" text NOT NULL,
	"sent_qty" integer NOT NULL,
	"reported_qty" integer,
	"final_qty" integer,
	"unit_cost_cents" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "restock_material_items_qty_valid" CHECK ("restock_material_items"."sent_qty" > 0 and coalesce("restock_material_items"."reported_qty", 0) >= 0 and coalesce("restock_material_items"."final_qty", 0) >= 0 and "restock_material_items"."unit_cost_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "restock_requests" DROP CONSTRAINT "restock_requests_items_not_empty";--> statement-breakpoint
ALTER TABLE "restock_requests" ADD COLUMN "materials" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "restock_material_items" ADD CONSTRAINT "restock_material_items_allocation_id_stock_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."stock_allocations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_material_items" ADD CONSTRAINT "restock_material_items_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "restock_material_items_allocation_idx" ON "restock_material_items" USING btree ("allocation_id");--> statement-breakpoint
CREATE INDEX "restock_material_items_material_idx" ON "restock_material_items" USING btree ("raw_material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "restock_material_items_allocation_material_unique" ON "restock_material_items" USING btree ("allocation_id","raw_material_id");--> statement-breakpoint
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_items_not_empty" CHECK (jsonb_array_length("restock_requests"."items") > 0 or jsonb_array_length("restock_requests"."materials") > 0);
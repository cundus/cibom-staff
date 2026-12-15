CREATE TYPE "public"."kitchen_request_status" AS ENUM('PENDING', 'SENT', 'REJECTED', 'CANCELLED', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."stock_location" AS ENUM('WAREHOUSE', 'KITCHEN');--> statement-breakpoint
ALTER TYPE "public"."raw_material_movement_type" ADD VALUE 'TRANSFER';--> statement-breakpoint
ALTER TYPE "public"."raw_material_movement_type" ADD VALUE 'TRANSFER_VOID';--> statement-breakpoint
CREATE TABLE "kitchen_request_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"requested_qty" integer NOT NULL,
	"sent_qty" integer,
	CONSTRAINT "kitchen_request_items_requested_positive" CHECK ("kitchen_request_items"."requested_qty" > 0),
	CONSTRAINT "kitchen_request_items_sent_non_negative" CHECK ("kitchen_request_items"."sent_qty" is null or "kitchen_request_items"."sent_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "kitchen_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "kitchen_request_status" DEFAULT 'PENDING' NOT NULL,
	"note" text,
	"requested_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_by_id" uuid,
	"handled_at" timestamp with time zone,
	"handle_note" text
);
--> statement-breakpoint
ALTER TABLE "raw_material_movements" ADD COLUMN "location" "stock_location" DEFAULT 'WAREHOUSE' NOT NULL;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "kitchen_stock_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_request_items" ADD CONSTRAINT "kitchen_request_items_request_id_kitchen_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."kitchen_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_request_items" ADD CONSTRAINT "kitchen_request_items_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_requests" ADD CONSTRAINT "kitchen_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_requests" ADD CONSTRAINT "kitchen_requests_handled_by_id_users_id_fk" FOREIGN KEY ("handled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_request_items_request_material_unique" ON "kitchen_request_items" USING btree ("request_id","raw_material_id");--> statement-breakpoint
CREATE INDEX "kitchen_request_items_material_idx" ON "kitchen_request_items" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "kitchen_requests_status_created_idx" ON "kitchen_requests" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_kitchen_stock_non_negative" CHECK ("raw_materials"."kitchen_stock_qty" >= 0);
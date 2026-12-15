CREATE TYPE "public"."outlet_request_status" AS ENUM('NOT_NEEDED', 'PENDING', 'SENT', 'DISCREPANCY', 'RECEIVED', 'REJECTED', 'CANCELLED', 'VOID');--> statement-breakpoint
ALTER TYPE "public"."raw_material_movement_type" ADD VALUE 'OUTLET_SEND';--> statement-breakpoint
ALTER TYPE "public"."raw_material_movement_type" ADD VALUE 'OUTLET_VOID';--> statement-breakpoint
CREATE TABLE "outlet_request_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"product_id" uuid,
	"raw_material_id" uuid,
	"requested_qty" integer NOT NULL,
	"sent_qty" integer,
	"received_qty" integer,
	"final_qty" integer,
	"unit_cost_cents" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "outlet_request_items_one_kind" CHECK (("outlet_request_items"."product_id" is null) <> ("outlet_request_items"."raw_material_id" is null)),
	CONSTRAINT "outlet_request_items_qty_valid" CHECK ("outlet_request_items"."requested_qty" > 0 and coalesce("outlet_request_items"."sent_qty", 0) >= 0 and coalesce("outlet_request_items"."received_qty", 0) >= 0 and coalesce("outlet_request_items"."final_qty", 0) >= 0 and "outlet_request_items"."unit_cost_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "outlet_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"shift_id" uuid,
	"needed_date" text NOT NULL,
	"status" "outlet_request_status" DEFAULT 'PENDING' NOT NULL,
	"note" text,
	"requested_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_by_id" uuid,
	"handled_at" timestamp with time zone,
	"handle_note" text,
	"allocation_id" uuid,
	"received_by_id" uuid,
	"received_at" timestamp with time zone,
	"receive_note" text,
	"resolved_by_id" uuid,
	"resolved_at" timestamp with time zone,
	"resolve_note" text
);
--> statement-breakpoint
ALTER TABLE "outlet_request_items" ADD CONSTRAINT "outlet_request_items_request_id_outlet_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."outlet_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_request_items" ADD CONSTRAINT "outlet_request_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_request_items" ADD CONSTRAINT "outlet_request_items_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_handled_by_id_users_id_fk" FOREIGN KEY ("handled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_allocation_id_stock_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."stock_allocations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_received_by_id_users_id_fk" FOREIGN KEY ("received_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_requests" ADD CONSTRAINT "outlet_requests_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outlet_request_items_request_product_unique" ON "outlet_request_items" USING btree ("request_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outlet_request_items_request_material_unique" ON "outlet_request_items" USING btree ("request_id","raw_material_id");--> statement-breakpoint
CREATE INDEX "outlet_request_items_product_idx" ON "outlet_request_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "outlet_request_items_material_idx" ON "outlet_request_items" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "outlet_requests_status_created_idx" ON "outlet_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "outlet_requests_branch_status_idx" ON "outlet_requests" USING btree ("branch_id","status");--> statement-breakpoint
CREATE INDEX "outlet_requests_shift_idx" ON "outlet_requests" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "outlet_requests_allocation_idx" ON "outlet_requests" USING btree ("allocation_id");
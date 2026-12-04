CREATE TABLE "restock_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"requested_by_id" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"note" text,
	"status" "restock_request_status" DEFAULT 'PENDING' NOT NULL,
	"handled_by_id" uuid,
	"handled_at" timestamp with time zone,
	"handle_note" text,
	"allocation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restock_requests_items_not_empty" CHECK (jsonb_array_length("restock_requests"."items") > 0)
);
--> statement-breakpoint
ALTER TABLE "shift_stock" DROP CONSTRAINT "shift_stock_opening_positive";--> statement-breakpoint
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_handled_by_id_users_id_fk" FOREIGN KEY ("handled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_requests" ADD CONSTRAINT "restock_requests_allocation_id_stock_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."stock_allocations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "restock_requests_shift_status_idx" ON "restock_requests" USING btree ("shift_id","status");--> statement-breakpoint
CREATE INDEX "restock_requests_status_created_idx" ON "restock_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "restock_requests_requested_by_idx" ON "restock_requests" USING btree ("requested_by_id","created_at");--> statement-breakpoint
CREATE INDEX "restock_requests_pending_idx" ON "restock_requests" USING btree ("created_at") WHERE "restock_requests"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_total_opening_positive" CHECK ("shift_stock"."opening_stock" >= 0 and ("shift_stock"."opening_stock" + "shift_stock"."restocked_qty") > 0);
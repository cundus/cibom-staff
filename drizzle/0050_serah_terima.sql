CREATE TYPE "public"."stock_handover_status" AS ENUM('PENDING', 'CONFIRMED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "stock_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handover_date" text NOT NULL,
	"branch_id" uuid NOT NULL,
	"recipient_id" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"note" text,
	"status" "stock_handover_status" DEFAULT 'PENDING' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"written_by_id" uuid,
	"written_by_recipient" boolean NOT NULL,
	"confirmed_by_id" uuid,
	"confirmed_at" timestamp with time zone,
	"dispute_note" text,
	"cancelled_by_id" uuid,
	"cancelled_at" timestamp with time zone,
	"allocation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_handovers_items_not_empty" CHECK (jsonb_array_length("stock_handovers"."items") > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_written_by_id_users_id_fk" FOREIGN KEY ("written_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_confirmed_by_id_users_id_fk" FOREIGN KEY ("confirmed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_handovers" ADD CONSTRAINT "stock_handovers_allocation_id_stock_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."stock_allocations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_handovers_date_status_idx" ON "stock_handovers" USING btree ("handover_date","status");--> statement-breakpoint
CREATE INDEX "stock_handovers_branch_idx" ON "stock_handovers" USING btree ("branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_handovers_allocation_unique" ON "stock_handovers" USING btree ("allocation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_handovers_one_waiting_per_recipient" ON "stock_handovers" USING btree ("recipient_id","handover_date") WHERE "stock_handovers"."status" = 'PENDING' and "stock_handovers"."allocation_id" is null;--> statement-breakpoint
UPDATE "role_permissions" SET "permissions" = "permissions" || '["handover:manage"]'::jsonb WHERE "role" IN ('STAFF_PRODUKSI', 'ADMIN', 'OWNER') AND NOT "permissions" ? 'handover:manage';

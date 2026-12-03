CREATE TYPE "public"."finance_entry_status" AS ENUM('ACTIVE', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."finance_entry_type" AS ENUM('INCOME', 'EXPENSE');--> statement-breakpoint
CREATE TYPE "public"."finance_payment_method" AS ENUM('CASH', 'TRANSFER', 'QRIS');--> statement-breakpoint
CREATE TABLE "finance_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_date" timestamp with time zone DEFAULT now() NOT NULL,
	"type" "finance_entry_type" NOT NULL,
	"category" text NOT NULL,
	"branch_id" uuid,
	"payment_method" "finance_payment_method" DEFAULT 'CASH' NOT NULL,
	"amount" integer NOT NULL,
	"description" text NOT NULL,
	"note" text,
	"status" "finance_entry_status" DEFAULT 'ACTIVE' NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_id" uuid,
	"void_reason" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_entries_positive_amount" CHECK ("finance_entries"."amount" > 0),
	CONSTRAINT "finance_entries_void_consistent" CHECK (("finance_entries"."status" = 'VOID') = ("finance_entries"."voided_at" is not null and "finance_entries"."void_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_voided_by_id_users_id_fk" FOREIGN KEY ("voided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finance_entries_entry_date_idx" ON "finance_entries" USING btree ("entry_date");--> statement-breakpoint
CREATE INDEX "finance_entries_type_status_date_idx" ON "finance_entries" USING btree ("type","status","entry_date");--> statement-breakpoint
CREATE INDEX "finance_entries_branch_idx" ON "finance_entries" USING btree ("branch_id");
ALTER TABLE "shift_expenses" ADD COLUMN "review_reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "review_reopened_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "review_reopen_reason" text;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "review_reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reopened_by_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reopen_reason" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_review_reopened_by_id_users_id_fk" FOREIGN KEY ("review_reopened_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_reopened_by_id_users_id_fk" FOREIGN KEY ("qris_reopened_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_reopen_consistent" CHECK ("shift_expenses"."review_reopen_count" >= 0 and ("shift_expenses"."review_reopened_at" is null) = ("shift_expenses"."review_reopen_reason" is null));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_reopen_consistent" CHECK ("transactions"."qris_reopen_count" >= 0 and ("transactions"."qris_reopened_at" is null) = ("transactions"."qris_reopen_reason" is null));
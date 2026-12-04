ALTER TABLE "transactions" ADD COLUMN "original_payment_method" "payment_method";--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_changed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_change_reason" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_change_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payment_method_changed_by_id_users_id_fk" FOREIGN KEY ("payment_method_changed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payment_method_change_count_non_negative" CHECK ("transactions"."payment_method_change_count" >= 0);
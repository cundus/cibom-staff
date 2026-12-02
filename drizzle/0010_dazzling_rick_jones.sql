ALTER TABLE "shifts" ADD COLUMN "settlement_reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settlement_reopened_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settlement_reopen_reason" text;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settlement_reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_settlement_reopened_by_id_users_id_fk" FOREIGN KEY ("settlement_reopened_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_settlement_reopen_consistent" CHECK ("shifts"."settlement_reopen_count" >= 0 and ("shifts"."settlement_reopened_at" is null) = ("shifts"."settlement_reopen_reason" is null));
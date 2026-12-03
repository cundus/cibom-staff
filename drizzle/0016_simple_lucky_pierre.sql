ALTER TABLE "shifts" ADD COLUMN "force_closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "force_closed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "force_close_reason" text;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_force_closed_by_id_users_id_fk" FOREIGN KEY ("force_closed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_force_close_consistent" CHECK (("shifts"."force_closed_at" is null) = ("shifts"."force_close_reason" is null));
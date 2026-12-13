CREATE TYPE "public"."staff_registration_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "staff_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"status" "staff_registration_status" DEFAULT 'PENDING' NOT NULL,
	"assigned_role" "user_role",
	"created_user_id" uuid,
	"reviewed_by_id" uuid,
	"reviewed_at" timestamp with time zone,
	"rejection_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_registrations" ADD CONSTRAINT "staff_registrations_created_user_id_users_id_fk" FOREIGN KEY ("created_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_registrations" ADD CONSTRAINT "staff_registrations_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_registrations_pending_email_unique" ON "staff_registrations" USING btree (lower("email")) WHERE "staff_registrations"."status" = 'PENDING';--> statement-breakpoint
CREATE UNIQUE INDEX "staff_registrations_pending_phone_unique" ON "staff_registrations" USING btree ("phone") WHERE "staff_registrations"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "staff_registrations_status_created_idx" ON "staff_registrations" USING btree ("status","created_at");
CREATE TABLE "branch_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid,
	"staff_id" uuid,
	"person_name" text,
	"is_training" boolean DEFAULT false NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text,
	"note" text,
	"is_sudden" boolean DEFAULT false NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_schedules_one_person" CHECK (num_nonnulls("branch_schedules"."staff_id", "branch_schedules"."person_name") = 1),
	CONSTRAINT "branch_schedules_dates" CHECK ("branch_schedules"."end_date" is null or "branch_schedules"."end_date" >= "branch_schedules"."start_date"),
	CONSTRAINT "branch_schedules_off_is_temporary" CHECK ("branch_schedules"."branch_id" is not null or "branch_schedules"."end_date" is not null)
);
--> statement-breakpoint
ALTER TABLE "shift_members" ADD COLUMN "is_training" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_schedules" ADD CONSTRAINT "branch_schedules_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_schedules" ADD CONSTRAINT "branch_schedules_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_schedules" ADD CONSTRAINT "branch_schedules_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_schedules_staff_idx" ON "branch_schedules" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "branch_schedules_end_date_idx" ON "branch_schedules" USING btree ("end_date");--> statement-breakpoint
UPDATE "role_permissions" SET "permissions" = "permissions" || '["schedule:manage"]'::jsonb WHERE "role" IN ('ADMIN', 'OWNER') AND NOT "permissions" ? 'schedule:manage';

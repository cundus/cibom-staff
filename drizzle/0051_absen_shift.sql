CREATE TYPE "public"."attendance_kind" AS ENUM('IN', 'OUT');--> statement-breakpoint
CREATE TABLE "shift_attendances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"kind" "attendance_kind" NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"photo_key" text,
	"photo_issue" text,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" integer,
	"location_issue" text,
	"distance_m" integer,
	"scheduled_time" text,
	"off_minutes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shift_attendances_photo_or_issue" CHECK (("shift_attendances"."photo_key" is null) <> ("shift_attendances"."photo_issue" is null)),
	CONSTRAINT "shift_attendances_location_or_issue" CHECK (("shift_attendances"."latitude" is null) = ("shift_attendances"."longitude" is null) and ("shift_attendances"."latitude" is null) <> ("shift_attendances"."location_issue" is null))
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "open_time" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "close_time" text;--> statement-breakpoint
ALTER TABLE "shift_attendances" ADD CONSTRAINT "shift_attendances_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_attendances" ADD CONSTRAINT "shift_attendances_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shift_attendances_once" ON "shift_attendances" USING btree ("shift_id","staff_id","kind");--> statement-breakpoint
CREATE INDEX "shift_attendances_staff_idx" ON "shift_attendances" USING btree ("staff_id");--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_point_complete" CHECK (("branches"."latitude" is null) = ("branches"."longitude" is null));--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_hours_complete" CHECK (("branches"."open_time" is null) = ("branches"."close_time" is null));
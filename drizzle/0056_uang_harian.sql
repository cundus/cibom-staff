CREATE TABLE "wage_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wage_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"daily_amount" integer NOT NULL,
	"monthly_amount" integer NOT NULL,
	"start_date" text NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wage_rates_not_negative" CHECK ("wage_rates"."daily_amount" >= 0 and "wage_rates"."monthly_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wage_skips" (
	"person_id" uuid NOT NULL,
	"work_date" text NOT NULL,
	"shift_id" uuid NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wage_skips_person_id_work_date_pk" PRIMARY KEY("person_id","work_date")
);
--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "wage_person_id" uuid;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "wage_date" text;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "wage_rate" integer;--> statement-breakpoint
ALTER TABLE "wage_people" ADD CONSTRAINT "wage_people_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_rates" ADD CONSTRAINT "wage_rates_person_id_wage_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."wage_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_rates" ADD CONSTRAINT "wage_rates_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_skips" ADD CONSTRAINT "wage_skips_person_id_wage_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."wage_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_skips" ADD CONSTRAINT "wage_skips_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wage_skips" ADD CONSTRAINT "wage_skips_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wage_people_user_unique" ON "wage_people" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wage_people_name_unique" ON "wage_people" USING btree (lower("name")) WHERE "wage_people"."user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "wage_rates_person_start_unique" ON "wage_rates" USING btree ("person_id","start_date");--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_wage_person_id_wage_people_id_fk" FOREIGN KEY ("wage_person_id") REFERENCES "public"."wage_people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shift_expenses_wage_once_per_day" ON "shift_expenses" USING btree ("wage_person_id","wage_date") WHERE "shift_expenses"."wage_person_id" is not null and "shift_expenses"."status" in ('PENDING', 'APPROVED');--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_wage_consistent" CHECK (("shift_expenses"."wage_person_id" is null) = ("shift_expenses"."wage_date" is null));
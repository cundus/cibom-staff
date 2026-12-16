CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"nik" text NOT NULL,
	"address" text NOT NULL,
	"birth_date" date NOT NULL,
	"gender" text NOT NULL,
	"marital_status" text NOT NULL,
	"joined_on" date NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"emergency_name" text NOT NULL,
	"emergency_relation" text NOT NULL,
	"emergency_phone" text NOT NULL,
	"bank_name" text NOT NULL,
	"bank_account_number" text NOT NULL,
	"photo_key" text NOT NULL,
	"has_account" boolean NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employees_nik_unique" ON "employees" USING btree ("nik");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_user_unique" ON "employees" USING btree ("user_id");
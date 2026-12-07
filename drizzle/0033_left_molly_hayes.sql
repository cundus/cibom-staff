CREATE TABLE "business_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_units_sort_non_negative" CHECK ("business_units"."sort_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "business_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "business_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "business_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "business_units" ADD CONSTRAINT "business_units_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_units_code_unique" ON "business_units" USING btree (lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "business_units_name_unique" ON "business_units" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "business_units_active_sort_idx" ON "business_units" USING btree ("is_active","sort_order","name");--> statement-breakpoint
INSERT INTO "business_units" ("code", "name", "sort_order")
VALUES
  ('CIMOL', 'Cimol', 0),
  ('JASUKE', 'Jasuke', 1)
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "branches"
SET "business_unit_id" = (
  SELECT "id" FROM "business_units" WHERE lower("code") = 'jasuke' LIMIT 1
)
WHERE lower("name") LIKE '%jasuke%';--> statement-breakpoint
UPDATE "branches"
SET "business_unit_id" = (
  SELECT "id" FROM "business_units" WHERE lower("code") = 'cimol' LIMIT 1
)
WHERE "business_unit_id" IS NULL;--> statement-breakpoint
ALTER TABLE "branches" ALTER COLUMN "business_unit_id" SET NOT NULL;--> statement-breakpoint
UPDATE "products"
SET "business_unit_id" = (
  SELECT "id" FROM "business_units" WHERE lower("code") = 'cimol' LIMIT 1
)
WHERE "business_unit_id" IS NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_business_unit_id_business_units_id_fk" FOREIGN KEY ("business_unit_id") REFERENCES "public"."business_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_business_unit_id_business_units_id_fk" FOREIGN KEY ("business_unit_id") REFERENCES "public"."business_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_business_unit_id_business_units_id_fk" FOREIGN KEY ("business_unit_id") REFERENCES "public"."business_units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branches_business_unit_idx" ON "branches" USING btree ("business_unit_id");--> statement-breakpoint
CREATE INDEX "finance_entries_business_unit_idx" ON "finance_entries" USING btree ("business_unit_id");--> statement-breakpoint
CREATE INDEX "products_business_unit_idx" ON "products" USING btree ("business_unit_id");

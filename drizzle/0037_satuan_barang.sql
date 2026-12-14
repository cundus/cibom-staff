CREATE TABLE "material_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "material_units" ADD CONSTRAINT "material_units_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "material_units_name_unique" ON "material_units" USING btree (lower("name"));--> statement-breakpoint
INSERT INTO "material_units" ("name") VALUES ('kg'), ('gram'), ('liter'), ('ml'), ('pcs'), ('lembar'), ('bungkus'), ('pak'), ('dus'), ('ikat'), ('tabung') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "material_units" ("name") SELECT DISTINCT unit FROM (SELECT "purchase_unit" AS unit FROM "raw_materials" UNION SELECT "usage_unit" FROM "raw_materials") AS used WHERE unit <> '' ON CONFLICT DO NOTHING;

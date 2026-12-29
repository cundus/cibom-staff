CREATE TABLE "dough_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dough_id" uuid NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dough_materials" (
	"dough_id" uuid NOT NULL,
	"raw_material_id" uuid NOT NULL,
	CONSTRAINT "dough_materials_dough_id_raw_material_id_pk" PRIMARY KEY("dough_id","raw_material_id")
);
--> statement-breakpoint
CREATE TABLE "dough_products" (
	"dough_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "dough_products_dough_id_product_id_pk" PRIMARY KEY("dough_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "doughs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "production_batches" ADD COLUMN "dough_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "dough_batches" ADD CONSTRAINT "dough_batches_dough_id_doughs_id_fk" FOREIGN KEY ("dough_id") REFERENCES "public"."doughs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dough_batches" ADD CONSTRAINT "dough_batches_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dough_materials" ADD CONSTRAINT "dough_materials_dough_id_doughs_id_fk" FOREIGN KEY ("dough_id") REFERENCES "public"."doughs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dough_materials" ADD CONSTRAINT "dough_materials_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dough_products" ADD CONSTRAINT "dough_products_dough_id_doughs_id_fk" FOREIGN KEY ("dough_id") REFERENCES "public"."doughs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dough_products" ADD CONSTRAINT "dough_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doughs" ADD CONSTRAINT "doughs_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dough_batches_dough_idx" ON "dough_batches" USING btree ("dough_id");--> statement-breakpoint
CREATE INDEX "dough_materials_material_idx" ON "dough_materials" USING btree ("raw_material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dough_products_product_unique" ON "dough_products" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "doughs_name_unique" ON "doughs" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_dough_batch_id_dough_batches_id_fk" FOREIGN KEY ("dough_batch_id") REFERENCES "public"."dough_batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_batches_dough_batch_idx" ON "production_batches" USING btree ("dough_batch_id");
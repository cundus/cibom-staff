CREATE TYPE "public"."raw_material_used_in" AS ENUM('KITCHEN', 'OUTLET', 'BOTH');--> statement-breakpoint
ALTER TYPE "public"."raw_material_category" ADD VALUE 'SEASONING';--> statement-breakpoint
ALTER TYPE "public"."raw_material_category" ADD VALUE 'OIL';--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "used_in" "raw_material_used_in" DEFAULT 'KITCHEN' NOT NULL;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "is_complete" boolean DEFAULT true NOT NULL;
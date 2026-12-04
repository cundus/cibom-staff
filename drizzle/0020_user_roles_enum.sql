ALTER TYPE "public"."user_role" RENAME VALUE 'STAFF' TO 'STAFF_PENJUALAN';
--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'STAFF_PRODUKSI';
--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'OWNER';
--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'DEVELOPER';

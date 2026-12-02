CREATE TYPE "public"."settlement_status" AS ENUM('PENDING', 'VERIFIED');--> statement-breakpoint
ALTER TABLE "shift_stock" ADD COLUMN "physical_stock" integer;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "actual_settlement" integer;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settlement_status" "settlement_status";--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settled_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "settlement_note" text;--> statement-breakpoint
-- Shift selesai lama sebelum ada alur serah-terima: anggap setoran sesuai closing_cash dan sisa fisik sesuai catatan agar histori tidak berubah.
UPDATE "shifts" SET "actual_settlement" = coalesce("closing_cash", 0), "settlement_status" = 'VERIFIED', "settled_at" = coalesce("closed_at", "opened_at"), "settlement_note" = 'Terverifikasi otomatis saat migrasi (sebelum ada alur setoran).' WHERE "status" = 'CLOSED';--> statement-breakpoint
UPDATE "shift_stock" SET "physical_stock" = greatest(0, "opening_stock" - "sold_qty") FROM "shifts" WHERE "shift_stock"."shift_id" = "shifts"."id" AND "shifts"."status" = 'CLOSED';--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_settled_by_id_users_id_fk" FOREIGN KEY ("settled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shifts_settlement_pending_idx" ON "shifts" USING btree ("closed_at") WHERE "shifts"."settlement_status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_physical_non_negative" CHECK ("shift_stock"."physical_stock" is null or "shift_stock"."physical_stock" >= 0);--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_actual_settlement_non_negative" CHECK ("shifts"."actual_settlement" is null or "shifts"."actual_settlement" >= 0);--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_settlement_status_closed_consistent" CHECK (("shifts"."status" = 'CLOSED') = ("shifts"."settlement_status" is not null));--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_settlement_verified_consistent" CHECK (("shifts"."settlement_status" = 'VERIFIED') = ("shifts"."settled_at" is not null and "shifts"."actual_settlement" is not null));
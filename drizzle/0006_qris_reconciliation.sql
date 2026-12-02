CREATE TYPE "public"."qris_status" AS ENUM('PENDING', 'VERIFIED', 'DISPUTED');--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reference" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_status" "qris_status";--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reviewed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_review_note" text;--> statement-breakpoint
-- Transaksi QRIS lama dicatat sebelum ada alur rekonsiliasi: anggap terverifikasi agar laporan historis tetap konsisten.
UPDATE "transactions" SET "qris_status" = 'VERIFIED', "qris_reviewed_at" = "created_at", "qris_review_note" = 'Terverifikasi otomatis saat migrasi (sebelum ada rekonsiliasi QRIS).' WHERE "payment_method" = 'QRIS';--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_reviewed_by_id_users_id_fk" FOREIGN KEY ("qris_reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_qris_pending_idx" ON "transactions" USING btree ("created_at") WHERE "transactions"."qris_status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_status_method_consistent" CHECK (("transactions"."payment_method" = 'QRIS') = ("transactions"."qris_status" is not null));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_ref_only_qris" CHECK ("transactions"."payment_method" = 'QRIS' or "transactions"."qris_reference" is null);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_review_consistent" CHECK (("transactions"."qris_status" is null or "transactions"."qris_status" = 'PENDING') = ("transactions"."qris_reviewed_at" is null));
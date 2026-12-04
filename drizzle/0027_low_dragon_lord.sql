ALTER TABLE "expense_categories" ADD COLUMN "require_receipt_photo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "receipt_photo_key" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "qris_photo_key" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_qris_photo_only_qris" CHECK ("transactions"."payment_method" = 'QRIS' or "transactions"."qris_photo_key" is null);
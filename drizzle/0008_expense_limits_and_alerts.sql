ALTER TABLE "expense_categories" ADD COLUMN "max_amount" integer;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "limit_reason" text;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "is_above_limit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Batas wajar awal per kategori (admin bisa mengubahnya di Data master › Kategori pengeluaran).
UPDATE "expense_categories" SET "max_amount" = 100000 WHERE lower("name") = 'bahan baku' AND "max_amount" IS NULL;--> statement-breakpoint
UPDATE "expense_categories" SET "max_amount" = 50000 WHERE lower("name") IN ('kemasan', 'transport', 'lainnya') AND "max_amount" IS NULL;--> statement-breakpoint
UPDATE "expense_categories" SET "max_amount" = 30000 WHERE lower("name") IN ('es & air', 'kebersihan') AND "max_amount" IS NULL;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_max_amount_positive" CHECK ("expense_categories"."max_amount" is null or "expense_categories"."max_amount" > 0);
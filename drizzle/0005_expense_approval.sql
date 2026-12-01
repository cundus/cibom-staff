CREATE TYPE "public"."expense_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "status" "expense_status" DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "reviewed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD COLUMN "review_note" text;--> statement-breakpoint
-- Pengeluaran lama dicatat sebelum ada alur persetujuan: anggap disetujui agar angka historis tidak berubah.
UPDATE "shift_expenses" SET "status" = 'APPROVED', "reviewed_at" = "created_at", "review_note" = 'Disetujui otomatis saat migrasi (sebelum ada persetujuan).';--> statement-breakpoint
-- Kategori awal; admin bisa mengubahnya di Data master.
INSERT INTO "expense_categories" ("name", "sort_order") VALUES ('Bahan baku', 1), ('Kemasan', 2), ('Es & air', 3), ('Transport', 4), ('Kebersihan', 5), ('Lainnya', 99);--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_name_unique" ON "expense_categories" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shift_expenses_category_idx" ON "shift_expenses" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "shift_expenses_pending_idx" ON "shift_expenses" USING btree ("created_at") WHERE "shift_expenses"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_review_consistent" CHECK (("shift_expenses"."status" = 'PENDING') = ("shift_expenses"."reviewed_at" is null));
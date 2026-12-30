-- Kategori pengeluaran baru sesuai yang benar-benar ditulis staf. Catatan lama
-- tetap memakai kategorinya. Database kosong dilewati karena diisi seed.
UPDATE "expense_categories" SET "name" = 'Uang harian', "sort_order" = 1, "updated_at" = now()
WHERE lower("name") = 'harian karyawan'
  AND NOT EXISTS (SELECT 1 FROM "expense_categories" WHERE lower("name") = 'uang harian');--> statement-breakpoint
UPDATE "expense_categories" SET "name" = 'Bensin & parkir', "sort_order" = 4, "updated_at" = now()
WHERE lower("name") = 'transport'
  AND NOT EXISTS (SELECT 1 FROM "expense_categories" WHERE lower("name") = 'bensin & parkir');--> statement-breakpoint
UPDATE "expense_categories" SET "name" = 'Kebersihan & sampah', "sort_order" = 5, "updated_at" = now()
WHERE lower("name") = 'kebersihan'
  AND NOT EXISTS (SELECT 1 FROM "expense_categories" WHERE lower("name") = 'kebersihan & sampah');--> statement-breakpoint
UPDATE "expense_categories" SET "is_active" = false, "updated_at" = now()
WHERE lower("name") IN ('operasional', 'bahan baku', 'kemasan', 'es & air');--> statement-breakpoint
INSERT INTO "expense_categories" ("name", "sort_order", "max_amount")
SELECT v."name", v."sort_order", v."max_amount"
FROM (VALUES
  ('Uang harian', 1, 200000),
  ('Bonus', 2, 50000),
  ('Gas', 3, 50000),
  ('Bensin & parkir', 4, 50000),
  ('Kebersihan & sampah', 5, 30000),
  ('Listrik, lapak & iuran', 6, 100000),
  ('Beli bahan mendadak', 7, 100000),
  ('Lainnya', 99, 50000)
) AS v("name", "sort_order", "max_amount")
WHERE EXISTS (SELECT 1 FROM "expense_categories")
ON CONFLICT DO NOTHING;

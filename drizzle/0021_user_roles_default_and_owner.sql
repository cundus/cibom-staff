ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'STAFF_PENJUALAN';
--> statement-breakpoint
UPDATE "users" SET "role" = 'OWNER' WHERE lower("username") = 'admin' AND "role" = 'ADMIN';

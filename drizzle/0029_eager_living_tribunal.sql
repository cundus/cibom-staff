ALTER TABLE "shifts" ADD COLUMN "settlement_received_date" timestamp with time zone;--> statement-breakpoint
UPDATE "shifts"
SET "settlement_received_date" = "settled_at"
WHERE "settlement_status" = 'VERIFIED'
  AND "settled_at" IS NOT NULL
  AND "settlement_received_date" IS NULL;

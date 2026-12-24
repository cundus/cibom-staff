ALTER TABLE "production_batches" ADD COLUMN "source_shift_id" uuid;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_source_shift_id_shifts_id_fk" FOREIGN KEY ("source_shift_id") REFERENCES "public"."shifts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_batches_source_shift_idx" ON "production_batches" USING btree ("source_shift_id");--> statement-breakpoint
-- Isi data lama dari penanda di catatan batch retur.
UPDATE "production_batches" AS batch
SET "source_shift_id" = shift."id"
FROM "shifts" AS shift
WHERE batch."note" LIKE '[RETUR-SHIFT:%'
	AND shift."id"::text = substring(batch."note" from '^\[RETUR-SHIFT:([^\]]+)\]');

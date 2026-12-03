ALTER TABLE "shift_expenses" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "shift_expenses_shift_idempotency_unique" ON "shift_expenses" USING btree ("shift_id","idempotency_key") WHERE "shift_expenses"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_shift_idempotency_unique" ON "transactions" USING btree ("shift_id","idempotency_key") WHERE "transactions"."idempotency_key" is not null;
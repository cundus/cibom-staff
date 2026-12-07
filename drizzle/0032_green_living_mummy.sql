CREATE TYPE "public"."payment_method_kind" AS ENUM('CASH', 'NON_CASH');--> statement-breakpoint
CREATE TABLE "payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" "payment_method_kind" DEFAULT 'NON_CASH' NOT NULL,
	"require_proof_photo" boolean DEFAULT false NOT NULL,
	"require_reference" boolean DEFAULT false NOT NULL,
	"account_info" text,
	"fee_percent_bps" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_methods_code_unique" UNIQUE("code"),
	CONSTRAINT "payment_methods_fee_bps_range" CHECK ("payment_methods"."fee_percent_bps" >= 0 and "payment_methods"."fee_percent_bps" <= 10000),
	CONSTRAINT "payment_methods_sort_non_negative" CHECK ("payment_methods"."sort_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_method_name" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_fee_bps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "payment_fee_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "payment_methods_active_sort_idx" ON "payment_methods" USING btree ("is_active","sort_order","name");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_payment_method_id_idx" ON "transactions" USING btree ("payment_method_id");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payment_fee_non_negative" CHECK ("transactions"."payment_fee_bps" >= 0 and "transactions"."payment_fee_bps" <= 10000 and "transactions"."payment_fee_amount" >= 0);--> statement-breakpoint
INSERT INTO "payment_methods" ("code", "name", "kind", "require_proof_photo", "require_reference", "account_info", "fee_percent_bps", "sort_order", "is_system", "is_active")
VALUES
  ('CASH', 'Tunai', 'CASH', false, false, null, 0, 0, true, true),
  ('QRIS', 'QRIS', 'NON_CASH', true, false, null, 0, 1, true, true)
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
UPDATE "transactions" t
SET
  "payment_method_id" = pm."id",
  "payment_method_name" = COALESCE(t."payment_method_name", pm."name")
FROM "payment_methods" pm
WHERE t."payment_method_id" IS NULL
  AND pm."code" = t."payment_method"::text;
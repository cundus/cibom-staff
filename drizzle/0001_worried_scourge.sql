CREATE TABLE "shift_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"description" text NOT NULL,
	"amount" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_expenses_positive_amount" CHECK ("shift_expenses"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "shift_expenses" ADD CONSTRAINT "shift_expenses_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shift_expenses_shift_idx" ON "shift_expenses" USING btree ("shift_id");
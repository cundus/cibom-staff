CREATE TABLE "master_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "master_request_type" NOT NULL,
	"status" "master_request_status" DEFAULT 'PENDING' NOT NULL,
	"payload" jsonb NOT NULL,
	"requested_by_id" uuid NOT NULL,
	"reviewed_by_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "master_requests_review_consistent" CHECK (("master_requests"."status" = 'PENDING') = ("master_requests"."reviewed_at" is null))
);
--> statement-breakpoint
ALTER TABLE "master_requests" ADD CONSTRAINT "master_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_requests" ADD CONSTRAINT "master_requests_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "master_requests_status_created_idx" ON "master_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "master_requests_pending_idx" ON "master_requests" USING btree ("created_at") WHERE "master_requests"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "master_requests_requested_by_created_idx" ON "master_requests" USING btree ("requested_by_id","created_at");
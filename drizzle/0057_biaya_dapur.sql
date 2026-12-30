CREATE TABLE "kitchen_cost_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cost_id" uuid NOT NULL,
	"monthly_amount" integer NOT NULL,
	"daily_amount" integer DEFAULT 0 NOT NULL,
	"work_days" integer DEFAULT 0 NOT NULL,
	"start_month" text NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kitchen_cost_rates_valid" CHECK ("kitchen_cost_rates"."monthly_amount" >= 0 and "kitchen_cost_rates"."daily_amount" >= 0 and "kitchen_cost_rates"."work_days" between 0 and 31)
);
--> statement-breakpoint
CREATE TABLE "kitchen_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kitchen_prices" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"margin" integer NOT NULL,
	"price" integer NOT NULL,
	"updated_by_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kitchen_prices_not_negative" CHECK ("kitchen_prices"."margin" >= 0 and "kitchen_prices"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "kitchen_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"daily_portions" integer,
	"production_days" integer DEFAULT 30 NOT NULL,
	CONSTRAINT "kitchen_settings_single_row" CHECK ("kitchen_settings"."id" = 1),
	CONSTRAINT "kitchen_settings_valid" CHECK (("kitchen_settings"."daily_portions" is null or "kitchen_settings"."daily_portions" > 0) and "kitchen_settings"."production_days" between 1 and 31)
);
--> statement-breakpoint
ALTER TABLE "kitchen_cost_rates" ADD CONSTRAINT "kitchen_cost_rates_cost_id_kitchen_costs_id_fk" FOREIGN KEY ("cost_id") REFERENCES "public"."kitchen_costs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_cost_rates" ADD CONSTRAINT "kitchen_cost_rates_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_prices" ADD CONSTRAINT "kitchen_prices_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_prices" ADD CONSTRAINT "kitchen_prices_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_cost_rates_cost_start_unique" ON "kitchen_cost_rates" USING btree ("cost_id","start_month");--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_costs_name_unique" ON "kitchen_costs" USING btree (lower("name"));
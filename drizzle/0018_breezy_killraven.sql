ALTER TABLE "products" ADD COLUMN "hpp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_stock" ADD COLUMN "unit_hpp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transaction_items" ADD COLUMN "unit_hpp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_hpp_non_negative" CHECK ("products"."hpp" >= 0);--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_unit_hpp_non_negative" CHECK ("shift_stock"."unit_hpp" >= 0);--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_unit_hpp_non_negative" CHECK ("transaction_items"."unit_hpp" >= 0);
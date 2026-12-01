ALTER TABLE "products" ADD CONSTRAINT "products_sell_price_non_negative" CHECK ("products"."sell_price" >= 0);--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_opening_positive" CHECK ("shift_stock"."opening_stock" > 0);--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_sold_within_opening" CHECK ("shift_stock"."sold_qty" >= 0 and "shift_stock"."sold_qty" <= "shift_stock"."opening_stock");--> statement-breakpoint
ALTER TABLE "shift_stock" ADD CONSTRAINT "shift_stock_unit_price_non_negative" CHECK ("shift_stock"."unit_price" >= 0);--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_opening_cash_non_negative" CHECK ("shifts"."opening_cash" >= 0);--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_closing_cash_non_negative" CHECK ("shifts"."closing_cash" is null or "shifts"."closing_cash" >= 0);--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_quantity_positive" CHECK ("transaction_items"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_unit_price_non_negative" CHECK ("transaction_items"."unit_price" >= 0);--> statement-breakpoint
ALTER TABLE "transaction_items" ADD CONSTRAINT "transaction_items_subtotal_consistent" CHECK ("transaction_items"."subtotal" = "transaction_items"."unit_price" * "transaction_items"."quantity");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_total_positive" CHECK ("transactions"."total" > 0);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_cash_covers_total" CHECK ("transactions"."cash_received" >= "transactions"."total");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_change_consistent" CHECK ("transactions"."change_amount" = "transactions"."cash_received" - "transactions"."total");
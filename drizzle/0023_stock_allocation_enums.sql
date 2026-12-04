CREATE TYPE "public"."stock_allocation_type" AS ENUM('INITIAL', 'RESTOCK');--> statement-breakpoint
CREATE TYPE "public"."stock_allocation_status" AS ENUM('PENDING', 'RECEIVED', 'DISCREPANCY', 'RESOLVED', 'CANCELLED');

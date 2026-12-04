CREATE TYPE "public"."master_request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."master_request_type" AS ENUM('PRODUCT', 'BRANCH');
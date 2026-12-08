ALTER TABLE "users" ADD COLUMN "store_source" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "store_product" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "store_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "store_will_renew" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "store_billing_issue" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "store_management_url" text;
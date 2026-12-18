ALTER TABLE "users" ADD COLUMN "usage_warn_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "full_pending" boolean DEFAULT false NOT NULL;
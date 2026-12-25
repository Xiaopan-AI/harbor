ALTER TABLE "access_keys" ADD COLUMN "access" text DEFAULT 'write' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trash_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trash_oldest_at" timestamp with time zone;--> statement-breakpoint
-- Existing read-only keys stay read only; existing read-and-write keys stay read and write (their deletes now go to the trash).
UPDATE "access_keys" SET "access" = 'read' WHERE "read_only";

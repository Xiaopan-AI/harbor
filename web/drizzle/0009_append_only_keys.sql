ALTER TABLE "access_keys" ADD COLUMN "access" text DEFAULT 'append' NOT NULL;--> statement-breakpoint
-- Existing read-only keys stay read only; existing read-and-write keys become append-only (no delete, no overwrite).
UPDATE "access_keys" SET "access" = 'read' WHERE "read_only";

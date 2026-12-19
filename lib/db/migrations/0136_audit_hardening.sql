-- Migration 0136: Durcissement audit (C-13 expiration codes d'invitation Quizzly,
-- C-16 outbox durable de suppression des objets Support).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "QuizzlyClassroom" ADD COLUMN IF NOT EXISTS "inviteExpiresAt" timestamp;

--> statement-breakpoint
ALTER TABLE "QuizzlyPrivateLeague" ADD COLUMN IF NOT EXISTS "inviteExpiresAt" timestamp;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "support_storage_tombstones" (
  "file_key" text PRIMARY KEY NOT NULL,
  "file_url" text,
  "source_ticket_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT NOW()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_storage_tombstones_created_at_idx"
  ON "support_storage_tombstones" ("created_at");

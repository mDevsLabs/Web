-- Migration 0097: table des événements temps réel Vibe hors du chemin de requête.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "realtime_events" (
  "id" BIGSERIAL PRIMARY KEY,
  "user_id" INTEGER NOT NULL,
  "type" TEXT NOT NULL,
  "payload" JSONB,
  "created_at" TIMESTAMPTZ DEFAULT NOW()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_realtime_user" ON "realtime_events" ("user_id", "id");

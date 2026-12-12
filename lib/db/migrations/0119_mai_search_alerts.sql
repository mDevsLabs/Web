-- Migration 0119 : alertes de veille sauvegardées pour mAI Search.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mai_search_alerts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "query" text NOT NULL,
  "sources" jsonb DEFAULT '["web","news"]'::jsonb NOT NULL,
  "lang" varchar(16) DEFAULT 'fr' NOT NULL,
  "result_count" integer DEFAULT 10 NOT NULL,
  "frequency" varchar(16) DEFAULT 'daily' NOT NULL,
  "timezone" varchar(64) DEFAULT 'Europe/Paris' NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "last_run_at" timestamp,
  "next_run_at" timestamp NOT NULL,
  "last_digest_hashes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "last_digest_preview" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "pause_reason" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mai_search_alerts_user_id_idx"
  ON "mai_search_alerts" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mai_search_alerts_next_run_enabled_idx"
  ON "mai_search_alerts" ("next_run_at")
  WHERE "enabled" = true;

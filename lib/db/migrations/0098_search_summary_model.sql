-- Migration 0098: modèle de résumé par défaut pour mAI Search sur user_preferences.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "searchSummaryModel" text;

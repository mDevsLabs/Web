-- Migration 0129 : préférences compte Quizzly (ton du Coach, objectif quotidien, animations, rappels, ligues).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "QuizzlyProfile"
  ADD COLUMN IF NOT EXISTS "preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;

--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE c.conname = 'QuizzlyProfile_preferences_object_check'
      AND t.relname = 'QuizzlyProfile'
      AND n.nspname = current_schema()
  ) THEN
    ALTER TABLE "QuizzlyProfile"
      ADD CONSTRAINT "QuizzlyProfile_preferences_object_check"
      CHECK (jsonb_typeof("preferences") = 'object');
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

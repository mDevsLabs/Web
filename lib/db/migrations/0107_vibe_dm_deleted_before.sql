-- Migration 0107: horodatage de suppression par participant (DM 1-1).
-- Idempotente : sûre à rejouer, même si dm_conv_meta n'est pas encore créée.

--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'dm_conv_meta'
  ) THEN
    ALTER TABLE "dm_conv_meta" ADD COLUMN IF NOT EXISTS "deleted_before" TIMESTAMPTZ;
  END IF;
END $$;

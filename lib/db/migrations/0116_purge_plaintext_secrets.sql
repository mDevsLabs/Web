-- Migration 0116: purge des secrets hérités en clair en base.
--
-- Additive et idempotente (aucun DROP COLUMN) :
--  1. Supprime les anciens OTP en clair (tout format hors empreinte HMAC 64 hex)
--     et les OTP expirés dans `verification_codes`.
--  2. Purge les jetons expirés dans `token_blacklist`.
--  3. Efface les anciennes valeurs `api_key` en clair dans les tables média
--     (`mprojects_speech_generations`, `mprojects_image_generations`,
--     `mprojects_image_tasks`).

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'verification_codes')) IS NOT NULL THEN
    DELETE FROM "verification_codes"
    WHERE "code" !~ '^[a-f0-9]{64}$'
       OR "expires_at" < NOW();
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'token_blacklist')) IS NOT NULL THEN
    DELETE FROM "token_blacklist"
    WHERE "expires_at" < NOW()
       OR "revoked_at" < NOW() - interval '14 days';
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_speech_generations')) IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'mprojects_speech_generations'
         AND column_name = 'api_key'
     ) THEN
    UPDATE "mprojects_speech_generations"
    SET "api_key" = NULL
    WHERE "api_key" IS NOT NULL;
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_image_generations')) IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'mprojects_image_generations'
         AND column_name = 'api_key'
     ) THEN
    UPDATE "mprojects_image_generations"
    SET "api_key" = NULL
    WHERE "api_key" IS NOT NULL;
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_image_tasks')) IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'mprojects_image_tasks'
         AND column_name = 'api_key'
     ) THEN
    UPDATE "mprojects_image_tasks"
    SET "api_key" = NULL
    WHERE "api_key" IS NOT NULL;
  END IF;
END $$;

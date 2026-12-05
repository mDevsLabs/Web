-- Migration 0096: index de lecture pour économiser les CU-hours Neon.
-- Deux objectifs :
--   1. `WakiesNotification.createdAt` n'était pas indexé : la découverte des
--      destinataires en attente (tick notifications) filtre sur createdAt sur
--      30 jours et paie un seq scan à chaque passage.
--   2. La recherche Wakies filtre `parts::text ILIKE '%…%'` (jsonb/json) :
--      non indexable en l'état, donc seq scan sur toute la table. Un index GIN
--      trigramme sur l'expression `parts::text` rend la recherche indexable.
-- Idempotente et défensive : chaque étape est un bloc DO qui avale l'erreur
-- (extension indisponible, expression non immutable, index déjà présent) pour
-- ne jamais faire échouer la transaction de migration.

--> statement-breakpoint
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN NULL;
END
$$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('"WakiesNotification"') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS "WakiesNotification_createdAt_idx"
      ON "WakiesNotification" ("createdAt");
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END
$$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('"WakiesMessage"') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS "WakiesMessage_parts_trgm_idx"'
      || ' ON "WakiesMessage" USING gin ((parts::text) gin_trgm_ops)';
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END
$$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('"Message_v2"') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS "Message_v2_parts_trgm_idx"'
      || ' ON "Message_v2" USING gin ((parts::text) gin_trgm_ops)';
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END
$$;
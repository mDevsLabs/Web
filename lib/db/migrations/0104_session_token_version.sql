-- Migration 0104 : version de session du compte et empreinte d'appareil.
--
-- `users.token_version` est incrémenté à chaque changement de mot de passe,
-- blocage, déconnexion globale ou suppression de compte. Le JWT embarque la
-- valeur (`ver`) : un jeton émis avant l'incrément ne vaut plus rien, sans
-- attendre son expiration.
--
-- `connected_devices.token_hash` / `token_jti` remplacent la conservation du
-- JWT complet en clair : la base ne doit plus jamais permettre de rejouer une
-- session, even après une fuite. Les colonnes sont ajoutées, jamais retirées
-- (migrations additives).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('public."users"') IS NOT NULL THEN
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "token_version" integer DEFAULT 0 NOT NULL;
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('public."connected_devices"') IS NOT NULL THEN
    ALTER TABLE "connected_devices" ADD COLUMN IF NOT EXISTS "token_hash" text;
    ALTER TABLE "connected_devices" ADD COLUMN IF NOT EXISTS "token_jti" text;
    CREATE INDEX IF NOT EXISTS "connected_devices_token_hash_idx" ON "connected_devices" ("token_hash");
    CREATE INDEX IF NOT EXISTS "connected_devices_token_jti_idx" ON "connected_devices" ("token_jti");
  END IF;
END $$;

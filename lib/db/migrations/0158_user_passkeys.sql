-- Migration 0158: Système de clés d'accès WebAuthn (Passkeys) pour la
-- vérification de connexion et sa gestion dans Paramètres > Mon Profil.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_passkey_settings" (
  "user_id" text PRIMARY KEY NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_passkeys" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL,
  "credential_id" text NOT NULL,
  "public_key" text NOT NULL,
  "algorithm" integer NOT NULL,
  "counter" bigint NOT NULL DEFAULT 0,
  "name" varchar(80) NOT NULL,
  "transports" text[] NOT NULL DEFAULT '{}'::text[],
  "device_type" varchar(32) NOT NULL DEFAULT 'singleDevice',
  "backed_up" boolean NOT NULL DEFAULT false,
  "aaguid" varchar(64),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_used_at" timestamptz
);

--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "user_passkeys"
    ADD CONSTRAINT "user_passkeys_device_type_check"
    CHECK ("device_type" IN ('singleDevice', 'multiDevice'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_passkeys_credential_id_key"
  ON "user_passkeys" ("credential_id");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_passkeys_user_id_idx"
  ON "user_passkeys" ("user_id");

-- Migration 0148: Table des identités OAuth de connexion (Google, GitHub,
-- Discord, Notion, Vercel), strictement séparée des connecteurs plugins.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_oauth_accounts" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL,
  "provider" varchar(24) NOT NULL,
  "provider_account_id" text NOT NULL,
  "provider_email" text,
  "provider_label" text,
  "email_verified" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_used_at" timestamptz
);

--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "user_oauth_accounts"
    ADD CONSTRAINT "user_oauth_accounts_provider_check"
    CHECK ("provider" IN ('google', 'github', 'discord', 'notion', 'vercel'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_oauth_accounts_provider_account_key"
  ON "user_oauth_accounts" ("provider", "provider_account_id");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_oauth_accounts_user_provider_key"
  ON "user_oauth_accounts" ("user_id", "provider");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_oauth_accounts_user_id_idx"
  ON "user_oauth_accounts" ("user_id");

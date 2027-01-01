-- Migration 0162 : compteurs dédiés (images, transcription), files de
-- réconciliation quota/forfait et tables centrales manquantes sur base vierge.
--
-- Additive et idempotente : aucune suppression de table, colonne ni donnée.
--
-- Note d'identité canonique (Q5) :
--   En production et dans le backend Vibe, `users.id` et `weekly_usage.user_id`
--   sont historiquement de type `integer`. L'ancien DDL de réparation
--   (`lib/db/queries/repair-ddl/drift-and-auth.ts`) déclare `users.id` en
--   `uuid` ; aucun type existant n'est migré ici afin d'éviter toute perte ou
--   réécriture destructive. Les nouvelles tables créées ci-dessous utilisent
--   `user_id text` (sauf `weekly_usage.user_id integer` pour compatibilité avec
--   le code de débit `::int` et Vibe).

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mai_daily_image_usage" (
  "user_id" text NOT NULL,
  "usage_date" date NOT NULL,
  "images_used" integer NOT NULL DEFAULT 0,
  "credit_bonus" integer NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "usage_date")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mai_daily_image_usage_date_idx"
  ON "mai_daily_image_usage" ("usage_date");

--> statement-breakpoint
ALTER TABLE IF EXISTS "mprojects_image_generations"
  ADD COLUMN IF NOT EXISTS "quota_date" date;

--> statement-breakpoint
ALTER TABLE IF EXISTS "mprojects_image_generations"
  ADD COLUMN IF NOT EXISTS "heartbeat_at" timestamp with time zone;

--> statement-breakpoint
-- Backfill idempotent du jour UTC courant depuis l'historique existant afin que
-- le déploiement n'offre aucun reset de quota image le jour J.
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_image_generations')) IS NOT NULL THEN
    INSERT INTO "mai_daily_image_usage" ("user_id", "usage_date", "images_used", "updated_at")
    SELECT
      "user_id",
      date_trunc('day', now() AT TIME ZONE 'UTC')::date,
      COUNT(*)::int,
      now()
    FROM "mprojects_image_generations"
    WHERE "created_at" >= date_trunc('day', now() AT TIME ZONE 'UTC')
      AND "status" IN ('completed', 'pending', 'confirming')
    GROUP BY "user_id"
    ON CONFLICT ("user_id", "usage_date")
    DO UPDATE SET
      "images_used" = GREATEST("mai_daily_image_usage"."images_used", EXCLUDED."images_used"),
      "updated_at" = now();
  END IF;
END $$;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_transcription_usage" (
  "user_id" text NOT NULL,
  "usage_date" date NOT NULL,
  "seconds_used" integer NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "usage_date")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daily_transcription_usage_date_idx"
  ON "daily_transcription_usage" ("usage_date");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quota_reconciliation_queue" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "idempotency_key" text NOT NULL UNIQUE,
  "user_id" text NOT NULL,
  "week_start" date NOT NULL,
  "input_tokens" bigint NOT NULL DEFAULT 0,
  "output_tokens" bigint NOT NULL DEFAULT 0,
  "reasoning_tokens" bigint NOT NULL DEFAULT 0,
  "total_tokens" bigint NOT NULL DEFAULT 0,
  "reserved_tokens" bigint NOT NULL DEFAULT 0,
  "model" text,
  "chat_id" uuid,
  "chat_mode" varchar(16),
  "chat_project_id" uuid,
  "is_ghost_mode" boolean NOT NULL DEFAULT false,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "status" text NOT NULL DEFAULT 'pending',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quota_reconciliation_queue_status_idx"
  ON "quota_reconciliation_queue" ("status", "created_at");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tier_change_outbox" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "target_tier" varchar(20) NOT NULL,
  "action" text NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "status" text NOT NULL DEFAULT 'pending',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tier_change_outbox_status_idx"
  ON "tier_change_outbox" ("status", "created_at");

--> statement-breakpoint
-- Tables centrales quota / stockage / codes créées seulement si absentes
-- (BUG-14) afin qu'une base vierge migrée depuis ce dépôt soit fonctionnelle.
CREATE TABLE IF NOT EXISTS "weekly_usage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" integer NOT NULL,
  "week_start" date NOT NULL,
  "tokens_used" bigint NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "weekly_usage_user_id_week_start_key" UNIQUE ("user_id", "week_start")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "weekly_usage_user_week_idx"
  ON "weekly_usage" ("user_id", "week_start");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cloud_storage_usage" (
  "user_id" text PRIMARY KEY NOT NULL,
  "bytes_used" bigint NOT NULL DEFAULT 0,
  "files_count" integer NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cloud_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "filename" text NOT NULL,
  "original_name" text NOT NULL,
  "r2_key" text NOT NULL,
  "url" text NOT NULL,
  "size_bytes" bigint NOT NULL DEFAULT 0,
  "mime_type" text NOT NULL DEFAULT 'application/octet-stream',
  "uploaded_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cloud_files_user_id_idx"
  ON "cloud_files" ("user_id", "uploaded_at" DESC);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscription_codes" (
  "id" serial PRIMARY KEY NOT NULL,
  "code" varchar(50) UNIQUE NOT NULL,
  "tier" varchar(20) NOT NULL CHECK ("tier" IN ('Plus', 'Pro', 'Max')),
  "max_uses" integer NOT NULL DEFAULT 1,
  "uses_count" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscription_code_redemptions" (
  "id" serial PRIMARY KEY NOT NULL,
  "code_id" integer REFERENCES "subscription_codes"("id") ON DELETE CASCADE,
  "user_id" varchar(100) NOT NULL,
  "redeemed_at" timestamp with time zone NOT NULL DEFAULT now(),
  "code_label" varchar(50),
  CONSTRAINT "uq_user_code" UNIQUE ("code_id", "user_id")
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_redemption_code_label_user"
  ON "subscription_code_redemptions" ("code_label", "user_id")
  WHERE "code_id" IS NULL AND "code_label" IS NOT NULL;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_quota_boosts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "quota_type" varchar(20) NOT NULL,
  "boost_amount" bigint NOT NULL DEFAULT 0,
  "reason" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "starts_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_quota_boosts_lookup_idx"
  ON "user_quota_boosts" ("user_id", "quota_type", "is_active", "expires_at");

-- Migration 0165: fournisseurs API compatibles OpenAI et modèles temporaires / promotionnels.
-- Isolés de `openrouter_models` afin que `sync_openrouter_models` n'interfère jamais avec eux.
-- Idempotente et additive : sûre à rejouer et indépendante de search_path.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "PromoApiProvider" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" varchar(64) NOT NULL,
  "name" varchar(120) NOT NULL,
  "baseUrl" text NOT NULL,
  "authMode" varchar(16) DEFAULT 'encrypted' NOT NULL,
  "apiKeyEncrypted" text,
  "apiKeyEnvVar" varchar(80),
  "extraHeaders" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "defaultProviderLabel" varchar(80),
  "isActive" boolean DEFAULT true NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "PromoApiProvider_authMode_check" CHECK ("authMode" IN ('encrypted', 'env', 'none'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "PromoApiProvider_slug_key"
  ON "PromoApiProvider" ("slug");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "PromoModel" (
  "id" varchar(160) PRIMARY KEY NOT NULL,
  "providerId" uuid NOT NULL,
  "upstreamModelId" varchar(200) NOT NULL,
  "name" varchar(160) NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "labProvider" varchar(80) DEFAULT 'promo' NOT NULL,
  "badgeLabel" varchar(40) DEFAULT 'Promo' NOT NULL,
  "minTier" varchar(16) DEFAULT 'free' NOT NULL,
  "maxContext" integer DEFAULT 128000 NOT NULL,
  "maxOutput" integer DEFAULT 16384 NOT NULL,
  "architecture" jsonb DEFAULT '{"input_modalities":["text"],"output_modalities":["text"],"modality":"text->text"}'::jsonb NOT NULL,
  "supportedParameters" jsonb DEFAULT '["temperature","top_p","max_tokens","stream","stop"]'::jsonb NOT NULL,
  "reasoning" jsonb,
  "startsAt" timestamp with time zone DEFAULT now() NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "isActive" boolean DEFAULT true NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "PromoModel_minTier_check" CHECK ("minTier" IN ('free', 'plus', 'pro', 'max')),
  CONSTRAINT "PromoModel_limits_check" CHECK ("maxContext" > 0 AND "maxOutput" > 0),
  CONSTRAINT "PromoModel_window_check" CHECK ("expiresAt" > "startsAt")
);

--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE "PromoModel"
    ADD CONSTRAINT "PromoModel_providerId_fkey"
    FOREIGN KEY ("providerId") REFERENCES "PromoApiProvider"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "PromoModel_providerId_idx"
  ON "PromoModel" ("providerId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "PromoModel_window_idx"
  ON "PromoModel" ("isActive", "startsAt", "expiresAt");

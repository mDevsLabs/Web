-- Migration 0144: Socle Connecteurs Plugins (OAuth/GitHub App, index plein texte tsvector+GIN,
-- sync incrémentale, opt-in écritures May par connecteur, déduplication des alertes, effets audit).
-- Idempotente : sûre à rejouer. Additive : aucune suppression de colonne ou de table.
-- Identité canonique : userId text (users.id), aucune FK vers l'ancienne table User (uuid).

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "authKind" varchar(24) NOT NULL DEFAULT 'token';

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "installationId" text;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "grantedScopeMeta" jsonb NOT NULL DEFAULT '{}'::jsonb;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "enabledServices" jsonb NOT NULL DEFAULT '[]'::jsonb;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "syncCursor" jsonb NOT NULL DEFAULT '{}'::jsonb;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "lastSyncAt" timestamptz;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "lastSyncError" text;

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "needsReconnect" boolean NOT NULL DEFAULT false;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IntegrationConnection_installationId_idx"
  ON "IntegrationConnection" ("installationId")
  WHERE "installationId" IS NOT NULL;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ConnectorIndexItem" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "provider" varchar(32) NOT NULL,
  "service" varchar(32) NOT NULL,
  "externalId" text NOT NULL,
  "itemType" varchar(32) NOT NULL,
  "title" text NOT NULL,
  "excerpt" text NOT NULL DEFAULT '',
  "url" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "contentHash" varchar(64) NOT NULL,
  "byteSize" integer NOT NULL DEFAULT 0,
  "sourceUpdatedAt" timestamptz,
  "indexedAt" timestamptz NOT NULL DEFAULT now(),
  "searchVector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('french', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('french', coalesce("excerpt", '')), 'B')
  ) STORED
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ConnectorIndexItem_user_provider_service_ext_key"
  ON "ConnectorIndexItem" ("userId", "provider", "service", "externalId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ConnectorIndexItem_userId_provider_service_idx"
  ON "ConnectorIndexItem" ("userId", "provider", "service");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ConnectorIndexItem_searchVector_gin_idx"
  ON "ConnectorIndexItem" USING gin ("searchVector");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ConnectorSyncState" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "provider" varchar(32) NOT NULL,
  "service" varchar(32) NOT NULL,
  "status" varchar(24) NOT NULL DEFAULT 'idle',
  "cursor" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "itemCount" integer NOT NULL DEFAULT 0,
  "bytesUsed" integer NOT NULL DEFAULT 0,
  "lastRunAt" timestamptz,
  "nextAllowedSyncAt" timestamptz,
  "lastError" text,
  "rateLimitedUntil" timestamptz,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ConnectorSyncState_user_provider_service_key"
  ON "ConnectorSyncState" ("userId", "provider", "service");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ConnectorSyncState_nextSync_idx"
  ON "ConnectorSyncState" ("nextAllowedSyncAt")
  WHERE "nextAllowedSyncAt" IS NOT NULL;

--> statement-breakpoint
ALTER TABLE "MaySettings"
  ADD COLUMN IF NOT EXISTS "connectorWriteCategories" jsonb NOT NULL DEFAULT '{}'::jsonb;

--> statement-breakpoint
ALTER TABLE "MaySettings"
  ADD COLUMN IF NOT EXISTS "connectorAlertPrefs" jsonb NOT NULL DEFAULT '{}'::jsonb;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayAlertDedupe" (
  "userId" text NOT NULL,
  "provider" varchar(32) NOT NULL,
  "alertType" varchar(48) NOT NULL,
  "externalKey" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "MayAlertDedupe_pkey" PRIMARY KEY ("userId", "provider", "alertType", "externalKey")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayAlertDedupe_createdAt_idx"
  ON "MayAlertDedupe" ("createdAt");

--> statement-breakpoint
ALTER TABLE "ToolExecution"
  ADD COLUMN IF NOT EXISTS "effects" jsonb;

-- Migration 0147: Multi-comptes nommables pour tous les plugins (connecteurs
-- officiels et plugins OAuth personnels) + compaction persistée du contexte
-- (Chat, Agent, Plan) et préférences d'auto-compaction.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ADD COLUMN IF NOT EXISTS "displayAlias" text;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IntegrationConnection_userId_provider_primary_idx"
  ON "IntegrationConnection" ("userId", "provider", "isPrimary");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "UserPluginAccount" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "pluginId" uuid NOT NULL REFERENCES "UserPlugin"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "providerAccountId" text NOT NULL,
  "accountLabel" text,
  "accountEmail" text,
  "displayAlias" text,
  "accessTokenEncrypted" text NOT NULL,
  "refreshTokenEncrypted" text,
  "expiresAt" timestamptz,
  "scopes" text NOT NULL DEFAULT '',
  "isPrimary" boolean NOT NULL DEFAULT false,
  "revokedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "UserPluginAccount_pluginId_providerAccountId_key"
  ON "UserPluginAccount" ("pluginId", "providerAccountId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "UserPluginAccount_userId_pluginId_idx"
  ON "UserPluginAccount" ("userId", "pluginId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ChatContextSummary" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "summary" text NOT NULL DEFAULT '',
  "lastMessageId" uuid,
  "lastMessageAt" timestamptz,
  "compactedCount" integer NOT NULL DEFAULT 0,
  "compactedTokens" integer NOT NULL DEFAULT 0,
  "recalcStatus" varchar(16) NOT NULL DEFAULT 'clean',
  "version" integer NOT NULL DEFAULT 1,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ChatContextSummary_chatId_key"
  ON "ChatContextSummary" ("chatId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ChatContextSummary_userId_idx"
  ON "ChatContextSummary" ("userId");

--> statement-breakpoint
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "autoCompactEnabled" boolean NOT NULL DEFAULT true;

--> statement-breakpoint
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "autoCompactThresholdPct" integer NOT NULL DEFAULT 80;

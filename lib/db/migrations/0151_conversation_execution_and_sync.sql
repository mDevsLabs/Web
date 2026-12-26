-- Migration 0151 : Lieu d'exécution figé par conversation (Cloud vs Appareil + dossier),
-- artefacts synchronisés bornés avec rétention 90 j et tombstones de suppression (CLI-D7, D14, D38, D39).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "executionTarget" varchar(16) DEFAULT 'cloud' NOT NULL;
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "executionDeviceId" uuid;
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "executionDirectory" text;
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "executionRootId" uuid;
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "cliSessionId" text;
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "syncSeq" integer DEFAULT 0 NOT NULL;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Chat_userId_executionDeviceId_idx" ON "Chat" ("userId", "executionDeviceId");
CREATE INDEX IF NOT EXISTS "Chat_userId_cliSessionId_idx" ON "Chat" ("userId", "cliSessionId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SyncedRunArtifact" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "runId" uuid,
  "deviceId" uuid,
  "clientEventId" varchar(128) NOT NULL,
  "seq" integer DEFAULT 0 NOT NULL,
  "kind" varchar(24) NOT NULL,
  "title" text DEFAULT '' NOT NULL,
  "diffText" text,
  "commandOutput" text,
  "truncated" boolean DEFAULT false NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "purgedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SyncedRunArtifact_chatId_clientEventId_key" ON "SyncedRunArtifact" ("chatId", "clientEventId");
CREATE INDEX IF NOT EXISTS "SyncedRunArtifact_chatId_seq_idx" ON "SyncedRunArtifact" ("chatId", "seq");
CREATE INDEX IF NOT EXISTS "SyncedRunArtifact_expiresAt_idx" ON "SyncedRunArtifact" ("expiresAt");
CREATE INDEX IF NOT EXISTS "SyncedRunArtifact_userId_idx" ON "SyncedRunArtifact" ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliSyncTombstone" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL,
  "cliSessionId" text,
  "originSurface" varchar(16) DEFAULT 'web' NOT NULL,
  "deletedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CliSyncTombstone_userId_chatId_key" ON "CliSyncTombstone" ("userId", "chatId");
CREATE INDEX IF NOT EXISTS "CliSyncTombstone_userId_deletedAt_idx" ON "CliSyncTombstone" ("userId", "deletedAt");

-- Migration 0134 : mAI 1.0.0 — Ordinateur cloud de May
-- Tables dédiées : espaces 1 Go, fichiers J+7, sessions isolées, file équitable,
-- journal 7 jours en lecture seule et suivi des incidents VM Instabox.
-- Idempotente : sûre à rejouer sur une base déjà migrée, sans perte de données.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerWorkspace" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'active',
  "usedBytes" bigint NOT NULL DEFAULT 0,
  "quotaBytes" bigint NOT NULL DEFAULT 1073741824,
  "recentUsageSeconds" integer NOT NULL DEFAULT 0,
  "abusePenaltyLevel" integer NOT NULL DEFAULT 0,
  "abuseCooldownUntil" timestamptz,
  "lastActivityAt" timestamptz,
  "evictedAt" timestamptz,
  "erasedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayComputerWorkspace_userId_key"
  ON "MayComputerWorkspace" USING btree ("userId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerWorkspace_status_lastActivityAt_idx"
  ON "MayComputerWorkspace" USING btree ("status", "lastActivityAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerFile" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "workspaceId" uuid NOT NULL REFERENCES "MayComputerWorkspace"("id") ON DELETE CASCADE,
  "path" text NOT NULL,
  "sizeBytes" bigint NOT NULL DEFAULT 0,
  "mimeType" varchar(160) NOT NULL DEFAULT 'application/octet-stream',
  "origin" varchar(24) NOT NULL,
  "scanStatus" varchar(20) NOT NULL DEFAULT 'pending',
  "scanDetail" text,
  "warningSentAt" timestamptz,
  "expiresAt" timestamptz NOT NULL,
  "deletedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayComputerFile_workspaceId_path_key"
  ON "MayComputerFile" USING btree ("workspaceId", "path");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerFile_userId_path_idx"
  ON "MayComputerFile" USING btree ("userId", "path");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerFile_expiresAt_deletedAt_idx"
  ON "MayComputerFile" USING btree ("expiresAt", "deletedAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerSession" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "runId" uuid,
  "status" varchar(20) NOT NULL DEFAULT 'queued',
  "containerName" varchar(120),
  "startedAt" timestamptz,
  "lastActivityAt" timestamptz NOT NULL DEFAULT now(),
  "endedAt" timestamptz,
  "endReason" varchar(64),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerSession_userId_status_idx"
  ON "MayComputerSession" USING btree ("userId", "status");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerSession_status_lastActivityAt_idx"
  ON "MayComputerSession" USING btree ("status", "lastActivityAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerQueueEntry" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "sessionId" uuid NOT NULL REFERENCES "MayComputerSession"("id") ON DELETE CASCADE,
  "runId" uuid,
  "fairnessScore" double precision NOT NULL DEFAULT 0,
  "recentUsageSeconds" integer NOT NULL DEFAULT 0,
  "computedPosition" integer NOT NULL DEFAULT 1,
  "estimatedWaitSeconds" integer NOT NULL DEFAULT 0,
  "status" varchar(20) NOT NULL DEFAULT 'waiting',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayComputerQueueEntry_sessionId_key"
  ON "MayComputerQueueEntry" USING btree ("sessionId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerQueueEntry_status_fairnessScore_idx"
  ON "MayComputerQueueEntry" USING btree ("status", "fairnessScore");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerQueueEntry_userId_status_idx"
  ON "MayComputerQueueEntry" USING btree ("userId", "status");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerJournalEntry" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "sessionId" uuid REFERENCES "MayComputerSession"("id") ON DELETE SET NULL,
  "stepType" varchar(24) NOT NULL,
  "summaryFr" text NOT NULL,
  "visitedSite" text,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerJournalEntry_userId_createdAt_idx"
  ON "MayComputerJournalEntry" USING btree ("userId", "createdAt");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerJournalEntry_expiresAt_idx"
  ON "MayComputerJournalEntry" USING btree ("expiresAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayComputerIncident" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" varchar(32) NOT NULL,
  "severity" varchar(16) NOT NULL DEFAULT 'critical',
  "status" varchar(20) NOT NULL DEFAULT 'open',
  "publicMessage" text NOT NULL,
  "adminDetail" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "detectedAt" timestamptz NOT NULL DEFAULT now(),
  "usersNotifiedAt" timestamptz,
  "resolvedAt" timestamptz,
  "resolvedBy" text,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerIncident_status_detectedAt_idx"
  ON "MayComputerIncident" USING btree ("status", "detectedAt");

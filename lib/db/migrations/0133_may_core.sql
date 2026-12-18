-- Migration 0133 : mAI 1.0.0 — May (fil singleton, réglages, intérêts,
-- briefings, revues plugins, épingles, versions, compaction, réactions emoji,
-- jetons push natifs, recherche plein texte, feature flags et audit).
-- Idempotente : sûre à rejouer sur une base déjà migrée, sans perte de données.

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Chat_userId_may_key"
  ON "Chat" USING btree ("userId")
  WHERE "mode" = 'may';

--> statement-breakpoint
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "kind" varchar(24) NOT NULL DEFAULT 'fact';
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "origin" varchar(24) NOT NULL DEFAULT 'manual';
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "sourceMessageId" text;
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "sourceExcerpt" text;
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "confidence" double precision NOT NULL DEFAULT 1;
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "status" varchar(16) NOT NULL DEFAULT 'active';
ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "lastConfirmedAt" timestamp;

--> statement-breakpoint
ALTER TABLE "AgentRun" ADD COLUMN IF NOT EXISTS "originChannel" varchar(16) NOT NULL DEFAULT 'agent';
ALTER TABLE "AgentRun" ADD COLUMN IF NOT EXISTS "mayTaskKind" varchar(24);
ALTER TABLE "AgentRun" ADD COLUMN IF NOT EXISTS "mayTaskLabel" text;
ALTER TABLE "AgentRun" ADD COLUMN IF NOT EXISTS "idempotencyKey" text;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "AgentRun_idempotencyKey_key"
  ON "AgentRun" USING btree ("idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "AgentRun_userId_originChannel_status_idx"
  ON "AgentRun" USING btree ("userId", "originChannel", "status");

--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE c.conname = 'Notification_type_check'
      AND t.relname = 'Notification'
      AND n.nspname = current_schema()
  ) THEN
    ALTER TABLE "Notification" DROP CONSTRAINT "Notification_type_check";
  END IF;

  ALTER TABLE "Notification" ADD CONSTRAINT "Notification_type_check"
    CHECK ("type" IN (
      'ai_response', 'project_created', 'mcp_created', 'mcp_access_request',
      'news', 'planning_task_completed', 'project_member_joined', 'quota_warning',
      'agent_run_finished', 'agent_run_failed', 'agent_approval_required',
      'agent_user_input_required',
      'vibe_like', 'vibe_repost', 'vibe_reply', 'vibe_mention', 'vibe_quote',
      'vibe_follow', 'vibe_dm', 'vibe_ai_digest', 'vibe_system',
      'wakies_reply',
      'quizzly_reminder', 'quizzly_league', 'quizzly_gift', 'quizzly_streak',
      'may_urgent_alert', 'may_approval_required', 'may_security_notice', 'may_catchup'
    ));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayFeatureFlag" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "scope" varchar(16) NOT NULL,
  "targetKey" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "note" text,
  "updatedBy" text,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayFeatureFlag_scope_targetKey_key"
  ON "MayFeatureFlag" USING btree ("scope", "targetKey");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MaySettings" (
  "userId" text PRIMARY KEY NOT NULL,
  "onboardingCompletedAt" timestamptz,
  "timezone" varchar(64) NOT NULL DEFAULT 'Europe/Paris',
  "tone" varchar(24) NOT NULL DEFAULT 'warm_natural',
  "emojiLevel" varchar(20) NOT NULL DEFAULT 'balanced',
  "responseLength" varchar(20) NOT NULL DEFAULT 'balanced',
  "proactivityLevel" varchar(20) NOT NULL DEFAULT 'balanced',
  "mayReactionsMode" varchar(20) NOT NULL DEFAULT 'discreet',
  "writeCategories" jsonb NOT NULL DEFAULT '{"documents":true,"mcp":true,"memory":true,"plugins":true,"reminders":true,"skills":true}'::jsonb,
  "quotaAlertPercent" integer NOT NULL DEFAULT 80,
  "quotaAlertWeekStart" varchar(16),
  "lifecycleState" varchar(24) NOT NULL DEFAULT 'active',
  "frozenAt" timestamptz,
  "graceEndsAt" timestamptz,
  "graceReminderSentAt" timestamptz,
  "lastOpenedDate" varchar(10),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayInterest" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "memoryId" uuid REFERENCES "UserMemory"("id") ON DELETE SET NULL,
  "label" text NOT NULL,
  "normalizedKey" text NOT NULL,
  "origin" varchar(20) NOT NULL DEFAULT 'declared',
  "sourceMessageId" text,
  "sourceMessageExcerpt" text,
  "sourceMessageDate" timestamptz,
  "confidence" double precision NOT NULL DEFAULT 1,
  "negativeFeedbackCount" integer NOT NULL DEFAULT 0,
  "status" varchar(20) NOT NULL DEFAULT 'active',
  "suppressedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayInterest_userId_normalizedKey_key"
  ON "MayInterest" USING btree ("userId", "normalizedKey");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayInterest_userId_status_idx"
  ON "MayInterest" USING btree ("userId", "status");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayBriefing" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "localDate" varchar(10) NOT NULL,
  "timezone" varchar(64) NOT NULL DEFAULT 'Europe/Paris',
  "kind" varchar(16) NOT NULL DEFAULT 'daily',
  "status" varchar(20) NOT NULL DEFAULT 'claimed',
  "messageId" text,
  "sources" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "periodStart" varchar(10),
  "periodEnd" varchar(10),
  "pluginReviewId" uuid,
  "tokensUsed" integer NOT NULL DEFAULT 0,
  "idempotencyKey" text NOT NULL,
  "error" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayBriefing_userId_localDate_key"
  ON "MayBriefing" USING btree ("userId", "localDate");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayBriefing_idempotencyKey_key"
  ON "MayBriefing" USING btree ("idempotencyKey");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayBriefing_userId_status_idx"
  ON "MayBriefing" USING btree ("userId", "status");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayPluginReview" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "snapshotHash" varchar(64) NOT NULL,
  "snapshot" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" varchar(20) NOT NULL DEFAULT 'silent',
  "messageId" text,
  "idempotencyKey" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayPluginReview_idempotencyKey_key"
  ON "MayPluginReview" USING btree ("idempotencyKey");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayPluginReview_userId_createdAt_idx"
  ON "MayPluginReview" USING btree ("userId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayPluginFinding" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "reviewId" uuid NOT NULL REFERENCES "MayPluginReview"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "findingType" varchar(32) NOT NULL,
  "appKey" text NOT NULL,
  "pluginName" text NOT NULL,
  "detail" text NOT NULL,
  "severity" varchar(16) NOT NULL DEFAULT 'info',
  "proposedAction" jsonb,
  "reportStatus" varchar(24) NOT NULL DEFAULT 'pending',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayPluginFinding_reviewId_idx"
  ON "MayPluginFinding" USING btree ("reviewId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayPluginFinding_userId_reportStatus_idx"
  ON "MayPluginFinding" USING btree ("userId", "reportStatus");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessagePin" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "messageId" text NOT NULL,
  "kind" varchar(16) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayMessagePin_userId_messageId_kind_key"
  ON "MayMessagePin" USING btree ("userId", "messageId", "kind");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessagePin_userId_createdAt_idx"
  ON "MayMessagePin" USING btree ("userId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessageVersion" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "messageId" text NOT NULL,
  "parts" jsonb NOT NULL,
  "author" varchar(16) NOT NULL,
  "reason" varchar(20) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageVersion_messageId_createdAt_idx"
  ON "MayMessageVersion" USING btree ("messageId", "createdAt");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageVersion_userId_createdAt_idx"
  ON "MayMessageVersion" USING btree ("userId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayContextSummary" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "summary" text NOT NULL DEFAULT '',
  "lastMessageId" text,
  "lastMessageAt" timestamptz,
  "version" integer NOT NULL DEFAULT 1,
  "recalcStatus" varchar(20) NOT NULL DEFAULT 'clean',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayContextSummary_chatId_key"
  ON "MayContextSummary" USING btree ("chatId");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayContextSummary_userId_key"
  ON "MayContextSummary" USING btree ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessageReaction" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "messageId" text NOT NULL,
  "actor" varchar(16) NOT NULL,
  "emoji" varchar(32) NOT NULL,
  "createdByRunId" uuid REFERENCES "AgentRun"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayMessageReaction_messageId_actor_emoji_key"
  ON "MayMessageReaction" USING btree ("messageId", "actor", "emoji");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageReaction_messageId_idx"
  ON "MayMessageReaction" USING btree ("messageId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageReaction_chatId_createdAt_idx"
  ON "MayMessageReaction" USING btree ("chatId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayDeviceToken" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "platform" varchar(16) NOT NULL,
  "token" text NOT NULL,
  "deviceLabel" text,
  "revokedAt" timestamptz,
  "lastUsedAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayDeviceToken_token_key"
  ON "MayDeviceToken" USING btree ("token");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayDeviceToken_userId_revokedAt_idx"
  ON "MayDeviceToken" USING btree ("userId", "revokedAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessageSearch" (
  "messageId" text PRIMARY KEY NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "searchText" text NOT NULL DEFAULT '',
  "idempotencyKey" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageSearch_chatId_createdAt_idx"
  ON "MayMessageSearch" USING btree ("chatId", "createdAt");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageSearch_userId_createdAt_idx"
  ON "MayMessageSearch" USING btree ("userId", "createdAt");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayMessageSearch_idempotencyKey_key"
  ON "MayMessageSearch" USING btree ("idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageSearch_fts_gin_idx"
  ON "MayMessageSearch" USING gin (to_tsvector('french', "searchText"));

--> statement-breakpoint
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS "MayMessageSearch_trgm_gin_idx"
    ON "MayMessageSearch" USING gin ("searchText" gin_trgm_ops);
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayAuditEvent" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "runId" uuid,
  "action" varchar(64) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'completed',
  "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayAuditEvent_userId_createdAt_idx"
  ON "MayAuditEvent" USING btree ("userId", "createdAt");

-- Migration 0124 : mAI 1.0.0 — mode Plan sur Chat/UsageEvent/AgentSettings,
-- filiation Plan -> Agent (parentChatId, planMeta) et colonnes d'audit mAI Tools
-- sur ToolExecution.
-- Idempotente : sûre à rejouer sur une base déjà migrée, sans perte de données.

--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "parentChatId" uuid;

--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "planMeta" jsonb;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Chat_parentChatId_idx" ON "Chat" USING btree ("parentChatId");

--> statement-breakpoint
ALTER TABLE "ToolExecution" ADD COLUMN IF NOT EXISTS "appId" text;

--> statement-breakpoint
ALTER TABLE "ToolExecution" ADD COLUMN IF NOT EXISTS "appInstallationId" uuid;

--> statement-breakpoint
ALTER TABLE "ToolExecution" ADD COLUMN IF NOT EXISTS "channel" varchar(16);

--> statement-breakpoint
ALTER TABLE "ToolExecution" ADD COLUMN IF NOT EXISTS "permissionScope" text;

--> statement-breakpoint
ALTER TABLE "ToolExecution" ADD COLUMN IF NOT EXISTS "sourceKind" varchar(24);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ToolExecution_userId_appId_createdAt_idx"
  ON "ToolExecution" USING btree ("userId", "appId", "createdAt");

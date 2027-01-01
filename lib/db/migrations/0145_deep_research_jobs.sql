-- Migration 0145: Jobs Deep Research (« Recherche approfondie »), plan modifiable,
-- historique des modifications et sources vérifiées (Web vs Personnelles).
-- Idempotente et additive. Identité canonique : userId text, zéro FK vers User uuid.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "DeepResearchJob" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid REFERENCES "Chat"("id") ON DELETE SET NULL,
  "mode" varchar(16) NOT NULL DEFAULT 'chat',
  "depth" varchar(16) NOT NULL DEFAULT 'standard',
  "query" text NOT NULL,
  "selectedSources" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" varchar(24) NOT NULL DEFAULT 'queued',
  "progress" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "planVersion" integer NOT NULL DEFAULT 1,
  "budget" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "consumed" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "documentId" uuid,
  "error" text,
  "cancelRequested" boolean NOT NULL DEFAULT false,
  "leaseOwner" text,
  "leaseUntil" timestamptz,
  "startedAt" timestamptz,
  "completedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "DeepResearchJob_userId_createdAt_idx"
  ON "DeepResearchJob" ("userId", "createdAt" DESC);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "DeepResearchJob_userId_status_idx"
  ON "DeepResearchJob" ("userId", "status");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "DeepResearchAngle" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "jobId" uuid NOT NULL REFERENCES "DeepResearchJob"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "position" integer NOT NULL DEFAULT 0,
  "title" text NOT NULL,
  "question" text NOT NULL,
  "queries" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "status" varchar(24) NOT NULL DEFAULT 'pending',
  "round" integer NOT NULL DEFAULT 1,
  "summary" text,
  "error" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "DeepResearchAngle_jobId_position_idx"
  ON "DeepResearchAngle" ("jobId", "position");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "DeepResearchPlanEvent" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "jobId" uuid NOT NULL REFERENCES "DeepResearchJob"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "eventType" varchar(32) NOT NULL,
  "angleId" uuid,
  "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "DeepResearchPlanEvent_jobId_createdAt_idx"
  ON "DeepResearchPlanEvent" ("jobId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "DeepResearchSource" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "jobId" uuid NOT NULL REFERENCES "DeepResearchJob"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "angleId" uuid,
  "originKind" varchar(32) NOT NULL,
  "isPersonal" boolean NOT NULL DEFAULT false,
  "title" text NOT NULL,
  "url" text,
  "publishedAt" text,
  "snippet" text NOT NULL DEFAULT '',
  "contentExcerpt" text,
  "reliabilityScore" real NOT NULL DEFAULT 0.5,
  "reliabilityBreakdown" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "contentHash" varchar(64) NOT NULL,
  "fetchedOk" boolean NOT NULL DEFAULT true,
  "readAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "DeepResearchSource_jobId_idx"
  ON "DeepResearchSource" ("jobId");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "DeepResearchSource_jobId_contentHash_key"
  ON "DeepResearchSource" ("jobId", "contentHash");

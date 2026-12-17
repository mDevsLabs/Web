-- Migration 0130 : Cœur pédagogique Quizzly 2.0 (FSRS, cartes d'erreurs et examens blancs).
-- Idempotente : sûre à rejouer.

--> statement-breakpoint
ALTER TABLE "QuizzlyCardReview"
  ADD COLUMN IF NOT EXISTS "stability" double precision DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "QuizzlyCardReview"
  ADD COLUMN IF NOT EXISTS "difficulty" double precision DEFAULT 5 NOT NULL;
--> statement-breakpoint
ALTER TABLE "QuizzlyCardReview"
  ADD COLUMN IF NOT EXISTS "lapses" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "QuizzlyCardReview"
  ADD COLUMN IF NOT EXISTS "cardMetadata" jsonb;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyExamSession" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "examType" varchar(24) NOT NULL,
  "title" varchar(160) NOT NULL,
  "subjectIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "durationSeconds" integer DEFAULT 1800 NOT NULL,
  "questionRefs" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "score" integer,
  "totalCount" integer DEFAULT 20 NOT NULL,
  "status" varchar(16) DEFAULT 'in_progress' NOT NULL,
  "startedAt" timestamp DEFAULT now() NOT NULL,
  "expiresAt" timestamp NOT NULL,
  "completedAt" timestamp,
  "xpAwarded" integer DEFAULT 0 NOT NULL,
  "gemsAwarded" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "QuizzlyExamSession"
    ADD CONSTRAINT "QuizzlyExamSession_status_chk"
    CHECK ("status" IN ('in_progress', 'completed', 'expired'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyExamSession_userId_status_idx"
  ON "QuizzlyExamSession" ("userId", "status", "startedAt");

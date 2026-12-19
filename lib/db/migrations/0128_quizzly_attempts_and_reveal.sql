-- Migration 0128 : table QuizzlyQuizAttempt (idempotence reveal + historique granulaire) et displayName de repli.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "QuizzlyProfile"
  ADD COLUMN IF NOT EXISTS "displayName" varchar(40);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyQuizAttempt" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "quizId" text NOT NULL,
  "quizKind" varchar(20) DEFAULT 'curriculum' NOT NULL,
  "mode" varchar(20) DEFAULT 'standard' NOT NULL,
  "status" varchar(16) DEFAULT 'in_progress' NOT NULL,
  "subjectId" varchar(40),
  "subjectLabel" varchar(80),
  "title" varchar(160),
  "revealedAnswers" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "correctCount" integer DEFAULT 0 NOT NULL,
  "totalCount" integer DEFAULT 10 NOT NULL,
  "xpAwarded" integer DEFAULT 0 NOT NULL,
  "gemsAwarded" integer DEFAULT 0 NOT NULL,
  "durationMs" integer,
  "startedAt" timestamp DEFAULT now() NOT NULL,
  "completedAt" timestamp,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE c.conname = 'QuizzlyQuizAttempt_status_check'
      AND t.relname = 'QuizzlyQuizAttempt'
      AND n.nspname = current_schema()
  ) THEN
    ALTER TABLE "QuizzlyQuizAttempt"
      ADD CONSTRAINT "QuizzlyQuizAttempt_status_check"
      CHECK ("status" IN ('in_progress', 'completed', 'game_over', 'abandoned'));
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyQuizAttempt_userId_quizId_status_idx"
  ON "QuizzlyQuizAttempt" ("userId", "quizId", "status");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyQuizAttempt_userId_completedAt_idx"
  ON "QuizzlyQuizAttempt" ("userId", "completedAt" DESC);

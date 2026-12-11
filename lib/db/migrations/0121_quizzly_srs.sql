-- Migration 0121 : révisions espacées (SRS) des flashcards Quizzly (Lot F2).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyCardReview" (
  "userId" text NOT NULL,
  "cardId" varchar(160) NOT NULL,
  "ease" double precision DEFAULT 2.5 NOT NULL,
  "intervalDays" integer DEFAULT 0 NOT NULL,
  "repetitions" integer DEFAULT 0 NOT NULL,
  "dueAt" timestamp DEFAULT now() NOT NULL,
  "lastGrade" smallint DEFAULT 0 NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "QuizzlyCardReview_userId_cardId_pk" PRIMARY KEY ("userId", "cardId")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyCardReview_userId_dueAt_idx"
  ON "QuizzlyCardReview" ("userId", "dueAt");

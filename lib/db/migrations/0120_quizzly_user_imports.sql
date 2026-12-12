-- Migration 0120 : quiz et synthèses générés depuis les cours personnels Quizzly (Lot F1).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyUserQuiz" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "title" varchar(160) NOT NULL,
  "subjectLabel" varchar(80) DEFAULT 'Cours personnel' NOT NULL,
  "sourceKind" varchar(16) DEFAULT 'text' NOT NULL,
  "sourceFilename" varchar(255),
  "questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "bestScore" integer DEFAULT 0 NOT NULL,
  "validatedAt" timestamp,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyUserQuiz_userId_idx"
  ON "QuizzlyUserQuiz" ("userId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyUserSynthese" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "quizId" uuid NOT NULL REFERENCES "QuizzlyUserQuiz"("id") ON DELETE CASCADE,
  "title" varchar(160) NOT NULL,
  "summary" text NOT NULL,
  "keyPoints" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "commonMistakes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "formulaOrRule" text,
  "mnemonic" text,
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyUserSynthese_userId_idx"
  ON "QuizzlyUserSynthese" ("userId");

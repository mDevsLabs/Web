-- Migration 0132 : Social complet (cadeaux, défis 1v1, ligues privées) et Espace Classe / Enseignant.
-- Idempotente : sûre à rejouer.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyGiftTransaction" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "fromUserId" text NOT NULL,
  "toUserId" text NOT NULL,
  "itemId" varchar(64) NOT NULL,
  "itemLabel" varchar(80) NOT NULL,
  "priceGems" integer DEFAULT 0 NOT NULL,
  "message" varchar(240),
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyGiftTransaction_to_idx"
  ON "QuizzlyGiftTransaction" ("toUserId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyChallenge" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "challengerId" text NOT NULL,
  "opponentId" text NOT NULL,
  "quizId" text NOT NULL,
  "quizTitle" varchar(160) NOT NULL,
  "challengerScore" integer,
  "opponentScore" integer,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "winnerId" text,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  "completedAt" timestamp
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyChallenge_users_idx"
  ON "QuizzlyChallenge" ("challengerId", "opponentId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyPrivateLeague" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "ownerId" text NOT NULL,
  "name" varchar(80) NOT NULL,
  "inviteCode" varchar(16) NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "QuizzlyPrivateLeague_code_uq"
  ON "QuizzlyPrivateLeague" ("inviteCode");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyPrivateLeagueMember" (
  "leagueId" uuid NOT NULL REFERENCES "QuizzlyPrivateLeague"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "joinedAt" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("leagueId", "userId")
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyClassroom" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "teacherId" text NOT NULL,
  "name" varchar(120) NOT NULL,
  "schoolYear" varchar(12) DEFAULT '3e' NOT NULL,
  "inviteCode" varchar(16) NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "QuizzlyClassroom_code_uq"
  ON "QuizzlyClassroom" ("inviteCode");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyClassroomMember" (
  "classroomId" uuid NOT NULL REFERENCES "QuizzlyClassroom"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "role" varchar(16) DEFAULT 'student' NOT NULL,
  "joinedAt" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("classroomId", "userId")
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyAssignment" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "classroomId" uuid NOT NULL REFERENCES "QuizzlyClassroom"("id") ON DELETE CASCADE,
  "teacherId" text NOT NULL,
  "title" varchar(160) NOT NULL,
  "quizId" text NOT NULL,
  "dueAt" timestamp,
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyAssignment_classroom_idx"
  ON "QuizzlyAssignment" ("classroomId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyAssignmentSubmission" (
  "assignmentId" uuid NOT NULL REFERENCES "QuizzlyAssignment"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "score" integer NOT NULL,
  "totalCount" integer DEFAULT 10 NOT NULL,
  "completedAt" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("assignmentId", "userId")
);

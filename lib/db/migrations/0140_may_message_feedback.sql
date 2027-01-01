-- Migration 0140: vote et avis utilisateur (good/bad) avec motifs et commentaire sur les réponses de May.
-- Idempotente et additive : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessageFeedback" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL REFERENCES "Chat"("id") ON DELETE CASCADE,
  "messageId" text NOT NULL,
  "rating" varchar(8) NOT NULL,
  "reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "comment" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayMessageFeedback_userId_messageId_key"
  ON "MayMessageFeedback" USING btree ("userId", "messageId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageFeedback_chatId_messageId_idx"
  ON "MayMessageFeedback" USING btree ("chatId", "messageId");

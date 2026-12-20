-- Migration 0139: partage public lecture seule d'un message de May (/may/s/[token]).
-- Idempotente et additive : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MayMessageShare" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid NOT NULL,
  "messageId" uuid NOT NULL,
  "tokenHash" varchar(64) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "revokedAt" timestamp with time zone
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MayMessageShare_tokenHash_key"
  ON "MayMessageShare" USING btree ("tokenHash");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayMessageShare_userId_messageId_idx"
  ON "MayMessageShare" USING btree ("userId", "messageId");

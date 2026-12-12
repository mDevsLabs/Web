-- Migration 0122 : partage public lecture seule d'une conversation (jeton haché SHA-256).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "Chat"
  ADD COLUMN IF NOT EXISTS "publicTokenHash" varchar(64);
--> statement-breakpoint
ALTER TABLE "Chat"
  ADD COLUMN IF NOT EXISTS "publicCreatedAt" timestamp;
--> statement-breakpoint
ALTER TABLE "Chat"
  ADD COLUMN IF NOT EXISTS "publicRevokedAt" timestamp;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Chat_publicTokenHash_active_key"
  ON "Chat" ("publicTokenHash")
  WHERE "publicTokenHash" IS NOT NULL AND "publicRevokedAt" IS NULL;

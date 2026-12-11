-- Migration 0118 : souscriptions Web Push et préférences de digest e-mail opt-in.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "endpoint" text NOT NULL,
  "keys_encrypted" text NOT NULL,
  "user_agent" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "last_seen_at" timestamp DEFAULT now() NOT NULL,
  "disabled_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_endpoint_key"
  ON "push_subscriptions" ("endpoint");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscriptions_user_id_idx"
  ON "push_subscriptions" ("user_id");
--> statement-breakpoint
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "pushEnabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "emailDigestFrequency" varchar(16) DEFAULT 'off' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "lastDigestSentAt" timestamp;

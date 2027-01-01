-- Migration 0141: nom personnalisable de l'assistante May (avatar inchangé).
-- Idempotente: sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "MaySettings" ADD COLUMN IF NOT EXISTS "displayName" varchar(40);

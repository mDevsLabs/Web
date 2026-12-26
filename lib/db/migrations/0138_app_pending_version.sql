-- Migration 0138: sépare la version publiée de la version en revue sur App (F7).
-- Permet à une application publique déjà publiée de rester accessible aux
-- installateurs existants sur `publishedVersion` pendant qu'une mise à jour
-- élargissant les permissions attend la modération sur `pendingVersion`.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "App" ADD COLUMN IF NOT EXISTS "pendingVersion" varchar(32);

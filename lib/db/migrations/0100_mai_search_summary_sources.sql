-- Migration 0100: la synthèse enregistrée garde ses sources.
-- Sans elles, rouvrir une recherche historique affichait des citations
-- [Source n] non cliquables. Le JSONB reste borné à la sélection envoyée au
-- modèle (8 sources), sans les extraits.
-- Idempotente: sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "MaiSearchQuery" ADD COLUMN IF NOT EXISTS "summarySources" jsonb;

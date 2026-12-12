-- Migration 0105 : période du quota API hebdomadaire.
--
-- `mprojects_api_keys.request_count` est remis à zéro chaque lundi 00:00 UTC.
-- Sans marqueur de période, la réservation ne peut pas distinguer le compteur
-- de la semaine en cours d'un compteur périmé : le quota resterait cumulatif.
--
-- Idempotente : sûre à rejouer sur une base déjà migrée. La table est créée
-- hors Drizzle par le backend, d'où le `IF EXISTS`.

--> statement-breakpoint
ALTER TABLE IF EXISTS "mprojects_api_keys"
  ADD COLUMN IF NOT EXISTS "usage_period_start" date;

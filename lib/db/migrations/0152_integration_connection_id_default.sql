-- Migration 0152: ajoute DEFAULT gen_random_uuid() sur IntegrationConnection.id.
-- Omis dans 0051_integration_connections.sql, ce qui faisait échouer tout INSERT
-- Drizzle (OAuth et jetons personnels) en violation NOT NULL (23502).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "IntegrationConnection"
  ALTER COLUMN "id" SET DEFAULT gen_random_uuid();

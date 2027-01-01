-- Migration 0153: unicité active d'une installation GitHub App sur IntegrationConnection (R-01c).
-- Empêche deux comptes actifs de partager le même installationId (défense en base).
-- Idempotente : sûre à rejouer. Si des doublons actifs préexistent, la migration
-- échoue proprement sans supprimer aucune donnée : exécuter d'abord le rapport
-- scripts/audit-github-installation-duplicates.ts pour validation humaine.

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "IntegrationConnection_github_installation_active_key"
  ON "IntegrationConnection" ("installationId")
  WHERE "installationId" IS NOT NULL AND "revokedAt" IS NULL;

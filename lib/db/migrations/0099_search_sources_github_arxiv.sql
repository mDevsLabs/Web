-- Migration 0099: activer GitHub et Sciences dans les préférences existantes.
-- Additive et idempotente: chaque clé n'est ajoutée que si elle est absente.
-- Aucune préférence n'est retirée; un compte qui n'avait pas ces sources (elles
-- n'existaient pas) les reçoit, un compte déjà migré n'est pas modifié.

--> statement-breakpoint
UPDATE "user_preferences"
SET "searchSources" = "searchSources" || '["github"]'::jsonb
WHERE jsonb_typeof("searchSources") = 'array'
  AND NOT ("searchSources" ? 'github');

--> statement-breakpoint
UPDATE "user_preferences"
SET "searchSources" = "searchSources" || '["arxiv"]'::jsonb
WHERE jsonb_typeof("searchSources") = 'array'
  AND NOT ("searchSources" ? 'arxiv');

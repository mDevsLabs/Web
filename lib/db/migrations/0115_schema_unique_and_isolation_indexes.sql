-- Migration 0115: alignement des index uniques Drizzle/SQL et index de cloisonnement.
--
--  - `SkillUsage(skillId, userId)` : déduplique les compteurs concurrents
--    (somme des invocations conservée) puis pose l'index unique manquant.
--  - `mcp_server_secret(serverId, kind, key)` : aligne `mcp_server_secret_unique_idx`
--    en index unique réel (cohérent avec la contrainte SQL `mcp_server_secret_unique`).
--  - `QuizzlyFriendship` : garantit l'index unique symétrique `QuizzlyFriendship_paire_idx`.
--  - `Document` & `Suggestion` : index composites avec `userId` pour le cloisonnement.
--
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
WITH aggregated AS (
  SELECT
    "skillId",
    "userId",
    COALESCE(SUM("invocationCount"), 0)::integer AS total_invocations,
    MAX("lastInvokedAt") AS max_last_invoked,
    MIN("createdAt") AS min_created_at,
    (
      SELECT k."id"
      FROM "SkillUsage" AS k
      WHERE k."skillId" = su."skillId" AND k."userId" = su."userId"
      ORDER BY k."lastInvokedAt" DESC NULLS LAST, k."createdAt" ASC, k."id" ASC
      LIMIT 1
    ) AS keeper_id
  FROM "SkillUsage" AS su
  GROUP BY "skillId", "userId"
  HAVING COUNT(*) > 1
)
UPDATE "SkillUsage" AS target
SET "invocationCount" = agg.total_invocations,
    "lastInvokedAt" = agg.max_last_invoked,
    "createdAt" = agg.min_created_at
FROM aggregated AS agg
WHERE target."id" = agg.keeper_id;

--> statement-breakpoint
DELETE FROM "SkillUsage" AS s
WHERE s."id" <> (
  SELECT keeper."id"
  FROM "SkillUsage" AS keeper
  WHERE keeper."skillId" = s."skillId" AND keeper."userId" = s."userId"
  ORDER BY keeper."lastInvokedAt" DESC NULLS LAST, keeper."createdAt" ASC, keeper."id" ASC
  LIMIT 1
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SkillUsage_skillId_userId_key"
  ON "SkillUsage" USING btree ("skillId", "userId");

--> statement-breakpoint
DELETE FROM "mcp_server_secret" AS m
WHERE m."id" <> (
  SELECT keeper."id"
  FROM "mcp_server_secret" AS keeper
  WHERE keeper."serverId" = m."serverId"
    AND keeper."kind" = m."kind"
    AND keeper."key" = m."key"
  ORDER BY keeper."createdAt" DESC, keeper."id" DESC
  LIMIT 1
);

--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class AS idx
    JOIN pg_index AS pgi ON pgi.indexrelid = idx.oid
    JOIN pg_namespace AS ns ON ns.oid = idx.relnamespace
    WHERE ns.nspname = current_schema()
      AND idx.relname = 'mcp_server_secret_unique_idx'
      AND NOT pgi.indisunique
  ) THEN
    DROP INDEX IF EXISTS "mcp_server_secret_unique_idx";
  END IF;
END $$;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mcp_server_secret_unique_idx"
  ON "mcp_server_secret" USING btree ("serverId", "kind", "key");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "QuizzlyFriendship_paire_idx"
  ON "QuizzlyFriendship" (
    LEAST("requesterId", "addresseeId"),
    GREATEST("requesterId", "addresseeId")
  );

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Document_id_userId_createdAt_idx"
  ON "Document" USING btree ("id", "userId", "createdAt");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Suggestion_documentId_userId_createdAt_idx"
  ON "Suggestion" USING btree ("documentId", "userId", "createdAt");

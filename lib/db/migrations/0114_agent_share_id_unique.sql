-- Migration 0114: un lien public d'Agent désigne UN seul Agent.
--
-- Comme pour Skill (0109), l'absence de contrainte d'unicité sur `Agent.shareId`
-- permettait une collision de lien de partage. Les éventuels doublons sont
-- neutralisés (le plus récemment modifié conserve le lien, les autres
-- redeviennent privés) avant la pose de l'index unique partiel.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
UPDATE "Agent" AS a
SET "shareId" = NULL,
    "isPublic" = FALSE
WHERE a."shareId" IS NOT NULL
  AND a."id" <> (
    SELECT keeper."id"
    FROM "Agent" AS keeper
    WHERE keeper."shareId" = a."shareId"
    ORDER BY keeper."updatedAt" DESC, keeper."id" DESC
    LIMIT 1
  );

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Agent_shareId_key"
  ON "Agent" USING btree ("shareId")
  WHERE "shareId" IS NOT NULL;

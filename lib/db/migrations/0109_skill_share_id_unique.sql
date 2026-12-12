-- Migration 0109: un lien public de Skill désigne UN seul Skill.
--
-- L'ancien générateur (`Math.random().toString(36)`) n'avait aucune contrainte
-- d'unicité en base : une collision, même improbable, servait deux Skills
-- derrière le même jeton. Les `shareId` dupliqués sont d'abord neutralisés
-- (le plus récemment modifié conserve le lien, les autres redeviennent privés)
-- pour que la création de l'index ne puisse pas échouer. Idempotente : l'UPDATE
-- ne trouve plus de doublon au second passage, et l'index est créé avec
-- `IF NOT EXISTS`.

--> statement-breakpoint
UPDATE "Skill" AS s
SET "shareId" = NULL,
    "isPublic" = FALSE
WHERE s."shareId" IS NOT NULL
  AND s."id" <> (
    SELECT keeper."id"
    FROM "Skill" AS keeper
    WHERE keeper."shareId" = s."shareId"
    ORDER BY keeper."updatedAt" DESC, keeper."id" DESC
    LIMIT 1
  );

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "Skill_shareId_key"
  ON "Skill" USING btree ("shareId")
  WHERE "shareId" IS NOT NULL;

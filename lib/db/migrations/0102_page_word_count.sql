-- Migration 0102 : volume de mots porté par la page.
-- Le compteur évite de relire le Markdown complet à chaque liste. Les lignes
-- existantes sont remplies une fois ; le runtime ne fait aucun DDL.

--> statement-breakpoint
ALTER TABLE "Page" ADD COLUMN IF NOT EXISTS "wordCount" integer DEFAULT 0 NOT NULL;

--> statement-breakpoint
UPDATE "Page"
SET "wordCount" = CASE
  WHEN btrim("content") = '' THEN 0
  ELSE COALESCE(array_length(regexp_split_to_array(btrim("content"), E'\\s+'), 1), 0)
END
WHERE "wordCount" = 0;

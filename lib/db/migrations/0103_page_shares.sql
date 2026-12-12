-- Migration 0103 : partage public révocable d'une page.
-- Un seul lien par page : le renouvellement remplace le jeton au lieu d'en
-- accumuler. La révocation désactive la ligne sans perdre sa date de création.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "PageShare" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "pageId" uuid NOT NULL,
  "token" varchar(64) NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  "revokedAt" timestamp
);

--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "PageShare"
    ADD CONSTRAINT "PageShare_pageId_Page_id_fk"
    FOREIGN KEY ("pageId") REFERENCES "Page"("id") ON DELETE cascade;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "PageShare_pageId_idx" ON "PageShare" ("pageId");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "PageShare_token_idx" ON "PageShare" ("token");

-- Migration 0164: persistance serveur des commentaires d'articles du site (/site/news/[slug]).
-- Idempotente et additive : sûre à rejouer et indépendante de search_path.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SiteArticleComment" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "articleSlug" varchar(160) NOT NULL,
  "parentId" uuid,
  "userId" text NOT NULL,
  "authorName" varchar(80) NOT NULL,
  "authorAvatar" text,
  "message" text NOT NULL,
  "rating" integer,
  "helpfulCount" integer DEFAULT 0 NOT NULL,
  "unhelpfulCount" integer DEFAULT 0 NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
  "editedAt" timestamp with time zone,
  CONSTRAINT "SiteArticleComment_rating_check" CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5)),
  CONSTRAINT "SiteArticleComment_counts_check" CHECK ("helpfulCount" >= 0 AND "unhelpfulCount" >= 0)
);

--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE "SiteArticleComment"
    ADD CONSTRAINT "SiteArticleComment_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "SiteArticleComment"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "SiteArticleComment_slug_createdAt_idx"
  ON "SiteArticleComment" ("articleSlug", "createdAt");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "SiteArticleComment_parentId_idx"
  ON "SiteArticleComment" ("parentId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "SiteArticleComment_userId_idx"
  ON "SiteArticleComment" ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SiteArticleCommentVote" (
  "commentId" uuid NOT NULL,
  "userId" text NOT NULL,
  "vote" varchar(16) NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("commentId", "userId"),
  CONSTRAINT "SiteArticleCommentVote_vote_check" CHECK ("vote" IN ('helpful', 'unhelpful')),
  CONSTRAINT "SiteArticleCommentVote_commentId_fkey"
    FOREIGN KEY ("commentId") REFERENCES "SiteArticleComment"("id") ON DELETE CASCADE
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "SiteArticleCommentVote_userId_idx"
  ON "SiteArticleCommentVote" ("userId");

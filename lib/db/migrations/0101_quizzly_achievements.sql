-- Migration 0101 - succès persistés de Quizzly.
--
-- Chaque succès est écrit une seule fois par compte : la clé primaire
-- composite rend l'attribution idempotente, y compris lors du backfill
-- déclenché à l'ouverture des statistiques.
-- Aucune donnée existante n'est modifiée : la table est additive.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyAchievement" (
  "userId" text NOT NULL,
  "achievementId" varchar(48) NOT NULL,
  "unlockedAt" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "QuizzlyAchievement_pk" PRIMARY KEY ("userId", "achievementId")
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyAchievement_user_unlocked_idx"
  ON "QuizzlyAchievement" ("userId", "unlockedAt" DESC);

--> statement-breakpoint
COMMENT ON TABLE "QuizzlyAchievement" IS
  'Succès Quizzly débloqués, une ligne par compte et par succès.';

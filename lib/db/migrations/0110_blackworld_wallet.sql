-- Migration 0110 : portefeuille BW du BlackWorld Pass.
-- Le déblocage d'un palier (150 BW) ne peut pas être laissé au client : le
-- serveur tient le solde par compte, débite le coût dans une transaction et
-- crédite la récompense BW éventuelle. La table est hors du cycle mensuel du
-- Pass (BlackworldPassProgress reste clé par userId + monthKey).
--
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "BlackworldWallet" (
  "userId" text PRIMARY KEY NOT NULL,
  "balanceBw" integer DEFAULT 0 NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
COMMENT ON TABLE "BlackworldWallet" IS
  'Solde BW par compte pour le BlackWorld Pass. Le serveur débite le coût catalogue à chaque palier.';

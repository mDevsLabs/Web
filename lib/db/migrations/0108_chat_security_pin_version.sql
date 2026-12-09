-- Migration 0108: version monotone du PIN de conversation et hash scrypt.
-- Les jetons de déverrouillage comparaient `pinUpdatedAt` en millisecondes :
-- un recul d'horloge, ou deux mises à jour dans la même milliseconde,
-- laissaient un ancien cookie valide. `pinVersion` la remplace.
-- `pinHash` passe de SHA-256 nu (64 caractères hexadécimaux) à
-- `scrypt$N$r$p$sel$hash` : la contrainte CHECK de la migration 0069 doit
-- donc disparaitre, sinon toute écriture d'un PIN salé échoue.
-- Idempotente: sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "ChatSecurity" ADD COLUMN IF NOT EXISTS "pinVersion" integer DEFAULT 1 NOT NULL;

--> statement-breakpoint
ALTER TABLE "ChatSecurity" DROP CONSTRAINT IF EXISTS "ChatSecurity_pinHash_sha256_check";

--> statement-breakpoint
COMMENT ON COLUMN "ChatSecurity"."pinHash" IS
  'Hash scrypt salé du PIN (scrypt$N$r$p$sel$hash) ; les hashes hérités SHA-256 restent lisibles le temps de leur ré-encodage. Jamais exposé par l''API.';

--> statement-breakpoint
COMMENT ON COLUMN "ChatSecurity"."pinVersion" IS
  'Version monotone du PIN (1 à l''origine), incrémentée à chaque changement : elle invalide les cookies de déverrouillage, indépendamment de l''horloge.';

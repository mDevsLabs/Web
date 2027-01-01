-- Migration 0137: durcissement des codes d'invitation Quizzly (C-13).
-- Élargit les colonnes inviteCode à varchar(32) pour porter >= 96 bits
-- d'entropie (20 caractères sur alphabet de 32 + préfixe) et expire les
-- codes historiques dont inviteExpiresAt est NULL.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "QuizzlyClassroom" ALTER COLUMN "inviteCode" TYPE varchar(32);

--> statement-breakpoint
ALTER TABLE "QuizzlyPrivateLeague" ALTER COLUMN "inviteCode" TYPE varchar(32);

--> statement-breakpoint
UPDATE "QuizzlyClassroom"
SET "inviteExpiresAt" = NOW()
WHERE "inviteExpiresAt" IS NULL;

--> statement-breakpoint
UPDATE "QuizzlyPrivateLeague"
SET "inviteExpiresAt" = NOW()
WHERE "inviteExpiresAt" IS NULL;

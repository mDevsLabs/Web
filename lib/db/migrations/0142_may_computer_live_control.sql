-- Migration 0142 : état en direct et prise de contrôle utilisateur sur la VM partagée.
-- Idempotente : sûre à rejouer sur une base déjà migrée.
-- Aucune image binaire, aucun mot de passe ni commande brute n'est stocké ici.

--> statement-breakpoint
ALTER TABLE "MayComputerSession"
  ADD COLUMN IF NOT EXISTS "controlOwner" varchar(16) NOT NULL DEFAULT 'ai',
  ADD COLUMN IF NOT EXISTS "controlChangedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "controlPauseReason" text,
  ADD COLUMN IF NOT EXISTS "activeSurface" varchar(16) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS "currentUrl" text,
  ADD COLUMN IF NOT EXISTS "currentSite" varchar(160),
  ADD COLUMN IF NOT EXISTS "currentTitle" varchar(240),
  ADD COLUMN IF NOT EXISTS "currentActionFr" varchar(240),
  ADD COLUMN IF NOT EXISTS "lastScreenAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "viewportWidth" integer NOT NULL DEFAULT 1280,
  ADD COLUMN IF NOT EXISTS "viewportHeight" integer NOT NULL DEFAULT 720;

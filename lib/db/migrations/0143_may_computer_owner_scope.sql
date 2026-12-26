-- Migration 0143: séparation stricte des canaux VM live entre May et Agent.
-- L'espace de travail /workspace reste partagé par utilisateur (1 Go), mais
-- l'état live, le contrôle, le navigateur et le tampon terminal sont isolés
-- par canal (`may` vs `agent`) afin qu'Agent n'affiche pas l'activité de May.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "MayComputerSession" ADD COLUMN IF NOT EXISTS "ownerScope" varchar(32) DEFAULT 'may' NOT NULL;
--> statement-breakpoint
ALTER TABLE "MayComputerSession" ADD COLUMN IF NOT EXISTS "chatId" uuid;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MayComputerSession_userId_ownerScope_status_idx" ON "MayComputerSession" ("userId", "ownerScope", "status");

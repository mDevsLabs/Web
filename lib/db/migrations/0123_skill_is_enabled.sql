-- Migration 0123: ajoute l'état d'activation (`isEnabled`) sur la table `Skill`
-- pour synchroniser l'activation et la désactivation des skills/templates
-- entre mAI Web et mAI Code. Idempotente : sûre à rejouer.

--> statement-breakpoint
ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "isEnabled" boolean DEFAULT true NOT NULL;

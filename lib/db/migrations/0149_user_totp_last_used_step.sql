-- Migration 0149: anti-rejeu TOTP (RFC 6238 §5.2).
-- Stocke le dernier pas de temps (floor(timestamp / 30s)) validé afin d'empêcher
-- la réutilisation d'un code à 6 chiffres dans la fenêtre de tolérance.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "user_totp" ADD COLUMN IF NOT EXISTS "last_used_step" bigint;

-- Migration 0157 : Préférences par compte de mAI Music (ordre et visibilité
-- des sections de l'accueil personnalisable + playlists épinglées).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicUserPreference" (
  "userId" text PRIMARY KEY NOT NULL,
  "homeLayout" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "pinnedPlaylistIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

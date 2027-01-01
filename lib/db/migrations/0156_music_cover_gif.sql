-- Migration 0156 : Ajout du champ coverGifUrl sur MusicTrack pour associer
-- un GIF animé de pochette à une piste mAI Music (en complément ou à la place
-- de la pochette statique coverImageUrl).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "MusicTrack" ADD COLUMN IF NOT EXISTS "coverGifUrl" text;

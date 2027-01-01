-- Migration 0135: Configuration centralisée en base des modèles cachés
-- (mAI Search, May principal/rapide, Pages, mAI Assistant /site).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "InternalModelConfig" (
  "key" varchar(48) PRIMARY KEY NOT NULL,
  "label" text NOT NULL,
  "description" text,
  "openrouterModelId" text,
  "updatedBy" text,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint
INSERT INTO "InternalModelConfig" ("key", "label", "description")
VALUES
  ('search_default', 'mAI Search (synthèse par défaut)', 'Modèle OpenRouter utilisé par défaut pour les synthèses et suivis Search'),
  ('may_main', 'May (modèle principal)', 'Modèle OpenRouter principal de May (conversation, tâches, briefings)'),
  ('may_fast', 'May (modèle rapide)', 'Modèle OpenRouter léger de May (petits messages et réactions emoji)'),
  ('pages_default', 'Pages (assistant d''édition)', 'Modèle OpenRouter imposé pour l''assistant dans Pages'),
  ('site_assistant', 'mAI Assistant (/site)', 'Modèle OpenRouter de l''assistant public éphémère sur /site'),
  ('voice_tts', 'mAI Voice (synthèse vocale TTS)', 'Modèle OpenRouter principal de synthèse vocale pour mAI Voice'),
  ('voice_stt', 'mAI Voice (transcription STT)', 'Modèle OpenRouter principal de transcription vocale pour mAI Voice')
ON CONFLICT ("key") DO NOTHING;

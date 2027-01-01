-- Migration 0146: Ajout des modèles internes mAI Voice (TTS & STT) et
-- rattrapage idempotent des rôles Deep Research dans InternalModelConfig.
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
  ('research_planner', 'Deep Research (planification)', 'Modèle interne invisible de planification et décomposition (Deep Research).'),
  ('research_analyst', 'Deep Research (analyse)', 'Modèle interne invisible d''analyse et de synthèse par angle (Deep Research).'),
  ('research_writer', 'Deep Research (rédaction)', 'Modèle interne invisible de rédaction finale du rapport sourcé (Deep Research).'),
  ('voice_tts', 'mAI Voice (synthèse vocale TTS)', 'Modèle OpenRouter principal de synthèse vocale pour mAI Voice.'),
  ('voice_stt', 'mAI Voice (transcription STT)', 'Modèle OpenRouter principal de transcription vocale pour mAI Voice.')
ON CONFLICT ("key") DO NOTHING;

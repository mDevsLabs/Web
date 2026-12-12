-- Migration 0026 : répare les écarts de schéma critiques.
-- Idempotente : sûre sur une base déjà partiellement réparée, donc sûre à
-- rejouer (le job `preview` de .github/workflows/deploy-vercel.yml applique
-- les migrations avant son garde de schéma, sur les pushes comme sur les PR
-- du dépôt). Jamais exécutée depuis une PR de fork : le job est ignoré.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_preferences" (
  "customInstructions" text DEFAULT '' NOT NULL,
  "customInstructionsEnabled" boolean DEFAULT false NOT NULL,
  "defaultAgentId" uuid,
  "defaultAudioModel" text DEFAULT 'deepgram/flux-tts:free' NOT NULL,
  "defaultAudioSpeed" double precision DEFAULT 1.0 NOT NULL,
  "defaultAudioVoice" varchar(100) DEFAULT 'flux-alexis-en' NOT NULL,
  "defaultChatModel" text,
  "defaultChatVisibility" varchar(20) DEFAULT 'private' NOT NULL,
  "defaultImageModel" text DEFAULT 'black-forest-labs/flux-schnell' NOT NULL,
  "defaultImageSize" varchar(50) DEFAULT '1024x1024' NOT NULL,
  "defaultTemperature" double precision DEFAULT 0.7 NOT NULL,
  "defaultTopP" double precision DEFAULT 0.9 NOT NULL,
  "ghostMemoryEnabled" boolean DEFAULT false NOT NULL,
  "showAgentChatIcons" boolean DEFAULT true NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL,
  "userId" text PRIMARY KEY NOT NULL
);

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'users')) IS NOT NULL THEN
    INSERT INTO "user_preferences" (
      "customInstructions",
      "customInstructionsEnabled",
      "defaultAgentId",
      "defaultAudioModel",
      "defaultAudioSpeed",
      "defaultAudioVoice",
      "defaultChatModel",
      "defaultChatVisibility",
      "defaultImageModel",
      "defaultImageSize",
      "defaultTemperature",
      "defaultTopP",
      "ghostMemoryEnabled",
      "showAgentChatIcons",
      "userId"
    )
    SELECT
      COALESCE(u.custom_instructions, ''),
      COALESCE(u.custom_instructions_enabled, false),
      u.default_agent_id,
      COALESCE(u.default_audio_model, 'deepgram/flux-tts:free'),
      COALESCE(u.default_audio_speed, 1.0),
      COALESCE(u.default_audio_voice, 'flux-alexis-en'),
      u.default_chat_model,
      COALESCE(u.default_chat_visibility, 'private'),
      COALESCE(u.default_image_model, 'black-forest-labs/flux-schnell'),
      COALESCE(u.default_image_size, '1024x1024'),
      COALESCE(u.default_temperature, 0.7),
      COALESCE(u.default_top_p, 0.9),
      COALESCE(u.ghost_memory_enabled, false),
      COALESCE(u.show_agent_chat_icons, true),
      u.id::text
    FROM users u
    ON CONFLICT ("userId") DO NOTHING;
  END IF;
END $$;

--> statement-breakpoint
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "planningTaskCompleted" boolean DEFAULT true NOT NULL;
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "quotaWarning" boolean DEFAULT true NOT NULL;

--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND constraint_name = 'Notification_type_check'
      AND table_name = 'Notification'
  ) THEN
    ALTER TABLE "Notification" DROP CONSTRAINT "Notification_type_check";
  END IF;

  ALTER TABLE "Notification" ADD CONSTRAINT "Notification_type_check"
    CHECK ("type" IN (
      'ai_response', 'project_created', 'mcp_created', 'mcp_access_request',
      'news', 'planning_task_completed', 'project_member_joined', 'quota_warning',
      'agent_run_finished', 'agent_run_failed', 'agent_approval_required',
      'agent_user_input_required'
    ));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "UsageEvent" (
  "id" text PRIMARY KEY NOT NULL,
  "inputTokens" integer DEFAULT 0 NOT NULL,
  "isGhostMode" boolean DEFAULT false NOT NULL,
  "model" text,
  "outputTokens" integer DEFAULT 0 NOT NULL,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  "totalTokens" integer DEFAULT 0 NOT NULL,
  "userId" text NOT NULL
);
CREATE INDEX IF NOT EXISTS "UsageEvent_userId_createdAt_idx"
  ON "UsageEvent" ("userId", "createdAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ScheduledMessage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "title" text DEFAULT 'Envoi planifié' NOT NULL,
  "prompt" text NOT NULL,
  "scheduledAt" timestamp NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "createMode" varchar(20) DEFAULT 'new_chat' NOT NULL,
  "chatId" uuid REFERENCES "Chat"("id") ON DELETE SET NULL,
  "resultChatId" uuid,
  "agentId" uuid REFERENCES "Agent"("id") ON DELETE SET NULL,
  "recurrence" varchar(20) DEFAULT 'none' NOT NULL,
  "modelId" text DEFAULT 'google/gemini-2.5-flash' NOT NULL,
  "enabledTools" json DEFAULT '[]'::json NOT NULL,
  "cloudFileUrls" json DEFAULT '[]'::json NOT NULL,
  "customInstructions" text,
  "temperature" double precision,
  "lastError" text,
  "executedAt" timestamp,
  "createdAt" timestamp DEFAULT now() NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "ScheduledMessage_userId_idx"
  ON "ScheduledMessage" ("userId");
CREATE INDEX IF NOT EXISTS "ScheduledMessage_scheduledAt_idx"
  ON "ScheduledMessage" ("scheduledAt");
CREATE INDEX IF NOT EXISTS "ScheduledMessage_status_idx"
  ON "ScheduledMessage" ("status");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "Message_v2_chatId_createdAt_id_idx"
  ON "Message_v2" ("chatId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Stream_chatId_createdAt_idx"
  ON "Stream" ("chatId", "createdAt");
CREATE INDEX IF NOT EXISTS "ScheduledMessage_userId_status_scheduledAt_idx"
  ON "ScheduledMessage" ("userId", "status", "scheduledAt");

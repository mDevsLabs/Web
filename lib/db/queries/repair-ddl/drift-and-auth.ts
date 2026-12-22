import "server-only";
import type postgres from "postgres";
import type { RunQuery } from "../repair-ddl";

export async function repairDriftSchema(
  client: ReturnType<typeof postgres>,
  run: RunQuery
): Promise<void> {
  await run(
    client`ALTER TABLE "Skill" DROP CONSTRAINT IF EXISTS "Skill_userId_fkey"`
  );
  await run(client`DO $$ BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'Skill' AND column_name = 'userId' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE "Skill" ALTER COLUMN "userId" TYPE text USING "userId"::text;
    END IF;
  END $$;`);

  await run(client`DO $$
  DECLARE
    a_deplacer integer;
    sauvegardees integer;
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'weekly_usage' AND column_name = 'user_id' AND data_type = 'text'
    ) THEN
      CREATE TABLE IF NOT EXISTS weekly_usage_drift_backup (
        LIKE weekly_usage INCLUDING DEFAULTS
      );

      SELECT count(*) INTO a_deplacer
        FROM weekly_usage WHERE user_id !~ '^[0-9]+$';

      INSERT INTO weekly_usage_drift_backup
        SELECT w.* FROM weekly_usage w
        WHERE w.user_id !~ '^[0-9]+$'
          AND NOT EXISTS (
            SELECT 1 FROM weekly_usage_drift_backup b
            WHERE b.user_id = w.user_id AND b.week_start = w.week_start
          );

      SELECT count(*) INTO sauvegardees
        FROM weekly_usage w
        WHERE w.user_id !~ '^[0-9]+$'
          AND EXISTS (
            SELECT 1 FROM weekly_usage_drift_backup b
            WHERE b.user_id = w.user_id AND b.week_start = w.week_start
          );

      IF sauvegardees < a_deplacer THEN
        RAISE EXCEPTION
          'Sauvegarde weekly_usage incomplète (% lignes à déplacer, % sauvegardées) : aucune suppression effectuée.',
          a_deplacer, sauvegardees;
      END IF;

      DELETE FROM weekly_usage WHERE user_id !~ '^[0-9]+$';
      ALTER TABLE "weekly_usage" ALTER COLUMN "user_id" TYPE integer USING "user_id"::integer;
    END IF;
  END $$;`);
  await run(client`DO $$ BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'weekly_usage'::regclass AND conname = 'weekly_usage_user_id_fkey'
    ) THEN
      ALTER TABLE "weekly_usage" ADD CONSTRAINT "weekly_usage_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE NOT VALID;
    END IF;
  END $$;`);

  await run(
    client`ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "isEnabled" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "isImportant" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "UserMemory" ADD COLUMN IF NOT EXISTS "tags" json DEFAULT '[]'::json NOT NULL`
  );
}

export async function ensureCoreAndAuthTables(
  client: ReturnType<typeof postgres>,
  run: RunQuery
): Promise<void> {
  await run(client`CREATE TABLE IF NOT EXISTS "User" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "email" varchar(64) NOT NULL,
    "password" varchar(64),
    "name" text,
    "emailVerified" boolean NOT NULL DEFAULT false,
    "image" text,
    "isAnonymous" boolean NOT NULL DEFAULT false,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "token_blacklist" (
    "token" text PRIMARY KEY NOT NULL,
    "revoked_at" timestamp DEFAULT now() NOT NULL,
    "expires_at" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "user_totp" (
    "user_id" text PRIMARY KEY NOT NULL,
    "secret" text NOT NULL,
    "verified" boolean DEFAULT false NOT NULL,
    "backup_codes" text[] DEFAULT '{}' NOT NULL,
    "last_used_step" bigint,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "verified_at" timestamp
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "weekly_speech_usage" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL,
    "week_start" date NOT NULL,
    "tokens_used" bigint DEFAULT 0 NOT NULL,
    "requests_count" integer DEFAULT 0 NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL,
    CONSTRAINT weekly_speech_usage_user_week_unique UNIQUE ("user_id", "week_start")
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "mprojects_speech_generations" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "user_id" text NOT NULL,
    "api_key" text,
    "title" text,
    "pinned" boolean DEFAULT false NOT NULL,
    "model" text DEFAULT 'deepgram/flux-tts:free' NOT NULL,
    "voice" text DEFAULT 'flux-alexis-en',
    "input_text" text NOT NULL,
    "audio_url" text,
    "tokens_count" integer DEFAULT 0 NOT NULL,
    "character_count" integer DEFAULT 0 NOT NULL,
    "status" text DEFAULT 'completed' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`);

  await run(
    client`ALTER TABLE "mprojects_speech_generations" ADD COLUMN IF NOT EXISTS "audio_url" text`
  );
  await run(
    client`ALTER TABLE "mprojects_speech_generations" ADD COLUMN IF NOT EXISTS "title" text`
  );
  await run(
    client`ALTER TABLE "mprojects_speech_generations" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "mprojects_image_generations" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "user_id" text NOT NULL,
    "api_key" text,
    "title" text,
    "pinned" boolean DEFAULT false NOT NULL,
    "model" text NOT NULL DEFAULT 'black-forest-labs/flux-schnell',
    "prompt" text NOT NULL,
    "negative_prompt" text,
    "width" integer DEFAULT 1024 NOT NULL,
    "height" integer DEFAULT 1024 NOT NULL,
    "image_url" text NOT NULL,
    "status" text DEFAULT 'completed' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`);

  await run(
    client`ALTER TABLE "mprojects_image_generations" ADD COLUMN IF NOT EXISTS "title" text`
  );
  await run(
    client`ALTER TABLE "mprojects_image_generations" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "users" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "email" varchar(255),
    "username" varchar(255),
    "password_hash" text,
    "phone" varchar(50),
    "avatar_url" text,
    "tier" varchar(50) DEFAULT 'Free',
    "custom_instructions" text DEFAULT '',
    "custom_instructions_enabled" boolean DEFAULT false NOT NULL,
    "default_temperature" double precision DEFAULT 0.7,
    "default_top_p" double precision DEFAULT 0.9,
    "default_agent_id" uuid,
    "default_chat_model" text,
    "default_chat_visibility" varchar(10) DEFAULT 'private',
    "default_image_model" text DEFAULT 'black-forest-labs/flux-schnell',
    "default_image_size" varchar(20) DEFAULT '1024x1024',
    "default_audio_model" text DEFAULT 'deepgram/flux-tts:free',
    "default_audio_voice" varchar(50) DEFAULT 'flux-alexis-en',
    "default_audio_speed" double precision DEFAULT 1.0,
    "ghost_memory_enabled" boolean DEFAULT false NOT NULL,
    "show_agent_chat_icons" boolean DEFAULT true NOT NULL,
    "newsletter" boolean DEFAULT false NOT NULL,
    "notify_limits" boolean DEFAULT true NOT NULL,
    "is_blocked" boolean DEFAULT false NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`);

  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email" varchar(255)`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" varchar(255)`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" text`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" varchar(50)`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" text`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tier" varchar(50) DEFAULT 'Free'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "custom_instructions" text DEFAULT ''`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "custom_instructions_enabled" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_temperature" double precision DEFAULT 0.7`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_top_p" double precision DEFAULT 0.9`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_image_model" text DEFAULT 'black-forest-labs/flux-schnell'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_image_size" varchar(20) DEFAULT '1024x1024'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_audio_model" text DEFAULT 'deepgram/flux-tts:free'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_audio_voice" varchar(50) DEFAULT 'flux-alexis-en'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_audio_speed" double precision DEFAULT 1.0`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_chat_model" text`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_chat_visibility" varchar(20) DEFAULT 'private'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_agent_id" uuid`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ghost_memory_enabled" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "show_agent_chat_icons" boolean DEFAULT true NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "user_preferences" (
    "userId" text PRIMARY KEY NOT NULL,
    "customInstructions" text DEFAULT '' NOT NULL,
    "customInstructionsEnabled" boolean DEFAULT false NOT NULL,
    "defaultTemperature" double precision DEFAULT 0.7 NOT NULL,
    "defaultTopP" double precision DEFAULT 0.9 NOT NULL,
    "defaultAgentId" uuid,
    "defaultChatModel" text,
    "defaultChatVisibility" varchar(20) DEFAULT 'private' NOT NULL,
    "defaultImageModel" text DEFAULT 'black-forest-labs/flux-1.1-pro' NOT NULL,
    "defaultImageSize" varchar(50) DEFAULT '1024x1024' NOT NULL,
    "defaultAudioModel" text DEFAULT 'heygen/heygen-voice-1-turbo:free' NOT NULL,
    "defaultAudioVoice" varchar(100) DEFAULT 'nadine' NOT NULL,
    "defaultAudioSpeed" double precision DEFAULT 1.0 NOT NULL,
    "ghostMemoryEnabled" boolean DEFAULT false NOT NULL,
    "showAgentChatIcons" boolean DEFAULT true NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "customInstructions" text DEFAULT '' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "customInstructionsEnabled" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultTemperature" double precision DEFAULT 0.7 NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultTopP" double precision DEFAULT 0.9 NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultAgentId" uuid`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultChatModel" text`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultChatVisibility" varchar(20) DEFAULT 'private' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultImageModel" text DEFAULT 'black-forest-labs/flux-1.1-pro' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultImageSize" varchar(50) DEFAULT '1024x1024' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultAudioModel" text DEFAULT 'heygen/heygen-voice-1-turbo:free' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultAudioVoice" varchar(100) DEFAULT 'nadine' NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "defaultAudioSpeed" double precision DEFAULT 1.0 NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "ghostMemoryEnabled" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "showAgentChatIcons" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "updatedAt" timestamp DEFAULT now() NOT NULL`
  );
}

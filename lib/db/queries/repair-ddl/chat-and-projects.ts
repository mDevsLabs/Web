import "server-only";
import type postgres from "postgres";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import type { RunQuery } from "../repair-ddl";

export async function ensureChatAndProjectTables(
  client: ReturnType<typeof postgres>,
  run: RunQuery
): Promise<void> {
  await run(client`CREATE TABLE IF NOT EXISTS "Chat" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "title" text NOT NULL DEFAULT 'Nouvelle discussion',
    "userId" text NOT NULL,
    "visibility" varchar NOT NULL DEFAULT 'private'
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Message_v2" (
    "id" text PRIMARY KEY NOT NULL,
    "chatId" uuid NOT NULL,
    "role" varchar NOT NULL,
    "parts" json NOT NULL,
    "attachments" json NOT NULL DEFAULT '[]'::json,
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Vote_v2" (
    "chatId" uuid NOT NULL,
    "messageId" text NOT NULL,
    "isUpvoted" boolean NOT NULL,
    PRIMARY KEY ("chatId", "messageId")
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Document" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "title" text NOT NULL,
    "content" text,
    "text" varchar NOT NULL DEFAULT 'text',
    "userId" text NOT NULL,
    PRIMARY KEY ("id", "createdAt")
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Suggestion" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "documentId" uuid NOT NULL,
    "documentCreatedAt" timestamp NOT NULL,
    "originalText" text NOT NULL,
    "suggestedText" text NOT NULL,
    "description" text,
    "isResolved" boolean NOT NULL DEFAULT false,
    "userId" text NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    PRIMARY KEY ("id")
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Stream" (
    "id" text PRIMARY KEY NOT NULL,
    "chatId" uuid NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Project" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "icon" text DEFAULT 'folder',
    "color" varchar(7) DEFAULT '#6366f1',
    "isArchived" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(
    client`ALTER TABLE "Chat" DROP CONSTRAINT IF EXISTS "Chat_userId_fkey" CASCADE`
  );
  await run(
    client`ALTER TABLE "Chat" DROP CONSTRAINT IF EXISTS "Chat_userId_User_id_fk" CASCADE`
  );
  await run(
    client`ALTER TABLE "Chat" ALTER COLUMN "userId" TYPE text USING "userId"::text`
  );

  await run(
    client`ALTER TABLE "Document" DROP CONSTRAINT IF EXISTS "Document_userId_fkey" CASCADE`
  );
  await run(
    client`ALTER TABLE "Document" DROP CONSTRAINT IF EXISTS "Document_userId_User_id_fk" CASCADE`
  );
  await run(
    client`ALTER TABLE "Document" ALTER COLUMN "userId" TYPE text USING "userId"::text`
  );

  await run(
    client`ALTER TABLE "Suggestion" DROP CONSTRAINT IF EXISTS "Suggestion_userId_fkey" CASCADE`
  );
  await run(
    client`ALTER TABLE "Suggestion" DROP CONSTRAINT IF EXISTS "Suggestion_userId_User_id_fk" CASCADE`
  );
  await run(
    client`ALTER TABLE "Suggestion" ALTER COLUMN "userId" TYPE text USING "userId"::text`
  );

  await run(
    client`ALTER TABLE "Message_v2" DROP CONSTRAINT IF EXISTS "Message_v2_chatId_fkey" CASCADE`
  );
  await run(
    client`ALTER TABLE "Message_v2" ALTER COLUMN "id" TYPE text USING "id"::text`
  );

  await run(
    client`ALTER TABLE "Vote_v2" DROP CONSTRAINT IF EXISTS "Vote_v2_messageId_fkey" CASCADE`
  );
  await run(
    client`ALTER TABLE "Vote_v2" ALTER COLUMN "messageId" TYPE text USING "messageId"::text`
  );

  await run(
    client`ALTER TABLE "Stream" ALTER COLUMN "id" TYPE text USING "id"::text`
  );

  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "projectId" uuid REFERENCES "Project"("id") ON DELETE SET NULL`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "isArchived" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "archivedAt" timestamp`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "tags" text[] DEFAULT '{}' NOT NULL`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "customInstructions" text`
  );
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "temperatureOverride" double precision`
  );
  await run(client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "agentId" uuid`);
  await run(
    client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "lastMessageAt" timestamp DEFAULT now() NOT NULL`
  );
  await run(client`ALTER TABLE "Chat" DROP COLUMN IF EXISTS "modeId"`);

  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "customInstructions" text`
  );
  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "defaultModel" text`
  );
  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "description" text DEFAULT ''`
  );
  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "icon" text DEFAULT 'folder'`
  );
  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "color" varchar(7) DEFAULT '#6366f1'`
  );
  await run(
    client`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "isArchived" boolean DEFAULT false NOT NULL`
  );

  await run(
    client`CREATE INDEX IF NOT EXISTS "Chat_projectId_idx" ON "Chat" USING btree ("projectId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Chat_userId_isArchived_idx" ON "Chat" USING btree ("userId", "isArchived")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Chat_userId_createdAt_desc_idx" ON "Chat" USING btree ("userId", "createdAt" DESC)`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Chat_userId_pinned_idx" ON "Chat" USING btree ("userId", "pinned")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Chat_userId_projectId_idx" ON "Chat" USING btree ("userId", "projectId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Project_userId_idx" ON "Project" USING btree ("userId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Project_userId_createdAt_idx" ON "Project" USING btree ("userId", "createdAt" DESC)`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "weekly_speech_usage_user_id_idx" ON "weekly_speech_usage" USING btree ("user_id")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "weekly_speech_usage_week_start_idx" ON "weekly_speech_usage" USING btree ("week_start")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "mprojects_speech_generations_user_id_idx" ON "mprojects_speech_generations" USING btree ("user_id")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "mprojects_speech_generations_created_at_idx" ON "mprojects_speech_generations" USING btree ("created_at" DESC)`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "ScheduledMessage" (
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
    "modelId" text DEFAULT '${DEFAULT_CHAT_MODEL}' NOT NULL,
    "enabledTools" json DEFAULT '[]'::json NOT NULL,
    "toolMode" varchar(16) DEFAULT 'auto' NOT NULL,
    "cloudFileUrls" json DEFAULT '[]'::json NOT NULL,
    "customInstructions" text,
    "temperature" double precision,
    "lastError" text,
    "executedAt" timestamp,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(client`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='ScheduledMessage') THEN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ScheduledMessage' AND column_name='cloudFileUrls') THEN
        ALTER TABLE "ScheduledMessage" ADD COLUMN "cloudFileUrls" json DEFAULT '[]'::json NOT NULL;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ScheduledMessage' AND column_name='recurrence') THEN
        ALTER TABLE "ScheduledMessage" ADD COLUMN "recurrence" varchar(20) DEFAULT 'none' NOT NULL;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ScheduledMessage' AND column_name='toolMode') THEN
        ALTER TABLE "ScheduledMessage" ADD COLUMN "toolMode" varchar(16) DEFAULT 'auto' NOT NULL;
      END IF;
    END IF;
  END $$;`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "ScheduledMessage_userId_idx" ON "ScheduledMessage" USING btree ("userId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "ScheduledMessage_scheduledAt_idx" ON "ScheduledMessage" USING btree ("scheduledAt")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "ScheduledMessage_status_idx" ON "ScheduledMessage" USING btree ("status")`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "CustomCommand" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "name" text NOT NULL,
    "trigger" varchar(32) NOT NULL,
    "kind" varchar NOT NULL,
    "actionType" varchar NOT NULL,
    "payload" json DEFAULT '{}'::json NOT NULL,
    "icon" text DEFAULT 'zap',
    "color" varchar(7) DEFAULT '#6366f1',
    "description" text DEFAULT '',
    "enabled" boolean DEFAULT true NOT NULL,
    "pinned" boolean DEFAULT false NOT NULL,
    "usageCount" integer DEFAULT 0 NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "CustomCommand_userId_idx" ON "CustomCommand" USING btree ("userId")`
  );
}

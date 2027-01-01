import "server-only";
import type postgres from "postgres";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import type { RunQuery } from "../repair-ddl";

export async function ensureSkillAndAgentTables(
  client: ReturnType<typeof postgres>,
  run: RunQuery
): Promise<void> {
  await run(client`CREATE TABLE IF NOT EXISTS "Skill" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "instructions" text NOT NULL DEFAULT '',
    "icon" text DEFAULT 'sparkles',
    "color" varchar(7) DEFAULT '#6366f1',
    "tools" json DEFAULT '[]'::json NOT NULL,
    "parameters" json DEFAULT '[]'::json NOT NULL,
    "pinned" boolean DEFAULT false NOT NULL,
    "isPublic" boolean DEFAULT false NOT NULL,
    "shareId" text,
    "tags" text[] DEFAULT '{}'::text[] NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(client`ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "skillId" uuid`);
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "mcpServerIds" uuid[] DEFAULT '{}' NOT NULL`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "mcpToolFilter" json DEFAULT '{}'::json NOT NULL`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "version" varchar(20) DEFAULT 'v1' NOT NULL`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "usageCount" integer DEFAULT 0 NOT NULL`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "lastUsedAt" timestamp`
  );
  await run(
    client`ALTER TABLE "Skill" ADD COLUMN IF NOT EXISTS "templateId" text`
  );
  await run(
    client`ALTER TABLE "Skill" DROP CONSTRAINT IF EXISTS "Skill_templateId_fkey"`
  );
  await run(
    client`ALTER TABLE "Skill" ALTER COLUMN "templateId" TYPE text USING "templateId"::text`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "Skill_userId_templateId_key" ON "Skill" ("userId", "templateId") WHERE "templateId" IS NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "SkillTemplate" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "instructions" text NOT NULL DEFAULT '',
    "icon" text DEFAULT 'sparkles',
    "color" varchar(7) DEFAULT '#6366f1',
    "tags" text[] DEFAULT '{}'::text[] NOT NULL,
    "tools" json DEFAULT '[]'::json NOT NULL,
    "parameters" json DEFAULT '[]'::json NOT NULL,
    "isPublic" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Agent" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "name" varchar(100) NOT NULL,
    "description" varchar(500) DEFAULT '',
    "instructions" text NOT NULL DEFAULT '',
    "icon" varchar(50) DEFAULT 'sparkles' NOT NULL,
    "color" varchar(7) DEFAULT '#6366f1' NOT NULL,
    "defaultModelId" text NOT NULL DEFAULT '${DEFAULT_CHAT_MODEL}',
    "skillIds" json DEFAULT '[]'::json NOT NULL,
    "mcpServerIds" json DEFAULT '[]'::json NOT NULL,
    "cloudFileUrls" json DEFAULT '[]'::json NOT NULL,
    "isPublic" boolean DEFAULT false NOT NULL,
    "shareId" text,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "Agent_userId_idx" ON "Agent" USING btree ("userId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Agent_shareId_idx" ON "Agent" USING btree ("shareId")`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "Agent_shareId_key" ON "Agent" USING btree ("shareId") WHERE "shareId" IS NOT NULL`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Agent_userId_createdAt_idx" ON "Agent" USING btree ("userId", "createdAt" DESC)`
  );

  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "temperature" double precision DEFAULT 0.7`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "topP" double precision DEFAULT 0.9`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "maxTokens" integer`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "starterPrompts" json DEFAULT '[]'::json NOT NULL`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "welcomeMessage" text`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "AgentTemplate" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" varchar(100) NOT NULL,
    "description" varchar(500) DEFAULT '',
    "instructions" text NOT NULL DEFAULT '',
    "icon" varchar(50) DEFAULT 'bot' NOT NULL,
    "color" varchar(7) DEFAULT '#6366f1' NOT NULL,
    "defaultModelId" text DEFAULT '${DEFAULT_CHAT_MODEL}' NOT NULL,
    "skillIds" json DEFAULT '[]'::json,
    "mcpServerIds" json DEFAULT '[]'::json,
    "tags" varchar(50)[] DEFAULT '{}' NOT NULL,
    "isPublic" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "AgentTemplate_isPublic_idx" ON "AgentTemplate" USING btree ("isPublic")`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "AgentTemplate_name_key" ON "AgentTemplate" USING btree ("name")`
  );

  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_agent_id" uuid`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_chat_model" text`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_chat_visibility" varchar(10) DEFAULT 'private'`
  );
  await run(
    client`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "show_agent_chat_icons" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "users" DROP COLUMN IF EXISTS "default_ai_mode"`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "UserMemory" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "agentId" uuid REFERENCES "Agent"("id") ON DELETE CASCADE,
    "projectId" uuid REFERENCES "Project"("id") ON DELETE CASCADE,
    "content" text NOT NULL CHECK (char_length("content") > 0 AND char_length("content") <= 2000),
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL,
    CONSTRAINT "UserMemory_scope_check" CHECK (NOT ("agentId" IS NOT NULL AND "projectId" IS NOT NULL))
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "UserMemory_userId_idx" ON "UserMemory" USING btree ("userId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "UserMemory_agentId_idx" ON "UserMemory" USING btree ("agentId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "UserMemory_projectId_idx" ON "UserMemory" USING btree ("projectId")`
  );
  await run(
    client`ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "memoryMode" varchar(10) DEFAULT 'global' NOT NULL`
  );
  await run(
    client`DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='users') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='ghost_memory_enabled') THEN
      ALTER TABLE "users" ADD COLUMN "ghost_memory_enabled" boolean DEFAULT false NOT NULL;
    END IF;
  END IF;
END $$;`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "SkillVersion" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "skillId" uuid NOT NULL,
    "userId" text NOT NULL,
    "versionLabel" varchar(20) DEFAULT 'v1',
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "instructions" text NOT NULL DEFAULT '',
    "icon" text DEFAULT 'sparkles',
    "color" varchar(7) DEFAULT '#6366f1',
    "tags" text[] DEFAULT '{}'::text[] NOT NULL,
    "tools" json DEFAULT '[]'::json NOT NULL,
    "parameters" json DEFAULT '[]'::json NOT NULL,
    "mcpServerIds" json DEFAULT '[]'::json NOT NULL,
    "mcpToolFilter" json DEFAULT '{}'::json NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "SkillVersion_skillId_idx" ON "SkillVersion" USING btree ("skillId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "SkillVersion_userId_idx" ON "SkillVersion" USING btree ("userId")`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "SkillUsage" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "skillId" uuid NOT NULL,
    "userId" text NOT NULL,
    "invocationCount" integer DEFAULT 0 NOT NULL,
    "lastInvokedAt" timestamp,
    "createdAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "SkillUsage_skillId_idx" ON "SkillUsage" USING btree ("skillId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "SkillUsage_userId_idx" ON "SkillUsage" USING btree ("userId")`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "SkillUsage_skillId_userId_key" ON "SkillUsage" USING btree ("skillId", "userId")`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "PluginInstallation" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "pluginId" varchar(64) NOT NULL,
    "version" varchar(20) DEFAULT '1.0.0' NOT NULL,
    "isEnabled" boolean DEFAULT true NOT NULL,
    "settings" json DEFAULT '{}'::json NOT NULL,
    "installedAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "PluginInstallation_userId_pluginId_key" ON "PluginInstallation" ("userId","pluginId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "PluginInstallation_userId_idx" ON "PluginInstallation" USING btree ("userId")`
  );
}

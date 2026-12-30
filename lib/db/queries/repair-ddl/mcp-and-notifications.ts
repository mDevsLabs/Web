import "server-only";
import type postgres from "postgres";
import type { RunQuery } from "../repair-ddl";

export async function ensureMcpAndNotificationTables(
  client: ReturnType<typeof postgres>,
  run: RunQuery
): Promise<void> {
  await run(client`CREATE TABLE IF NOT EXISTS "McpServer" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "icon" text DEFAULT 'server',
    "transport" varchar NOT NULL DEFAULT 'sse',
    "url" text,
    "command" text,
    "args" json DEFAULT '[]'::json NOT NULL,
    "env" json DEFAULT '{}'::json NOT NULL,
    "authType" varchar NOT NULL DEFAULT 'none',
    "authConfig" json DEFAULT '{}'::json NOT NULL,
    "headers" json DEFAULT '{}'::json NOT NULL,
    "isEnabled" boolean DEFAULT true NOT NULL,
    "requireApproval" varchar NOT NULL DEFAULT 'write_only',
    "toolsCache" json DEFAULT '[]'::json NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "McpLog" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "serverId" uuid,
    "serverName" text NOT NULL,
    "toolName" text NOT NULL,
    "chatId" uuid,
    "actionType" varchar NOT NULL DEFAULT 'read',
    "approvalStatus" varchar NOT NULL DEFAULT 'auto_approved',
    "inputPayload" json,
    "outputPayload" json,
    "error" text,
    "durationMs" integer DEFAULT 0,
    "createdAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "Notification" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    "type" varchar NOT NULL,
    "title" text NOT NULL,
    "body" text,
    "link" text,
    "isRead" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "Notification_userId_idx" ON "Notification" USING btree ("userId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Notification_createdAt_idx" ON "Notification" USING btree ("createdAt" DESC)`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_idx" ON "Notification" USING btree ("userId","isRead")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "Notification_userId_type_idx" ON "Notification" USING btree ("userId","type")`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "user_notification_prefs" (
    "userId" text PRIMARY KEY NOT NULL,
    "enabled" boolean DEFAULT false NOT NULL,
    "aiResponse" boolean DEFAULT true NOT NULL,
    "projectCreated" boolean DEFAULT true NOT NULL,
    "mcpCreated" boolean DEFAULT true NOT NULL,
    "mcpAccessRequest" boolean DEFAULT true NOT NULL,
    "news" boolean DEFAULT true NOT NULL,
    "planningTaskCompleted" boolean DEFAULT true NOT NULL,
    "quotaWarning" boolean DEFAULT true NOT NULL,
    "regenerateMode" varchar DEFAULT 'truncate' NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
  await run(
    client`ALTER TABLE "user_notification_prefs" ADD COLUMN IF NOT EXISTS "planningTaskCompleted" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_notification_prefs" ADD COLUMN IF NOT EXISTS "planningTaskFailed" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_notification_prefs" ADD COLUMN IF NOT EXISTS "quotaWarning" boolean DEFAULT true NOT NULL`
  );
  await run(
    client`ALTER TABLE "user_notification_prefs" ADD COLUMN IF NOT EXISTS "regenerateMode" varchar DEFAULT 'truncate' NOT NULL`
  );

  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "lastSyncAt" timestamp`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "lastCallAt" timestamp`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "avgLatencyMs" integer DEFAULT 0 NOT NULL`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "callCount" integer DEFAULT 0 NOT NULL`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "uptimeStatus" varchar(20) DEFAULT 'unknown' NOT NULL`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "timeoutMs" integer DEFAULT 15000 NOT NULL`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "rateLimitPerMin" integer DEFAULT 60 NOT NULL`
  );
  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "toolOverrides" json DEFAULT '{}'::json NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "mcp_server_secret" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "serverId" uuid NOT NULL REFERENCES "McpServer"("id") ON DELETE CASCADE,
    "userId" text NOT NULL,
    "kind" varchar(20) NOT NULL CHECK ("kind" IN ('env','auth','header','arg')),
    "key" text NOT NULL,
    "encryptedValue" text NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    CONSTRAINT "mcp_server_secret_unique" UNIQUE("serverId","kind","key")
  )`);
  await run(client`DO $$
    DECLARE
      c RECORD;
    BEGIN
      FOR c IN
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = current_schema()
          AND rel.relname = 'mcp_server_secret'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) LIKE '%kind%'
          AND pg_get_constraintdef(con.oid) NOT LIKE '%arg%'
      LOOP
        EXECUTE format('ALTER TABLE "mcp_server_secret" DROP CONSTRAINT IF EXISTS %I', c.conname);
      END LOOP;
      BEGIN
        ALTER TABLE "mcp_server_secret"
          ADD CONSTRAINT "mcp_server_secret_kind_check"
          CHECK ("kind" IN ('env','auth','header','arg'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END $$;`);
  await run(
    client`CREATE INDEX IF NOT EXISTS "mcp_server_secret_serverId_idx" ON "mcp_server_secret" USING btree ("serverId")`
  );
  await run(
    client`CREATE INDEX IF NOT EXISTS "mcp_server_secret_userId_idx" ON "mcp_server_secret" USING btree ("userId")`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "mcp_server_secret_unique_idx" ON "mcp_server_secret" USING btree ("serverId","kind","key")`
  );

  await run(
    client`ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "templateId" text`
  );
  await run(
    client`CREATE UNIQUE INDEX IF NOT EXISTS "McpServer_userId_templateId_key" ON "McpServer" ("userId", "templateId") WHERE "templateId" IS NOT NULL`
  );

  await run(client`CREATE TABLE IF NOT EXISTS "user_mcp_prefs" (
    "userId" text PRIMARY KEY NOT NULL,
    "globalKillSwitch" boolean DEFAULT false NOT NULL,
    "defaultRequireApproval" varchar(20) DEFAULT 'write_only' NOT NULL CHECK ("defaultRequireApproval" IN ('always_allow','write_only','ask_permission')),
    "defaultTimeoutMs" integer DEFAULT 15000 NOT NULL,
    "defaultRateLimitPerMin" integer DEFAULT 60 NOT NULL,
    "allowStdio" boolean DEFAULT false NOT NULL,
    "retentionDays" integer DEFAULT 30 NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);

  await run(client`CREATE TABLE IF NOT EXISTS "McpTemplate" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "description" text DEFAULT '',
    "transport" varchar(20) DEFAULT 'sse' NOT NULL,
    "url" text,
    "command" text,
    "args" text,
    "authType" varchar(20) DEFAULT 'none' NOT NULL,
    "icon" text DEFAULT 'server',
    "isPublic" boolean DEFAULT true NOT NULL,
    "tags" text[] DEFAULT '{}'::text[] NOT NULL,
    "createdAt" timestamp DEFAULT now() NOT NULL,
    "updatedAt" timestamp DEFAULT now() NOT NULL
  )`);
}

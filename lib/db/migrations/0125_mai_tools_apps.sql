-- Migration 0125 : mAI 1.0.0 — système central d'applications mAI Tools.
-- Crée App, AppVersion, AppInstallation, AppInstallationSecret, AppAuthorSecret
-- et AppSessionApproval. Toutes les colonnes de propriété utilisateur sont en
-- `text` (`users.id::text`), sans FK vers l'ancienne table `User` (uuid).
-- Préserve intégralement PluginInstallation, UserPlugin, UserPluginSecret,
-- McpServer, IntegrationConnection, Agent, mai_tools_catalog et mai_tool_executions.
-- Idempotente : sûre à rejouer.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "App" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" varchar(96) NOT NULL,
  "ownerUserId" text NOT NULL,
  "kind" varchar(24) DEFAULT 'community' NOT NULL,
  "name" varchar(100) NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "category" varchar(64) DEFAULT 'outils' NOT NULL,
  "icon" jsonb DEFAULT '{"name":"Puzzle","type":"lucide"}'::jsonb NOT NULL,
  "visibility" varchar(16) DEFAULT 'private' NOT NULL,
  "shareToken" varchar(64),
  "reviewStatus" varchar(24) DEFAULT 'draft' NOT NULL,
  "reviewNote" text,
  "reviewedBy" text,
  "reviewedAt" timestamp with time zone,
  "latestVersion" varchar(32) DEFAULT '1.0.0' NOT NULL,
  "publishedVersion" varchar(32),
  "agentId" uuid REFERENCES "Agent"("id") ON DELETE cascade,
  "legacyUserPluginId" uuid,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "App_slug_key" ON "App" USING btree ("slug");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "App_ownerUserId_idx" ON "App" USING btree ("ownerUserId");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "App_visibility_reviewStatus_idx"
  ON "App" USING btree ("visibility", "reviewStatus");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "App_shareToken_key"
  ON "App" USING btree ("shareToken")
  WHERE "shareToken" IS NOT NULL;

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "App_agentId_key"
  ON "App" USING btree ("agentId")
  WHERE "agentId" IS NOT NULL;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AppVersion" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "appId" uuid NOT NULL REFERENCES "App"("id") ON DELETE cascade,
  "version" varchar(32) NOT NULL,
  "manifest" jsonb NOT NULL,
  "permissionsDigest" varchar(64) NOT NULL,
  "changelog" text DEFAULT '' NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "AppVersion_appId_version_key"
  ON "AppVersion" USING btree ("appId", "version");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AppInstallation" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "appKey" varchar(128) NOT NULL,
  "appId" uuid REFERENCES "App"("id") ON DELETE cascade,
  "sourceKind" varchar(24) DEFAULT 'native' NOT NULL,
  "installedVersion" varchar(32) DEFAULT '1.0.0' NOT NULL,
  "pendingUpdateVersion" varchar(32),
  "isEnabled" boolean DEFAULT true NOT NULL,
  "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "toolPolicies" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "revokedPermissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "mcpServerId" uuid REFERENCES "McpServer"("id") ON DELETE set null,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "AppInstallation_userId_appKey_key"
  ON "AppInstallation" USING btree ("userId", "appKey");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "AppInstallation_userId_idx"
  ON "AppInstallation" USING btree ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AppInstallationSecret" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "installationId" uuid NOT NULL REFERENCES "AppInstallation"("id") ON DELETE cascade,
  "userId" text NOT NULL,
  "secretKey" varchar(80) NOT NULL,
  "encryptedValue" text NOT NULL,
  "expiresAt" timestamp with time zone,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "AppInstallationSecret_installationId_secretKey_key"
  ON "AppInstallationSecret" USING btree ("installationId", "secretKey");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "AppInstallationSecret_userId_idx"
  ON "AppInstallationSecret" USING btree ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AppAuthorSecret" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "appId" uuid NOT NULL REFERENCES "App"("id") ON DELETE cascade,
  "ownerUserId" text NOT NULL,
  "secretKey" varchar(80) NOT NULL,
  "encryptedValue" text NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "AppAuthorSecret_appId_secretKey_key"
  ON "AppAuthorSecret" USING btree ("appId", "secretKey");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AppSessionApproval" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "chatId" uuid,
  "runId" uuid,
  "appKey" varchar(128) NOT NULL,
  "toolId" text NOT NULL,
  "grantedPermissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "revokedAt" timestamp with time zone,
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "AppSessionApproval_userId_appKey_toolId_idx"
  ON "AppSessionApproval" USING btree ("userId", "appKey", "toolId");

-- Migration 0150 : Registre d'appareils CLI, racines autorisées, sessions 30 j,
-- défis de connexion navigateur et journal d'audit distant (CLI-D5..D8, D22..D26, SEC-2..4).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliDevice" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "fingerprint" varchar(128) NOT NULL,
  "publicKey" text NOT NULL,
  "name" text NOT NULL,
  "platform" varchar(32) NOT NULL,
  "arch" varchar(32) DEFAULT 'x64' NOT NULL,
  "cliVersion" varchar(32) DEFAULT '1.0.0' NOT NULL,
  "protocolVersion" integer DEFAULT 1 NOT NULL,
  "availabilityMode" varchar(32) DEFAULT 'cli_open_only' NOT NULL,
  "serviceInstalled" boolean DEFAULT false NOT NULL,
  "status" varchar(24) DEFAULT 'offline' NOT NULL,
  "autoApproveMode" varchar(16) DEFAULT 'off' NOT NULL,
  "capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "tunnelUrlEncrypted" text,
  "relaySecretEncrypted" text,
  "lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
  "revokedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CliDevice_fingerprint_key" ON "CliDevice" ("fingerprint");
CREATE INDEX IF NOT EXISTS "CliDevice_userId_idx" ON "CliDevice" ("userId");
CREATE INDEX IF NOT EXISTS "CliDevice_userId_revokedAt_idx" ON "CliDevice" ("userId", "revokedAt");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliDeviceRoot" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "deviceId" uuid NOT NULL REFERENCES "CliDevice"("id") ON DELETE CASCADE,
  "userId" text NOT NULL,
  "canonicalPath" text NOT NULL,
  "label" text,
  "requestedFrom" varchar(16) DEFAULT 'cli' NOT NULL,
  "status" varchar(32) DEFAULT 'approved' NOT NULL,
  "approvedAt" timestamp with time zone,
  "revokedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CliDeviceRoot_deviceId_canonicalPath_key" ON "CliDeviceRoot" ("deviceId", "canonicalPath");
CREATE INDEX IF NOT EXISTS "CliDeviceRoot_deviceId_idx" ON "CliDeviceRoot" ("deviceId");
CREATE INDEX IF NOT EXISTS "CliDeviceRoot_userId_idx" ON "CliDeviceRoot" ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliDeviceSession" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "deviceId" uuid REFERENCES "CliDevice"("id") ON DELETE SET NULL,
  "tokenHash" varchar(64) NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "lastUsedAt" timestamp with time zone DEFAULT now() NOT NULL,
  "revokedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CliDeviceSession_tokenHash_key" ON "CliDeviceSession" ("tokenHash");
CREATE INDEX IF NOT EXISTS "CliDeviceSession_deviceId_idx" ON "CliDeviceSession" ("deviceId");
CREATE INDEX IF NOT EXISTS "CliDeviceSession_userId_idx" ON "CliDeviceSession" ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliBrowserLoginChallenge" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "codeHash" varchar(64) NOT NULL,
  "userCode" varchar(16) NOT NULL,
  "status" varchar(16) DEFAULT 'pending' NOT NULL,
  "deviceName" text,
  "platform" varchar(32),
  "approvedByUserId" text,
  "issuedTokenEncrypted" text,
  "approvedAt" timestamp with time zone,
  "consumedAt" timestamp with time zone,
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CliBrowserLoginChallenge_codeHash_key" ON "CliBrowserLoginChallenge" ("codeHash");
CREATE INDEX IF NOT EXISTS "CliBrowserLoginChallenge_userCode_idx" ON "CliBrowserLoginChallenge" ("userCode");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CliRemoteAudit" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "deviceId" uuid,
  "chatId" uuid,
  "runId" uuid,
  "action" varchar(64) NOT NULL,
  "surface" varchar(16) NOT NULL,
  "result" varchar(16) NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "CliRemoteAudit_deviceId_idx" ON "CliRemoteAudit" ("deviceId");
CREATE INDEX IF NOT EXISTS "CliRemoteAudit_userId_createdAt_idx" ON "CliRemoteAudit" ("userId", "createdAt");

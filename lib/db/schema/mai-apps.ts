import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { agent } from "./core";
import { mcpServer } from "./integrations-and-prefs";

// mAI Tools 1.0.0 — Système central d'applications (migration 0125).
// Convention d'identité canonique : `userId` / `ownerUserId` en `text`
// (`users.id::text`), sans clé étrangère vers l'ancienne table `User` (uuid).
// Les tables historiques (`PluginInstallation`, `UserPlugin`, `McpServer`,
// `IntegrationConnection`, `Agent`) restent intégralement préservées.
// ─────────────────────────────────────────────

export const maiApp = pgTable(
  "App",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "cascade",
    }),
    category: varchar("category", { length: 64 }).notNull().default("outils"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description").notNull().default(""),
    icon: jsonb("icon")
      .$type<{ name?: string; src?: string; type: "image" | "lucide" }>()
      .notNull()
      .default({ name: "Puzzle", type: "lucide" }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", {
      enum: ["community", "bot", "connected"],
      length: 24,
    })
      .notNull()
      .default("community"),
    latestVersion: varchar("latestVersion", { length: 32 })
      .notNull()
      .default("1.0.0"),
    legacyUserPluginId: uuid("legacyUserPluginId"),
    name: varchar("name", { length: 100 }).notNull(),
    ownerUserId: text("ownerUserId").notNull(),
    pendingVersion: varchar("pendingVersion", { length: 32 }),
    publishedVersion: varchar("publishedVersion", { length: 32 }),
    reviewNote: text("reviewNote"),
    reviewStatus: varchar("reviewStatus", {
      enum: ["draft", "pending_review", "published", "rejected"],
      length: 24,
    })
      .notNull()
      .default("draft"),
    reviewedAt: timestamp("reviewedAt", { withTimezone: true }),
    reviewedBy: text("reviewedBy"),
    shareToken: varchar("shareToken", { length: 64 }),
    slug: varchar("slug", { length: 96 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    visibility: varchar("visibility", {
      enum: ["private", "unlisted", "public"],
      length: 16,
    })
      .notNull()
      .default("private"),
  },
  (table) => ({
    agentUniqueIdx: uniqueIndex("App_agentId_key")
      .on(table.agentId)
      .where(sql`${table.agentId} IS NOT NULL`),
    ownerIdx: index("App_ownerUserId_idx").on(table.ownerUserId),
    publicReviewIdx: index("App_visibility_reviewStatus_idx").on(
      table.visibility,
      table.reviewStatus
    ),
    shareTokenUniqueIdx: uniqueIndex("App_shareToken_key")
      .on(table.shareToken)
      .where(sql`${table.shareToken} IS NOT NULL`),
    slugUniqueIdx: uniqueIndex("App_slug_key").on(table.slug),
  })
);

export type MaiApp = InferSelectModel<typeof maiApp>;

export const maiAppVersion = pgTable(
  "AppVersion",
  {
    appId: uuid("appId")
      .notNull()
      .references(() => maiApp.id, { onDelete: "cascade" }),
    changelog: text("changelog").notNull().default(""),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull(),
    permissionsDigest: varchar("permissionsDigest", { length: 64 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
  },
  (table) => ({
    appVersionUniqueIdx: uniqueIndex("AppVersion_appId_version_key").on(
      table.appId,
      table.version
    ),
  })
);

export type MaiAppVersion = InferSelectModel<typeof maiAppVersion>;

export const maiAppInstallation = pgTable(
  "AppInstallation",
  {
    appId: uuid("appId").references(() => maiApp.id, { onDelete: "cascade" }),
    appKey: varchar("appKey", { length: 128 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installedVersion: varchar("installedVersion", { length: 32 })
      .notNull()
      .default("1.0.0"),
    isEnabled: boolean("isEnabled").notNull().default(true),
    mcpServerId: uuid("mcpServerId").references(() => mcpServer.id, {
      onDelete: "set null",
    }),
    pendingUpdateVersion: varchar("pendingUpdateVersion", { length: 32 }),
    revokedPermissions: jsonb("revokedPermissions")
      .$type<string[]>()
      .notNull()
      .default([]),
    settings: jsonb("settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sourceKind: varchar("sourceKind", {
      enum: ["native", "community", "connected", "bot", "mcp"],
      length: 24,
    })
      .notNull()
      .default("native"),
    toolPolicies: jsonb("toolPolicies")
      .$type<
        Record<
          string,
          "always_ask" | "session_allow" | "auto_read" | "auto_write_may"
        >
      >()
      .notNull()
      .default({}),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userAppKeyUniqueIdx: uniqueIndex("AppInstallation_userId_appKey_key").on(
      table.userId,
      table.appKey
    ),
    userIdx: index("AppInstallation_userId_idx").on(table.userId),
  })
);

export type MaiAppInstallation = InferSelectModel<typeof maiAppInstallation>;

export const maiAppInstallationSecret = pgTable(
  "AppInstallationSecret",
  {
    encryptedValue: text("encryptedValue").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installationId: uuid("installationId")
      .notNull()
      .references(() => maiAppInstallation.id, { onDelete: "cascade" }),
    secretKey: varchar("secretKey", { length: 80 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    installKeyUniqueIdx: uniqueIndex(
      "AppInstallationSecret_installationId_secretKey_key"
    ).on(table.installationId, table.secretKey),
    userIdx: index("AppInstallationSecret_userId_idx").on(table.userId),
  })
);

export type MaiAppInstallationSecret = InferSelectModel<
  typeof maiAppInstallationSecret
>;

export const maiAppAuthorSecret = pgTable(
  "AppAuthorSecret",
  {
    appId: uuid("appId")
      .notNull()
      .references(() => maiApp.id, { onDelete: "cascade" }),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    ownerUserId: text("ownerUserId").notNull(),
    secretKey: varchar("secretKey", { length: 80 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    appKeyUniqueIdx: uniqueIndex("AppAuthorSecret_appId_secretKey_key").on(
      table.appId,
      table.secretKey
    ),
  })
);

export type MaiAppAuthorSecret = InferSelectModel<typeof maiAppAuthorSecret>;

export const maiAppSessionApproval = pgTable(
  "AppSessionApproval",
  {
    appKey: varchar("appKey", { length: 128 }).notNull(),
    chatId: uuid("chatId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    grantedPermissions: jsonb("grantedPermissions")
      .$type<string[]>()
      .notNull()
      .default([]),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    runId: uuid("runId"),
    toolId: text("toolId").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    lookupIdx: index("AppSessionApproval_userId_appKey_toolId_idx").on(
      table.userId,
      table.appKey,
      table.toolId
    ),
  })
);

export type MaiAppSessionApproval = InferSelectModel<
  typeof maiAppSessionApproval
>;

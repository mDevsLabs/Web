import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const mcpServer = pgTable(
  "McpServer",
  {
    args: json("args").notNull().default([]),
    authConfig: json("authConfig").notNull().default({}),
    authType: varchar("authType", {
      enum: ["none", "bearer", "basic", "oauth2", "custom_headers"],
    })
      .notNull()
      .default("none"),
    avgLatencyMs: integer("avgLatencyMs").notNull().default(0),
    callCount: integer("callCount").notNull().default(0),
    command: text("command"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    env: json("env").notNull().default({}),
    headers: json("headers").notNull().default({}),
    icon: text("icon").default("server"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    lastCallAt: timestamp("lastCallAt"),
    lastSyncAt: timestamp("lastSyncAt"),
    name: text("name").notNull(),
    rateLimitPerMin: integer("rateLimitPerMin").notNull().default(60),
    requireApproval: varchar("requireApproval", {
      enum: ["always_allow", "ask_permission", "write_only"],
    })
      .notNull()
      .default("write_only"),
    templateId: text("templateId"),
    timeoutMs: integer("timeoutMs").notNull().default(15_000),
    toolOverrides: json("toolOverrides").notNull().default({}),
    toolsCache: json("toolsCache").notNull().default([]),
    transport: varchar("transport", {
      enum: ["sse", "http", "stdio", "websocket"],
    })
      .notNull()
      .default("sse"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    uptimeStatus: varchar("uptimeStatus", { length: 20 })
      .notNull()
      .default("unknown"),
    url: text("url"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userEnabledIdx: index("McpServer_userId_isEnabled_idx").on(
      table.userId,
      table.isEnabled
    ),
    userIdIdx: index("McpServer_userId_idx").on(table.userId),
  })
);

export type McpServer = InferSelectModel<typeof mcpServer>;

export const mcpLog = pgTable(
  "McpLog",
  {
    actionType: varchar("actionType", {
      enum: ["read", "write", "delete", "execute", "other"],
    })
      .notNull()
      .default("read"),
    approvalStatus: varchar("approvalStatus", {
      enum: ["pending", "approved", "denied", "auto_approved"],
    })
      .notNull()
      .default("auto_approved"),
    appId: text("appId"),
    appInstallationId: uuid("appInstallationId"),
    channel: varchar("channel", {
      enum: ["chat", "agent", "plan", "may"],
      length: 16,
    }),
    chatId: uuid("chatId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    durationMs: integer("durationMs").default(0),
    error: text("error"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    inputPayload: json("inputPayload"),
    outputPayload: json("outputPayload"),
    serverId: uuid("serverId").references(() => mcpServer.id, {
      onDelete: "cascade",
    }),
    serverName: text("serverName").notNull(),
    toolName: text("toolName").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    createdAtIdx: index("McpLog_createdAt_idx").on(table.createdAt),
    serverIdIdx: index("McpLog_serverId_idx").on(table.serverId),
    userIdIdx: index("McpLog_userId_idx").on(table.userId),
  })
);

export type McpLog = InferSelectModel<typeof mcpLog>;

export const mcpTemplate = pgTable(
  "McpTemplate",
  {
    args: text("args"),
    authType: varchar("authType", {
      enum: ["none", "bearer", "basic", "oauth2", "custom_headers"],
    }).default("none"),
    command: text("command"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("server"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isPublic: boolean("isPublic").notNull().default(true),
    name: text("name").notNull(),
    tags: text("tags").array().notNull().default([]),
    transport: varchar("transport", {
      enum: ["sse", "http", "stdio", "websocket"],
    }).default("sse"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    url: text("url"),
  },
  (table) => ({
    isPublicIdx: index("McpTemplate_isPublic_idx").on(table.isPublic),
    nameIdx: index("McpTemplate_name_idx").on(table.name),
  })
);
export type McpTemplate = InferSelectModel<typeof mcpTemplate>;

export const mcpServerSecret = pgTable(
  "mcp_server_secret",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    key: text("key").notNull(),
    kind: varchar("kind", {
      enum: ["env", "auth", "header", "arg"],
    }).notNull(),
    serverId: uuid("serverId")
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    kindIdx: index("mcp_server_secret_kind_idx").on(table.kind),
    serverIdIdx: index("mcp_server_secret_serverId_idx").on(table.serverId),
    unique: uniqueIndex("mcp_server_secret_unique_idx").on(
      table.serverId,
      table.kind,
      table.key
    ),
    userIdIdx: index("mcp_server_secret_userId_idx").on(table.userId),
  })
);
export type McpServerSecret = InferSelectModel<typeof mcpServerSecret>;

export const userMcpPrefs = pgTable("user_mcp_prefs", {
  allowStdio: boolean("allowStdio").notNull().default(false),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  defaultRateLimitPerMin: integer("defaultRateLimitPerMin")
    .notNull()
    .default(60),
  defaultRequireApproval: varchar("defaultRequireApproval", {
    enum: ["always_allow", "write_only", "ask_permission"],
  })
    .notNull()
    .default("write_only"),
  defaultTimeoutMs: integer("defaultTimeoutMs").notNull().default(15_000),
  globalKillSwitch: boolean("globalKillSwitch").notNull().default(false),
  retentionDays: integer("retentionDays").notNull().default(30),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});
export type UserMcpPrefs = InferSelectModel<typeof userMcpPrefs>;

export const pluginInstallation = pgTable(
  "PluginInstallation",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installedAt: timestamp("installedAt").notNull().defaultNow(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    pluginId: varchar("pluginId", { length: 64 }).notNull(),
    settings: json("settings").notNull().default({}),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).notNull().default("1.0.0"),
  },
  (table) => ({
    userIdIdx: index("PluginInstallation_userId_idx").on(table.userId),
    userPluginUnique: uniqueIndex("PluginInstallation_userId_pluginId_key").on(
      table.userId,
      table.pluginId
    ),
  })
);

export type PluginInstallation = InferSelectModel<typeof pluginInstallation>;

export const userPlugin = pgTable(
  "UserPlugin",
  {
    apiBaseUrl: text("apiBaseUrl"),
    authorizeUrl: text("authorizeUrl"),
    authType: varchar("authType", { length: 20 }),
    clientId: text("clientId"),
    connectedAccount: text("connectedAccount"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").notNull().default(""),
    hosts: json("hosts").notNull().default([]),
    icon: text("icon").notNull().default("Puzzle"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    kind: varchar("kind", { enum: ["mcp", "oauth"], length: 16 }).notNull(),
    mcpServerId: uuid("mcpServerId"),
    name: text("name").notNull(),
    rateLimitPerMin: integer("rateLimitPerMin").notNull().default(60),
    requireApproval: varchar("requireApproval", { length: 20 })
      .notNull()
      .default("write_only"),
    scopes: text("scopes").notNull().default(""),
    timeoutMs: integer("timeoutMs").notNull().default(15_000),
    tokenUrl: text("tokenUrl"),
    transport: varchar("transport", { length: 16 }),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    url: text("url"),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).notNull().default("1.0.0"),
  },
  (table) => ({
    mcpServerUnique: uniqueIndex("UserPlugin_mcpServerId_key").on(
      table.mcpServerId
    ),
    userIdIdx: index("UserPlugin_userId_idx").on(table.userId),
  })
);

export type UserPlugin = InferSelectModel<typeof userPlugin>;

export const userPluginSecret = pgTable(
  "UserPluginSecret",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    key: text("key").notNull(),
    kind: varchar("kind", {
      enum: ["env", "auth", "header", "arg"],
    }).notNull(),
    pluginId: uuid("pluginId")
      .notNull()
      .references(() => userPlugin.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pluginIdIdx: index("UserPluginSecret_pluginId_idx").on(table.pluginId),
    unique: uniqueIndex("UserPluginSecret_plugin_kind_key").on(
      table.pluginId,
      table.kind,
      table.key
    ),
    userIdIdx: index("UserPluginSecret_userId_idx").on(table.userId),
  })
);

export type UserPluginSecret = InferSelectModel<typeof userPluginSecret>;

export const userPluginAccount = pgTable(
  "UserPluginAccount",
  {
    accessTokenEncrypted: text("accessTokenEncrypted").notNull(),
    accountEmail: text("accountEmail"),
    accountLabel: text("accountLabel"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    displayAlias: text("displayAlias"),
    expiresAt: timestamp("expiresAt", { withTimezone: true }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isPrimary: boolean("isPrimary").notNull().default(false),
    pluginId: uuid("pluginId")
      .notNull()
      .references(() => userPlugin.id, { onDelete: "cascade" }),
    providerAccountId: text("providerAccountId").notNull(),
    refreshTokenEncrypted: text("refreshTokenEncrypted"),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    scopes: text("scopes").notNull().default(""),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pluginProviderAccountUnique: uniqueIndex(
      "UserPluginAccount_pluginId_providerAccountId_key"
    ).on(table.pluginId, table.providerAccountId),
    userPluginIdx: index("UserPluginAccount_userId_pluginId_idx").on(
      table.userId,
      table.pluginId
    ),
  })
);

export type UserPluginAccount = InferSelectModel<typeof userPluginAccount>;

export const integrationConnection = pgTable(
  "IntegrationConnection",
  {
    accessToken: text("accessToken").notNull(),
    accountEmail: text("accountEmail"),
    accountLabel: text("accountLabel"),
    authKind: varchar("authKind", { length: 24 }).notNull().default("token"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    displayAlias: text("displayAlias"),
    enabledServices: jsonb("enabledServices")
      .$type<string[]>()
      .notNull()
      .default([]),
    expiresAt: timestamp("expiresAt"),
    grantedScopeMeta: jsonb("grantedScopeMeta")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installationId: text("installationId"),
    isPrimary: boolean("isPrimary").notNull().default(true),
    lastRefreshedAt: timestamp("lastRefreshedAt"),
    lastSyncAt: timestamp("lastSyncAt", { withTimezone: true }),
    lastSyncError: text("lastSyncError"),
    needsReconnect: boolean("needsReconnect").notNull().default(false),
    provider: varchar("provider", {
      enum: [
        "airtable",
        "asana",
        "brave",
        "brevo",
        "cloudflare",
        "discord",
        "dockerhub",
        "exchange-rate",
        "github",
        "google",
        "google-maps",
        "huggingface",
        "jira",
        "linear",
        "make",
        "mapbox",
        "neon",
        "notion",
        "npm",
        "posthog",
        "resend",
        "sentry",
        "sonarcloud",
        "stripe",
        "supabase",
        "todoist",
        "twilio",
        "upstash",
        "vercel",
        "youtube",
        "zapier",
      ] as const,
    }).notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refreshToken: text("refreshToken"),
    revokedAt: timestamp("revokedAt"),
    scopes: text("scopes").notNull().default(""),
    syncCursor: jsonb("syncCursor")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    accountUnique: uniqueIndex(
      "IntegrationConnection_userId_provider_accountId_key"
    ).on(table.userId, table.provider, table.providerAccountId),
    githubInstallationActiveUnique: uniqueIndex(
      "IntegrationConnection_github_installation_active_key"
    )
      .on(table.installationId)
      .where(
        sql`${table.installationId} IS NOT NULL AND ${table.revokedAt} IS NULL`
      ),
    providerIdx: index("IntegrationConnection_userId_provider_idx").on(
      table.userId,
      table.provider
    ),
    userIdIdx: index("IntegrationConnection_userId_idx").on(table.userId),
  })
);
export type IntegrationConnection = InferSelectModel<
  typeof integrationConnection
>;

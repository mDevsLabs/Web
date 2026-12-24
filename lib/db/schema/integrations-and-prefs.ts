import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import type { SummarySource } from "@/lib/search/summary-stream";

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
    // Slug du modèle MCP d'origine (ex : « github »), vide pour un serveur
    // ajouté à la main. Unique par utilisateur : installer deux fois le même
    // modèle réutilise le serveur existant (voir lib/mcp-templates/install).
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
    // Rattachement mAI Tools & audit unifié (migration 0124).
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

export const notification = pgTable(
  "Notification",
  {
    body: text("body"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    dedupeKey: text("dedupeKey"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isRead: boolean("isRead").notNull().default(false),
    link: text("link"),
    // Origine de l'événement : l'application qui l'a produit. `mai` par
    // défaut — une notification créée sans origine explicite est une
    // notification mAI, comme avant l'unification.
    origin: varchar("origin", { length: 20 }).notNull().default("mai"),
    sourceId: text("sourceId"),
    // Charge utile propre à la source (acteur, url, conversation, vignette…).
    sourceMeta: jsonb("sourceMeta"),
    title: text("title").notNull(),
    type: varchar("type", {
      enum: [
        "ai_response",
        "project_created",
        "mcp_created",
        "mcp_access_request",
        "news",
        "planning_task_completed",
        "project_member_joined",
        "quota_warning",
        "agent_run_finished",
        "agent_run_failed",
        "agent_approval_required",
        "agent_user_input_required",
        "vibe_like",
        "vibe_repost",
        "vibe_reply",
        "vibe_mention",
        "vibe_quote",
        "vibe_follow",
        "vibe_dm",
        "vibe_ai_digest",
        "vibe_system",
        "quizzly_reminder",
        "quizzly_league",
        "quizzly_gift",
        "quizzly_streak",
        "may_urgent_alert",
        "may_approval_required",
        "may_security_notice",
        "may_catchup",
      ],
    }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    createdAtIdx: index("Notification_createdAt_idx").on(table.createdAt),
    dedupeUnique: uniqueIndex("Notification_userId_dedupeKey_key").on(
      table.userId,
      table.dedupeKey
    ),
    // Un seul événement par (origine, identifiant source) : c'est ce qui
    // rend la réplication idempotente. L'index est PARTIEL : les
    // notifications natives de mAI n'ont pas de `sourceId`, et un index
    // unique complet les refuserait (deux `NULL` sont distincts en SQL
    // pour un index, mais pas pour une contrainte `UNIQUE`).
    originSourceUnique: uniqueIndex("Notification_origin_sourceId_key")
      .on(table.origin, table.sourceId)
      .where(sql`${table.sourceId} is not null`),
    userIdIdx: index("Notification_userId_idx").on(table.userId),
    userOriginCreatedIdx: index("Notification_userId_origin_createdAt_idx").on(
      table.userId,
      table.origin,
      table.createdAt
    ),
    userReadIdx: index("Notification_userId_isRead_idx").on(
      table.userId,
      table.isRead
    ),
    userTypeIdx: index("Notification_userId_type_idx").on(
      table.userId,
      table.type
    ),
  })
);

export type Notification = InferSelectModel<typeof notification>;

export const userNotificationPrefs = pgTable("user_notification_prefs", {
  // Canaux Agent : in-app est toujours actif pour les événements importants ;
  // email et push restent désactivés tant que l'infrastructure mAI n'est pas
  // confirmée (aucune clé utilisateur, jamais les connexions Gmail).
  agentApprovalRequired: boolean("agentApprovalRequired")
    .notNull()
    .default(true),
  agentEmailEnabled: boolean("agentEmailEnabled").notNull().default(false),
  agentPushEnabled: boolean("agentPushEnabled").notNull().default(false),
  agentRunFailed: boolean("agentRunFailed").notNull().default(true),
  agentRunFinished: boolean("agentRunFinished").notNull().default(true),
  agentUserInputRequired: boolean("agentUserInputRequired")
    .notNull()
    .default(true),
  aiResponse: boolean("aiResponse").notNull().default(true),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  emailDigestFrequency: varchar("emailDigestFrequency", {
    enum: ["off", "daily", "weekly"],
    length: 16,
  })
    .notNull()
    .default("off"),
  enabled: boolean("enabled").notNull().default(false),
  lastDigestSentAt: timestamp("lastDigestSentAt"),
  mcpAccessRequest: boolean("mcpAccessRequest").notNull().default(true),
  mcpCreated: boolean("mcpCreated").notNull().default(true),
  news: boolean("news").notNull().default(true),
  planningTaskCompleted: boolean("planningTaskCompleted")
    .notNull()
    .default(true),
  projectCreated: boolean("projectCreated").notNull().default(true),
  pushEnabled: boolean("pushEnabled").notNull().default(false),
  quotaWarning: boolean("quotaWarning").notNull().default(true),
  regenerateMode: varchar("regenerateMode", {
    enum: ["truncate", "fork"],
  })
    .notNull()
    .default("truncate"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type UserNotificationPrefs = InferSelectModel<
  typeof userNotificationPrefs
>;

/**
 * Souscriptions Web Push par navigateur/appareil.
 * Les clés `p256dh`/`auth` sont chiffrées au repos via `MCP_ENCRYPTION_KEY`.
 */
export const pushSubscription = pgTable(
  "push_subscriptions",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    disabledAt: timestamp("disabled_at"),
    endpoint: text("endpoint").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    keysEncrypted: text("keys_encrypted").notNull(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    endpointUniqueIdx: uniqueIndex("push_subscriptions_endpoint_key").on(
      table.endpoint
    ),
    userIdx: index("push_subscriptions_user_id_idx").on(table.userId),
  })
);

export type PushSubscriptionRow = InferSelectModel<typeof pushSubscription>;

/**
 * Alertes de veille mAI Search (exécution événementielle QStash uniquement).
 */
export const maiSearchAlert = pgTable(
  "mai_search_alerts",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    enabled: boolean("enabled").notNull().default(true),
    frequency: varchar("frequency", {
      enum: ["daily", "weekly"],
      length: 16,
    })
      .notNull()
      .default("daily"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lang: varchar("lang", { length: 16 }).notNull().default("fr"),
    lastDigestHashes: jsonb("last_digest_hashes")
      .$type<string[]>()
      .notNull()
      .default([]),
    lastDigestPreview: jsonb("last_digest_preview")
      .$type<Array<{ title: string; url: string }>>()
      .notNull()
      .default([]),
    lastRunAt: timestamp("last_run_at"),
    nextRunAt: timestamp("next_run_at").notNull(),
    pauseReason: text("pause_reason"),
    query: text("query").notNull(),
    resultCount: integer("result_count").notNull().default(10),
    sources: jsonb("sources")
      .$type<string[]>()
      .notNull()
      .default(["web", "news"]),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Europe/Paris"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    nextRunEnabledIdx: index("mai_search_alerts_next_run_enabled_idx")
      .on(table.nextRunAt)
      .where(sql`${table.enabled} = true`),
    userIdx: index("mai_search_alerts_user_id_idx").on(table.userId),
  })
);

export type MaiSearchAlertRow = InferSelectModel<typeof maiSearchAlert>;

export const userPreferences = pgTable("user_preferences", {
  // Préférences de compaction automatique de contexte (migration 0147).
  autoCompactEnabled: boolean("autoCompactEnabled").notNull().default(true),
  autoCompactThresholdPct: integer("autoCompactThresholdPct")
    .notNull()
    .default(80),
  customInstructions: text("customInstructions").notNull().default(""),
  customInstructionsEnabled: boolean("customInstructionsEnabled")
    .notNull()
    .default(false),
  defaultAgentId: uuid("defaultAgentId"),
  // Application ouverte par défaut (menu favori) : mAI, Site, Vibe ou Code.
  // Catalogue et normalisation fail-safe : lib/apps/catalog.ts.
  defaultApp: varchar("defaultApp", { length: 20 }).notNull().default("mai"),
  defaultAudioModel: text("defaultAudioModel")
    .notNull()
    .default("heygen/heygen-voice-1-turbo:free"),
  defaultAudioSpeed: doublePrecision("defaultAudioSpeed")
    .notNull()
    .default(1.0),
  defaultAudioVoice: varchar("defaultAudioVoice", { length: 100 })
    .notNull()
    .default("nadine"),
  defaultChatModel: text("defaultChatModel"),
  defaultChatVisibility: varchar("defaultChatVisibility", { length: 20 })
    .notNull()
    .default("private"),
  // Mode ouvert au clic sur Création ; les anciennes préférences restent valides.
  defaultCreationMode: varchar("defaultCreationMode", { length: 20 })
    .notNull()
    .default("image"),
  // Locale BCP-47 de la dictée vocale ; `auto` = langue du navigateur.
  // Liste de référence et repli : lib/i18n/languages.ts.
  defaultDictationLanguage: varchar("defaultDictationLanguage", { length: 20 })
    .notNull()
    .default("auto"),
  defaultImageModel: text("defaultImageModel")
    .notNull()
    .default("black-forest-labs/flux-1.1-pro"),
  defaultImageSize: varchar("defaultImageSize", { length: 50 })
    .notNull()
    .default("1024x1024"),
  defaultTemperature: doublePrecision("defaultTemperature")
    .notNull()
    .default(0.7),
  defaultTopP: doublePrecision("defaultTopP").notNull().default(0.9),
  // Cible DeepL du bouton « Traduire » sur une réponse de l'IA.
  defaultTranslationLanguage: varchar("defaultTranslationLanguage", {
    length: 10,
  })
    .notNull()
    .default("EN"),
  ghostMemoryEnabled: boolean("ghostMemoryEnabled").notNull().default(false),
  // Police de lecture des Pages (migration 0080). Elle ne se copie pas sur
  // le document : le texte sans marque la suit, y compris sur une page déjà
  // écrite. Une valeur illisible vaut « sans ».
  pagesDefaultFont: varchar("pagesDefaultFont", { length: 10 })
    .notNull()
    .default("sans"),
  // Modèle et consigne copiés sur chaque page nouvelle (migration 0076).
  // Un modèle vide laisse la page suivre le modèle du compte. La consigne
  // vide signifie « pas de consigne propre ».
  pagesDefaultModel: text("pagesDefaultModel"),
  pagesDefaultPrompt: text("pagesDefaultPrompt").notNull().default(""),
  reasoningLevel: varchar("reasoningLevel", { enum: REASONING_LEVELS })
    .notNull()
    .default("medium"),
  // Préférences de recherche mAI Search (migration 0062).
  // Langue de l'encyclopédie et des recherches (fr | en | de | es | it) :
  // normalisée par `normalizeMaiSearchLanguage`, une valeur illisible vaut
  // « fr ».
  searchLanguage: varchar("searchLanguage", { length: 10 })
    .notNull()
    .default("fr"),
  // Nombre de résultats renvoyés par une recherche (5 à 25). La borne
  // supérieure existe aussi comme contrainte en base : un client qui
  // triche ne doit pas pouvoir siphonner le quota du moteur.
  searchResultCount: integer("searchResultCount").notNull().default(10),
  // Filtre de sécurité des résultats (low | medium | strict) : même
  // vocabulaire que le filtre de contenu de Vibe.
  searchSafetyLevel: varchar("searchSafetyLevel", { length: 20 })
    .notNull()
    .default("medium"),
  // Sources activées dans mAI Search (web, news, images, videos,
  // wikipedia, github, arxiv). Une liste illisible ou vide vaut TOUTES les
  // sources : ne rien chercher n'est jamais l'intention d'un réglage
  // corrompu.
  searchSources: jsonb("searchSources")
    .notNull()
    .default([
      "web",
      "news",
      "images",
      "videos",
      "wikipedia",
      "github",
      "arxiv",
    ] as MaiSearchSourceKey[]),
  // Modèle de synthèse par défaut dans mAI Search (migration 0098).
  // Null signifie « modèle souverain par défaut (mAI-2.5 Omni) ».
  searchSummaryModel: text("searchSummaryModel"),
  showAgentChatIcons: boolean("showAgentChatIcons").notNull().default(true),
  theme: varchar("theme", { length: 10 }).notNull().default("system"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type UserPreferences = InferSelectModel<typeof userPreferences>;

// Tables historiques des catalogues de modèles, alimentées par d'anciens
// fichiers de seed supprimés. Les catalogues sont désormais statiques et
// versionnés (lib/skill-templates, lib/mcp-templates) : ces tables ne sont plus
// lues ni écrites, et sont conservées uniquement pour ne pas casser les
// environnements existants (voir migration 0019).
export const skillTemplate = pgTable(
  "SkillTemplate",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(true),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    tags: text("tags").array().notNull().default([]),
    tools: json("tools").notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    isPublicIdx: index("SkillTemplate_isPublic_idx").on(table.isPublic),
    nameIdx: index("SkillTemplate_name_idx").on(table.name),
  })
);
export type SkillTemplate = InferSelectModel<typeof skillTemplate>;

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

// Plugin créé par l'utilisateur (migration 0070).
//
// Le catalogue `lib/plugins` reste la liste des plugins mAI. Cette table porte
// ce que le compte ajoute lui-même : un serveur MCP distant, ou une application
// OAuth dont il fournit les URL et le client. Les secrets (jeton bearer, secret
// client, jeton d'accès) ne sont pas ici : ils vivent chiffrés dans
// `UserPluginSecret`, ou, pour un serveur MCP, dans `mcp_server_secret`.
//
// `mcpServerId` relie le plugin au serveur déjà exécuté par le moteur MCP. Les
// Skills qui citent cet identifiant continuent de le trouver. La migration
// recopie chaque `McpServer` existant dans une ligne de cette table.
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

// Comptes OAuth multiples rattachés à un même plugin personnel (migration 0147).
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

// Connexion d'un compte à une application externe (GitHub, Google Maps,
// YouTube, et les autres connecteurs à jeton). Les jetons sont chiffrés
// (AES-256-GCM, lib/mcp/encryption.ts) ; les
// métadonnées servant à décider un rafraîchissement restent en clair, parce que
// cette lecture se produit à chaque appel d'outil et ne doit pas faire du coffre
// un chemin chaud. `providerAccountId` garde le schéma prêt pour plusieurs
// comptes par fournisseur sans seconde migration destructive.
export const integrationConnection = pgTable(
  "IntegrationConnection",
  {
    accessToken: text("accessToken").notNull(),
    accountEmail: text("accountEmail"),
    accountLabel: text("accountLabel"),
    authKind: varchar("authKind", { length: 24 }).notNull().default("token"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    // Nom personnalisé attribué par l'utilisateur (migration 0147).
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
    // Colonne `varchar` : ajouter un fournisseur ne demande AUCUNE migration.
    // La liste sert au typage Drizzle ; un identifiant hors liste serait de
    // toute façon rejeté par `getIntegrationProvider`.
    provider: varchar("provider", {
      enum: [
        "airtable",
        "asana",
        "brave",
        "brevo",
        "canva",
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

export const userForm = pgTable(
  "UserForm",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    endDate: timestamp("endDate"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("isActive").notNull().default(true),
    name: text("name").notNull(),
    options: jsonb("options")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    questions: jsonb("questions")
      .$type<
        Array<{
          id: string;
          title: string;
          description?: string;
          type: "text" | "single_choice" | "multi_choice" | "rating";
          options?: string[];
          required?: boolean;
        }>
      >()
      .notNull()
      .default([]),
    startDate: timestamp("startDate").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    activeIdx: index("UserForm_isActive_idx").on(table.isActive),
    datesIdx: index("UserForm_startDate_endDate_idx").on(
      table.startDate,
      table.endDate
    ),
  })
);

export type UserForm = InferSelectModel<typeof userForm>;

export const userFormResponse = pgTable(
  "UserFormResponse",
  {
    answers: jsonb("answers")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    formId: uuid("formId")
      .notNull()
      .references(() => userForm.id, { onDelete: "cascade" }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    rewardAppliedAt: timestamp("rewardAppliedAt"),
    rewardResetApplied: boolean("rewardResetApplied").notNull().default(false),
    rewardType: varchar("rewardType", { length: 20 }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    formUserKey: uniqueIndex("UserFormResponse_formId_userId_key").on(
      table.formId,
      table.userId
    ),
    userIdx: index("UserFormResponse_userId_idx").on(table.userId),
  })
);

export type UserFormResponse = InferSelectModel<typeof userFormResponse>;

// ─────────────────────────────────────────────
// mAI Search (migration 0060) : requêtes, résultats et retours utilisateurs
// ─────────────────────────────────────────────
export const maiSearchQuery = pgTable(
  "MaiSearchQuery",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pinned: boolean("pinned").notNull().default(false),
    query: text("query").notNull(),
    reasoning: text("reasoning"),
    resultsCount: integer("resultsCount").notNull().default(0),
    summary: text("summary"),
    // Sources réellement citées : sans elles, rouvrir une synthèse historique
    // afficherait des [Source n] non cliquables.
    summarySources: jsonb("summarySources").$type<SummarySource[]>(),
    title: text("title"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    vote: varchar("vote", { length: 10 }),
  },
  (table) => ({
    userCreatedIdx: index("MaiSearchQuery_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("MaiSearchQuery_userId_idx").on(table.userId),
  })
);

export type MaiSearchQuery = InferSelectModel<typeof maiSearchQuery>;

// Périodes de maintenance planifiées et d'urgence (migration 0085).
// Une fenêtre active (isActive=true et startAt <= NOW() < endAt) bloque
// l'accès à l'ensemble du site et des APIs avec une page de maintenance dédiée.
// ─────────────────────────────────────────────
export const maintenanceWindow = pgTable(
  "MaintenanceWindow",
  {
    accessCode: varchar("accessCode", { length: 100 }).notNull().default(""),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description").default(""),
    endAt: timestamp("endAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("isActive").notNull().default(true),
    name: varchar("name", { length: 150 }).notNull(),
    startAt: timestamp("startAt", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    activeRangeIdx: index("MaintenanceWindow_active_range_idx").on(
      table.isActive,
      table.startAt,
      table.endAt
    ),
  })
);

export type MaintenanceWindow = InferSelectModel<typeof maintenanceWindow>;

// ─────────────────────────────────────────────
// Codes de vérification OTP (Migration Val Town SQLite -> Neon PostgreSQL)
// ─────────────────────────────────────────────
export const verificationCodes = pgTable(
  "verification_codes",
  {
    action: text("action").notNull(),
    attempts: integer("attempts").notNull().default(0),
    code: text("code").notNull(),
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    emailIdx: index("verification_codes_email_idx").on(table.email),
    pk: primaryKey({ columns: [table.email, table.action] }),
  })
);

export type VerificationCode = InferSelectModel<typeof verificationCodes>;

export const cronTicks = pgTable("cron_ticks", {
  lastError: text("last_error"),
  lastFinishedAt: timestamp("last_finished_at", { withTimezone: true }),
  lastStartedAt: timestamp("last_started_at", { withTimezone: true }),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  name: text("name").primaryKey(),
  nextRunAt: timestamp("next_run_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type CronTickRow = InferSelectModel<typeof cronTicks>;

// ─────────────────────────────────────────────

export const subscriptionBillingProfile = pgTable(
  "subscription_billing_profiles",
  {
    addressLine1: text("address_line_1").notNull(),
    addressLine2: text("address_line_2"),
    city: text("city").notNull(),
    company: text("company"),
    contactEmail: text("contact_email").notNull(),
    country: text("country").notNull().default("France"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    currency: text("currency").notNull().default("EUR"),
    fullName: text("full_name").notNull(),
    id: serial("id").primaryKey().notNull(),
    lastPlan: text("last_plan"),
    lastPriceLabel: text("last_price_label"),
    paymentMethod: text("payment_method").notNull().default("code"),
    phone: text("phone"),
    postalCode: text("postal_code").notNull(),
    taxId: text("tax_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("user_id").notNull().unique(),
  }
);

export type SubscriptionBillingProfile = InferSelectModel<
  typeof subscriptionBillingProfile
>;

// ─────────────────────────────────────────────

export const internalModelConfig = pgTable("InternalModelConfig", {
  description: text("description"),
  key: varchar("key", { length: 48 }).primaryKey().notNull(),
  label: text("label").notNull(),
  openrouterModelId: text("openrouterModelId"),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedBy: text("updatedBy"),
});

export type InternalModelConfigRow = InferSelectModel<
  typeof internalModelConfig
>;

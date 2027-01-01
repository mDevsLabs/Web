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

export const notification = pgTable(
  "Notification",
  {
    body: text("body"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    dedupeKey: text("dedupeKey"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isRead: boolean("isRead").notNull().default(false),
    link: text("link"),
    origin: varchar("origin", { length: 20 }).notNull().default("mai"),
    sourceId: text("sourceId"),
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
        "planning_task_failed",
        "project_member_joined",
        "project_invited",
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
        "may_task_completed",
        "may_task_failed",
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
  planningTaskFailed: boolean("planningTaskFailed").notNull().default(true),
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
  autoCompactEnabled: boolean("autoCompactEnabled").notNull().default(true),
  autoCompactThresholdPct: integer("autoCompactThresholdPct")
    .notNull()
    .default(80),
  customInstructions: text("customInstructions").notNull().default(""),
  customInstructionsEnabled: boolean("customInstructionsEnabled")
    .notNull()
    .default(false),
  defaultAgentId: uuid("defaultAgentId"),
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
  defaultCreationMode: varchar("defaultCreationMode", { length: 20 })
    .notNull()
    .default("image"),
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
  defaultTranslationLanguage: varchar("defaultTranslationLanguage", {
    length: 10,
  })
    .notNull()
    .default("EN"),
  ghostMemoryEnabled: boolean("ghostMemoryEnabled").notNull().default(false),
  pagesDefaultFont: varchar("pagesDefaultFont", { length: 10 })
    .notNull()
    .default("sans"),
  pagesDefaultModel: text("pagesDefaultModel"),
  pagesDefaultPrompt: text("pagesDefaultPrompt").notNull().default(""),
  reasoningLevel: varchar("reasoningLevel", { enum: REASONING_LEVELS })
    .notNull()
    .default("medium"),
  searchLanguage: varchar("searchLanguage", { length: 10 })
    .notNull()
    .default("fr"),
  searchResultCount: integer("searchResultCount").notNull().default(10),
  searchSafetyLevel: varchar("searchSafetyLevel", { length: 20 })
    .notNull()
    .default("medium"),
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
  searchSummaryModel: text("searchSummaryModel"),
  showAgentChatIcons: boolean("showAgentChatIcons").notNull().default(true),
  theme: varchar("theme", { length: 10 }).notNull().default("system"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type UserPreferences = InferSelectModel<typeof userPreferences>;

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

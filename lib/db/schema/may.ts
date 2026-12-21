import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
  DEFAULT_MAY_WRITE_CATEGORIES,
  MAY_EMOJI_LEVELS,
  MAY_LIFECYCLE_STATES,
  MAY_PROACTIVITY_LEVELS,
  MAY_REACTIONS_MODES,
  MAY_RESPONSE_LENGTHS,
  MAY_TONES,
  type MayBriefingSource,
  type MayConnectorAlertPrefs,
  type MayConnectorWriteCategoriesConfig,
  type MayWriteCategoriesConfig,
} from "@/lib/may/contracts";
import { agentRun, userMemory } from "./agent-runtime-and-apps";
import { chat } from "./core";

/**
 * Tables dédiées au mode May (migration 0133_may_core.sql).
 *
 * Conventions 1.0.0 :
 * - `userId` en `text` (`users.id::text`), jamais de FK vers l'ancienne table `User` uuid.
 * - Clés d'idempotence uniques pour tout message proactif et briefing.
 * - Index unique partiel sur `Chat(userId) WHERE mode = 'may'` posé côté `core.ts`.
 */

export const mayFeatureFlag = pgTable(
  "MayFeatureFlag",
  {
    enabled: boolean("enabled").notNull().default(true),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    note: text("note"),
    scope: varchar("scope", {
      enum: ["global", "tier", "user"],
      length: 16,
    }).notNull(),
    targetKey: text("targetKey").notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedBy: text("updatedBy"),
  },
  (table) => ({
    scopeTargetUnique: uniqueIndex("MayFeatureFlag_scope_targetKey_key").on(
      table.scope,
      table.targetKey
    ),
  })
);

export type MayFeatureFlag = InferSelectModel<typeof mayFeatureFlag>;

export const maySettings = pgTable("MaySettings", {
  connectorAlertPrefs: jsonb("connectorAlertPrefs")
    .$type<MayConnectorAlertPrefs>()
    .notNull()
    .default(DEFAULT_MAY_CONNECTOR_ALERT_PREFS),
  connectorWriteCategories: jsonb("connectorWriteCategories")
    .$type<MayConnectorWriteCategoriesConfig>()
    .notNull()
    .default(DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .notNull()
    .defaultNow(),
  displayName: varchar("displayName", { length: 40 }),
  emojiLevel: varchar("emojiLevel", {
    enum: MAY_EMOJI_LEVELS,
    length: 20,
  })
    .notNull()
    .default("balanced"),
  frozenAt: timestamp("frozenAt", { withTimezone: true }),
  graceEndsAt: timestamp("graceEndsAt", { withTimezone: true }),
  graceReminderSentAt: timestamp("graceReminderSentAt", { withTimezone: true }),
  lastOpenedDate: varchar("lastOpenedDate", { length: 10 }),
  lifecycleState: varchar("lifecycleState", {
    enum: MAY_LIFECYCLE_STATES,
    length: 24,
  })
    .notNull()
    .default("active"),
  mayReactionsMode: varchar("mayReactionsMode", {
    enum: MAY_REACTIONS_MODES,
    length: 20,
  })
    .notNull()
    .default("discreet"),
  onboardingCompletedAt: timestamp("onboardingCompletedAt", {
    withTimezone: true,
  }),
  proactivityLevel: varchar("proactivityLevel", {
    enum: MAY_PROACTIVITY_LEVELS,
    length: 20,
  })
    .notNull()
    .default("balanced"),
  quotaAlertPercent: integer("quotaAlertPercent").notNull().default(80),
  quotaAlertWeekStart: varchar("quotaAlertWeekStart", { length: 16 }),
  responseLength: varchar("responseLength", {
    enum: MAY_RESPONSE_LENGTHS,
    length: 20,
  })
    .notNull()
    .default("balanced"),
  timezone: varchar("timezone", { length: 64 })
    .notNull()
    .default("Europe/Paris"),
  tone: varchar("tone", {
    enum: MAY_TONES,
    length: 24,
  })
    .notNull()
    .default("warm_natural"),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .notNull()
    .defaultNow(),
  userId: text("userId").primaryKey().notNull(),
  writeCategories: jsonb("writeCategories")
    .$type<MayWriteCategoriesConfig>()
    .notNull()
    .default(DEFAULT_MAY_WRITE_CATEGORIES),
});

export type MaySettings = InferSelectModel<typeof maySettings>;

export const mayInterest = pgTable(
  "MayInterest",
  {
    confidence: doublePrecision("confidence").notNull().default(1),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    label: text("label").notNull(),
    memoryId: uuid("memoryId").references(() => userMemory.id, {
      onDelete: "set null",
    }),
    negativeFeedbackCount: integer("negativeFeedbackCount")
      .notNull()
      .default(0),
    normalizedKey: text("normalizedKey").notNull(),
    origin: varchar("origin", {
      enum: ["declared", "inferred", "manual"],
      length: 20,
    })
      .notNull()
      .default("declared"),
    sourceMessageDate: timestamp("sourceMessageDate", { withTimezone: true }),
    sourceMessageExcerpt: text("sourceMessageExcerpt"),
    sourceMessageId: text("sourceMessageId"),
    status: varchar("status", {
      enum: ["active", "suppressed"],
      length: 20,
    })
      .notNull()
      .default("active"),
    suppressedAt: timestamp("suppressedAt", { withTimezone: true }),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userKeyUnique: uniqueIndex("MayInterest_userId_normalizedKey_key").on(
      table.userId,
      table.normalizedKey
    ),
    userStatusIdx: index("MayInterest_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type MayInterest = InferSelectModel<typeof mayInterest>;

export const mayBriefing = pgTable(
  "MayBriefing",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    error: text("error"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    idempotencyKey: text("idempotencyKey").notNull(),
    kind: varchar("kind", { enum: ["daily", "catchup"], length: 16 })
      .notNull()
      .default("daily"),
    localDate: varchar("localDate", { length: 10 }).notNull(),
    messageId: text("messageId"),
    periodEnd: varchar("periodEnd", { length: 10 }),
    periodStart: varchar("periodStart", { length: 10 }),
    pluginReviewId: uuid("pluginReviewId"),
    sources: jsonb("sources")
      .$type<MayBriefingSource[]>()
      .notNull()
      .default([]),
    status: varchar("status", {
      enum: ["claimed", "generating", "completed", "failed", "skipped_quota"],
      length: 20,
    })
      .notNull()
      .default("claimed"),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Europe/Paris"),
    tokensUsed: integer("tokensUsed").notNull().default(0),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    idempotencyUnique: uniqueIndex("MayBriefing_idempotencyKey_key").on(
      table.idempotencyKey
    ),
    userDateUnique: uniqueIndex("MayBriefing_userId_localDate_key").on(
      table.userId,
      table.localDate
    ),
    userStatusIdx: index("MayBriefing_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type MayBriefing = InferSelectModel<typeof mayBriefing>;

export const mayPluginReview = pgTable(
  "MayPluginReview",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    idempotencyKey: text("idempotencyKey").notNull(),
    messageId: text("messageId"),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    snapshotHash: varchar("snapshotHash", { length: 64 }).notNull(),
    status: varchar("status", {
      enum: ["silent", "reported", "failed"],
      length: 20,
    })
      .notNull()
      .default("silent"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    idempotencyUnique: uniqueIndex("MayPluginReview_idempotencyKey_key").on(
      table.idempotencyKey
    ),
    userCreatedIdx: index("MayPluginReview_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayPluginReview = InferSelectModel<typeof mayPluginReview>;

export const mayPluginFinding = pgTable(
  "MayPluginFinding",
  {
    appKey: text("appKey").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    detail: text("detail").notNull(),
    findingType: varchar("findingType", {
      enum: [
        "update",
        "new_matching_interest",
        "security",
        "permission_expanded",
        "broken",
        "unused",
      ],
      length: 32,
    }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pluginName: text("pluginName").notNull(),
    proposedAction: jsonb("proposedAction").$type<{
      kind: "install" | "update" | "disable" | "review_permissions";
      label: string;
      requiresApproval: boolean;
    } | null>(),
    reportStatus: varchar("reportStatus", {
      enum: [
        "pending",
        "in_briefing",
        "immediate_sent",
        "resolved",
        "dismissed",
      ],
      length: 24,
    })
      .notNull()
      .default("pending"),
    reviewId: uuid("reviewId")
      .notNull()
      .references(() => mayPluginReview.id, { onDelete: "cascade" }),
    severity: varchar("severity", {
      enum: ["info", "warning", "urgent"],
      length: 16,
    })
      .notNull()
      .default("info"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    reviewIdx: index("MayPluginFinding_reviewId_idx").on(table.reviewId),
    userStatusIdx: index("MayPluginFinding_userId_reportStatus_idx").on(
      table.userId,
      table.reportStatus
    ),
  })
);

export type MayPluginFinding = InferSelectModel<typeof mayPluginFinding>;

export const mayMessagePin = pgTable(
  "MayMessagePin",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", { enum: ["pin", "favorite"], length: 16 }).notNull(),
    messageId: text("messageId").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userMsgKindUnique: uniqueIndex(
      "MayMessagePin_userId_messageId_kind_key"
    ).on(table.userId, table.messageId, table.kind),
    userCreatedIdx: index("MayMessagePin_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayMessagePin = InferSelectModel<typeof mayMessagePin>;

export const mayMessageVersion = pgTable(
  "MayMessageVersion",
  {
    author: varchar("author", { enum: ["user", "may"], length: 16 }).notNull(),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    messageId: text("messageId").notNull(),
    parts: jsonb("parts").notNull(),
    reason: varchar("reason", {
      enum: ["edit", "regenerate"],
      length: 20,
    }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    messageCreatedIdx: index("MayMessageVersion_messageId_createdAt_idx").on(
      table.messageId,
      table.createdAt
    ),
    userCreatedIdx: index("MayMessageVersion_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayMessageVersion = InferSelectModel<typeof mayMessageVersion>;

export const mayContextSummary = pgTable(
  "MayContextSummary",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastMessageAt: timestamp("lastMessageAt", { withTimezone: true }),
    lastMessageId: text("lastMessageId"),
    recalcStatus: varchar("recalcStatus", {
      enum: ["clean", "dirty", "recalculating"],
      length: 20,
    })
      .notNull()
      .default("clean"),
    summary: text("summary").notNull().default(""),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
    version: integer("version").notNull().default(1),
  },
  (table) => ({
    chatUnique: uniqueIndex("MayContextSummary_chatId_key").on(table.chatId),
    userUnique: uniqueIndex("MayContextSummary_userId_key").on(table.userId),
  })
);

export type MayContextSummary = InferSelectModel<typeof mayContextSummary>;

export const mayMessageReaction = pgTable(
  "MayMessageReaction",
  {
    actor: varchar("actor", { enum: ["user", "may"], length: 16 }).notNull(),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdByRunId: uuid("createdByRunId").references(() => agentRun.id, {
      onDelete: "set null",
    }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    messageId: text("messageId").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("MayMessageReaction_chatId_createdAt_idx").on(
      table.chatId,
      table.createdAt
    ),
    messageActorEmojiUnique: uniqueIndex(
      "MayMessageReaction_messageId_actor_emoji_key"
    ).on(table.messageId, table.actor, table.emoji),
    messageIdx: index("MayMessageReaction_messageId_idx").on(table.messageId),
  })
);

export type MayMessageReaction = InferSelectModel<typeof mayMessageReaction>;

export const mayDeviceToken = pgTable(
  "MayDeviceToken",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceLabel: text("deviceLabel"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastUsedAt: timestamp("lastUsedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    platform: varchar("platform", {
      enum: ["ios", "android"],
      length: 16,
    }).notNull(),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    token: text("token").notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    tokenUnique: uniqueIndex("MayDeviceToken_token_key").on(table.token),
    userActiveIdx: index("MayDeviceToken_userId_revokedAt_idx").on(
      table.userId,
      table.revokedAt
    ),
  })
);

export type MayDeviceToken = InferSelectModel<typeof mayDeviceToken>;

/** Table d'indexation plein texte & idempotence des messages May. */
export const mayMessageSearch = pgTable(
  "MayMessageSearch",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    idempotencyKey: text("idempotencyKey"),
    messageId: text("messageId").primaryKey().notNull(),
    searchText: text("searchText").notNull().default(""),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("MayMessageSearch_chatId_createdAt_idx").on(
      table.chatId,
      table.createdAt
    ),
    idempotencyUnique: uniqueIndex("MayMessageSearch_idempotencyKey_key")
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    userCreatedIdx: index("MayMessageSearch_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayMessageSearch = InferSelectModel<typeof mayMessageSearch>;

export const mayAuditEvent = pgTable(
  "MayAuditEvent",
  {
    action: varchar("action", { length: 64 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    runId: uuid("runId"),
    status: varchar("status", {
      enum: ["completed", "denied", "failed", "pending"],
      length: 20,
    })
      .notNull()
      .default("completed"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userCreatedIdx: index("MayAuditEvent_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayAuditEvent = InferSelectModel<typeof mayAuditEvent>;

export const mayMessageShare = pgTable(
  "MayMessageShare",
  {
    chatId: uuid("chatId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    messageId: uuid("messageId").notNull(),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    tokenHashUniqueIdx: uniqueIndex("MayMessageShare_tokenHash_key").on(
      table.tokenHash
    ),
    userMessageIdx: index("MayMessageShare_userId_messageId_idx").on(
      table.userId,
      table.messageId
    ),
  })
);

export type MayMessageShare = InferSelectModel<typeof mayMessageShare>;

export const mayMessageFeedback = pgTable(
  "MayMessageFeedback",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    comment: text("comment"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    messageId: text("messageId").notNull(),
    rating: varchar("rating", { enum: ["good", "bad"], length: 8 }).notNull(),
    reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatMessageIdx: index("MayMessageFeedback_chatId_messageId_idx").on(
      table.chatId,
      table.messageId
    ),
    userMessageUnique: uniqueIndex(
      "MayMessageFeedback_userId_messageId_key"
    ).on(table.userId, table.messageId),
  })
);

export type MayMessageFeedback = InferSelectModel<typeof mayMessageFeedback>;

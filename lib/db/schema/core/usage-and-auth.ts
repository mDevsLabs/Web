import type { InferSelectModel } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const usageEvent = pgTable(
  "UsageEvent",
  {
    // BUG-53b : colonnes historiques appId/appInstallationId/channel retirées
    // du schéma applicatif (jamais écrites ni lues). Aucun DROP COLUMN en base.
    chatId: uuid("chatId"),
    chatMode: varchar("chatMode", { enum: ["chat", "agent", "plan", "may"] }),
    chatProjectId: uuid("chatProjectId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
    inputTokens: integer("inputTokens").notNull().default(0),
    isGhostMode: boolean("isGhostMode").notNull().default(false),
    model: text("model"),
    outputTokens: integer("outputTokens").notNull().default(0),
    reasoningTokens: integer("reasoningTokens").notNull().default(0),
    totalTokens: integer("totalTokens").notNull().default(0),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatIdx: index("UsageEvent_chatId_idx").on(table.chatId),
    userCreatedIdx: index("UsageEvent_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userModeCreatedIdx: index("UsageEvent_userId_chatMode_createdAt_idx").on(
      table.userId,
      table.chatMode,
      table.createdAt
    ),
  })
);
export type UsageEvent = InferSelectModel<typeof usageEvent>;

export const tokenBlacklist = pgTable("token_blacklist", {
  expiresAt: timestamp("expires_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at").notNull().defaultNow(),
  token: text("token").primaryKey().notNull(),
});

export type TokenBlacklist = InferSelectModel<typeof tokenBlacklist>;

export const userTotp = pgTable("user_totp", {
  backupCodes: text("backup_codes").array().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastUsedStep: bigint("last_used_step", { mode: "number" }),
  secret: text("secret").notNull(),
  userId: text("user_id").primaryKey().notNull(),
  verified: boolean("verified").notNull().default(false),
  verifiedAt: timestamp("verified_at"),
});

export type UserTotp = InferSelectModel<typeof userTotp>;

export const weeklySpeechUsage = pgTable(
  "weekly_speech_usage",
  {
    requestsCount: integer("requests_count").notNull().default(0),
    tokensUsed: bigint("tokens_used", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    userId: text("user_id").notNull(),
    weekStart: date("week_start").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.weekStart] }),
    userIdIdx: index("weekly_speech_usage_user_id_idx").on(table.userId),
    userWeekUnique: uniqueIndex("weekly_speech_usage_user_week_idx").on(
      table.userId,
      table.weekStart
    ),
    weekStartIdx: index("weekly_speech_usage_week_start_idx").on(
      table.weekStart
    ),
  })
);

export type WeeklySpeechUsage = InferSelectModel<typeof weeklySpeechUsage>;

export const mprojectsSpeechGenerations = pgTable(
  "mprojects_speech_generations",
  {
    audioUrl: text("audio_url"),
    characterCount: integer("character_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    id: serial("id").primaryKey().notNull(),
    inputText: text("input_text").notNull(),
    model: text("model").notNull().default("heygen/heygen-voice-1-turbo:free"),
    pinned: boolean("pinned").notNull().default(false),
    status: text("status").notNull().default("completed"),
    title: text("title"),
    tokensCount: integer("tokens_count").notNull().default(0),
    userId: text("user_id").notNull(),
    voice: text("voice").default("nadine"),
  },
  (table) => ({
    createdAtIdx: index("mprojects_speech_generations_created_at_idx").on(
      table.createdAt
    ),
    pinnedIdx: index("mprojects_speech_generations_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userIdIdx: index("mprojects_speech_generations_user_id_idx").on(
      table.userId
    ),
  })
);

export type MprojectsSpeechGenerations = InferSelectModel<
  typeof mprojectsSpeechGenerations
>;

export const mprojectsImageGenerations = pgTable(
  "mprojects_image_generations",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    height: integer("height").notNull().default(1024),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    imageUrl: text("image_url").notNull(),
    model: text("model").notNull().default("black-forest-labs/flux-schnell"),
    negativePrompt: text("negative_prompt"),
    pinned: boolean("pinned").notNull().default(false),
    prompt: text("prompt").notNull(),
    quotaDate: date("quota_date"),
    status: text("status").notNull().default("completed"),
    title: text("title"),
    userId: text("user_id").notNull(),
    width: integer("width").notNull().default(1024),
  },
  (table) => ({
    createdAtIdx: index("mprojects_image_generations_created_at_idx").on(
      table.createdAt
    ),
    pinnedIdx: index("mprojects_image_generations_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userIdIdx: index("mprojects_image_generations_user_id_idx").on(
      table.userId
    ),
  })
);

export type MprojectsImageGenerations = InferSelectModel<
  typeof mprojectsImageGenerations
>;

export const mprojectsApiKeys = pgTable(
  "mprojects_api_keys",
  {
    apiKey: text("api_key").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("is_active").default(true),
    keyLast4: text("key_last4"),
    keyName: text("key_name"),
    keyPrefix: text("key_prefix"),
    lastUsedAt: timestamp("last_used_at"),
    maxLimit: integer("max_limit"),
    plan: text("plan"),
    requestCount: integer("request_count").default(0),
    usagePeriodStart: date("usage_period_start"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    apiKeyIdx: index("mprojects_api_keys_api_key_idx").on(table.apiKey),
    keyPrefixIdx: index("mprojects_api_keys_key_prefix_idx").on(
      table.keyPrefix
    ),
    userIdIdx: index("mprojects_api_keys_user_id_idx").on(table.userId),
  })
);

export type MprojectsApiKey = InferSelectModel<typeof mprojectsApiKeys>;

/**
 * Compteur journalier d'images côté hôte Next (BUG-01, BUG-07, BUG-09).
 * Indépendant de `mprojects_image_generations` : supprimer l'historique ne
 * décrémente jamais le quota déjà consommé.
 *
 * Note Q5 : `users.id` et `weekly_usage.user_id` sont historiquement `integer`
 * en production / Vibe (et `uuid` dans l'ancien DDL de réparation
 * `lib/db/queries/repair-ddl/drift-and-auth.ts`). Les compteurs hôte récents
 * stockent `user_id` en `text` pour ne jamais bloquer ni altérer les types
 * existants.
 */
export const maiDailyImageUsage = pgTable(
  "mai_daily_image_usage",
  {
    creditBonus: integer("credit_bonus").notNull().default(0),
    imagesUsed: integer("images_used").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usageDate: date("usage_date").notNull(),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    dateIdx: index("mai_daily_image_usage_date_idx").on(table.usageDate),
    pk: primaryKey({ columns: [table.userId, table.usageDate] }),
  })
);

export type MaiDailyImageUsage = InferSelectModel<typeof maiDailyImageUsage>;

/**
 * Compteur journalier de secondes de transcription STT (BUG-08), jour UTC.
 */
export const dailyTranscriptionUsage = pgTable(
  "daily_transcription_usage",
  {
    secondsUsed: integer("seconds_used").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usageDate: date("usage_date").notNull(),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    dateIdx: index("daily_transcription_usage_date_idx").on(table.usageDate),
    pk: primaryKey({ columns: [table.userId, table.usageDate] }),
  })
);

export type DailyTranscriptionUsage = InferSelectModel<
  typeof dailyTranscriptionUsage
>;

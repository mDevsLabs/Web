import type { InferSelectModel } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  json,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { agent, chat } from "./core";

export const userMemory = pgTable(
  "UserMemory",
  {
    agentId: uuid("agentId"),
    confidence: doublePrecision("confidence").notNull().default(1),
    content: text("content").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    isImportant: boolean("isImportant").notNull().default(false),
    kind: varchar("kind", {
      enum: ["fact", "preference", "interest"],
      length: 24,
    })
      .notNull()
      .default("fact"),
    lastConfirmedAt: timestamp("lastConfirmedAt"),
    origin: varchar("origin", {
      enum: [
        "manual",
        "chat",
        "agent",
        "may",
        "declared",
        "inferred",
        "may_declared",
        "may_inferred",
      ],
      length: 24,
    })
      .notNull()
      .default("manual"),
    projectId: uuid("projectId"),
    sourceExcerpt: text("sourceExcerpt"),
    sourceMessageId: text("sourceMessageId"),
    status: varchar("status", {
      enum: ["active", "deleted"],
      length: 16,
    })
      .notNull()
      .default("active"),
    tags: json("tags").$type<string[]>().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    agentIdIdx: index("UserMemory_agentId_idx").on(table.agentId),
    projectIdIdx: index("UserMemory_projectId_idx").on(table.projectId),
    userIdIdx: index("UserMemory_userId_idx").on(table.userId),
  })
);
export type UserMemory = InferSelectModel<typeof userMemory>;

export const scheduledMessage = pgTable(
  "ScheduledMessage",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "set null",
    }),
    chatId: uuid("chatId").references(() => chat.id, {
      onDelete: "set null",
    }),
    cloudFileUrls: json("cloudFileUrls").notNull().default([]),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createMode: varchar("createMode", {
      enum: ["new_chat", "existing_chat"],
    })
      .notNull()
      .default("new_chat"),
    customInstructions: text("customInstructions"),
    dayOfMonth: smallint("dayOfMonth"),
    enabledTools: json("enabledTools").notNull().default([]),
    executedAt: timestamp("executedAt"),
    hour: smallint("hour"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastError: text("lastError"),
    minute: smallint("minute"),
    modelId: text("modelId").notNull().default(DEFAULT_CHAT_MODEL),
    monthlyPolicy: varchar("monthlyPolicy", {
      enum: ["clamp", "report", "skip"],
      length: 12,
    })
      .notNull()
      .default("clamp"),
    prompt: text("prompt").notNull(),
    recurrence: varchar("recurrence", {
      enum: ["none", "hourly", "daily", "weekly", "monthly"],
    })
      .notNull()
      .default("none"),
    resultChatId: uuid("resultChatId"),
    scheduledAt: timestamp("scheduledAt").notNull(),
    status: varchar("status", {
      enum: ["pending", "processing", "completed", "failed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    temperature: doublePrecision("temperature"),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Europe/Paris"),
    title: text("title").notNull().default("Envoi planifié"),
    // Périmètre d'outils de l'exécution planifiée (cf. lib/planning/tool-mode).
    toolMode: varchar("toolMode", {
      enum: ["auto", "plugins", "none"],
    })
      .notNull()
      .default("auto"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    scheduledAtIdx: index("ScheduledMessage_scheduledAt_idx").on(
      table.scheduledAt
    ),
    statusIdx: index("ScheduledMessage_status_idx").on(table.status),
    statusScheduledIdx: index(
      "ScheduledMessage_userId_status_scheduledAt_idx"
    ).on(table.userId, table.status, table.scheduledAt),
    userIdIdx: index("ScheduledMessage_userId_idx").on(table.userId),
  })
);
export type ScheduledMessage = InferSelectModel<typeof scheduledMessage>;

// ─────────────────────────────────────────────
// Espace Agent : runs, steps, exécutions d'outils et réglages
// ─────────────────────────────────────────────

// Un run = une requête utilisateur exécutée par Agent. Une conversation peut en
// contenir plusieurs. Le run est la source de vérité de l'exécution côté serveur
// (le frontend ne fait que consommer le flux et restaurer l'état).

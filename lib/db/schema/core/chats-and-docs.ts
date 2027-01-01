import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { project } from "./projects-and-pages";
import { agent, skill } from "./skills-and-agents";

export const chat = pgTable(
  "Chat",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "set null",
    }),
    archivedAt: timestamp("archivedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customInstructions: text("customInstructions"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isArchived: boolean("isArchived").notNull().default(false),
    lastMessageAt: timestamp("lastMessageAt").notNull().defaultNow(),
    mode: varchar("mode", { enum: ["chat", "agent", "plan", "may"] })
      .notNull()
      .default("chat"),
    executionTarget: varchar("executionTarget", {
      enum: ["cloud", "device"],
      length: 16,
    })
      .notNull()
      .default("cloud"),
    executionDeviceId: uuid("executionDeviceId"),
    executionDirectory: text("executionDirectory"),
    executionRootId: uuid("executionRootId"),
    cliSessionId: text("cliSessionId"),
    syncSeq: integer("syncSeq").notNull().default(0),
    parentChatId: uuid("parentChatId"),
    pinned: boolean("pinned").notNull().default(false),
    planMeta: jsonb("planMeta").$type<{
      deliverableId?: string;
      localPlanPath?: string;
      summary?: string;
      title?: string;
    } | null>(),
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    publicCreatedAt: timestamp("publicCreatedAt"),
    publicRevokedAt: timestamp("publicRevokedAt"),
    publicTokenHash: varchar("publicTokenHash", { length: 64 }),
    skillId: uuid("skillId").references(() => skill.id, {
      onDelete: "set null",
    }),
    tags: text("tags").array().notNull().default([]),
    temperatureOverride: doublePrecision("temperatureOverride"),
    title: text("title").notNull().default("Nouvelle discussion"),
    userId: text("userId").notNull(),
    visibility: varchar("visibility", { enum: ["public", "private"] })
      .notNull()
      .default("private"),
  },
  (table) => ({
    parentChatIdx: index("Chat_parentChatId_idx").on(table.parentChatId),
    projectIdx: index("Chat_projectId_idx").on(table.projectId),
    tagsGinIdx: index("Chat_tags_gin_idx").using("gin", table.tags),
    userArchivedIdx: index("Chat_userId_isArchived_idx").on(
      table.userId,
      table.isArchived
    ),
    userCreatedIdx: index("Chat_userId_createdAt_desc_idx").on(
      table.userId,
      table.createdAt
    ),
    userModeIdx: index("Chat_userId_mode_idx").on(table.userId, table.mode),
    userMayUniqueIdx: uniqueIndex("Chat_userId_may_key")
      .on(table.userId)
      .where(sql`${table.mode} = 'may'`),
    userPinnedIdx: index("Chat_userId_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userPinnedLastMessageIdx: index("Chat_userId_pinned_lastMessageAt_idx").on(
      table.userId,
      table.pinned,
      table.lastMessageAt
    ),
    userProjectIdx: index("Chat_userId_projectId_idx").on(
      table.userId,
      table.projectId
    ),
  })
);

export type Chat = InferSelectModel<typeof chat>;

export const chatContextSummary = pgTable(
  "ChatContextSummary",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    compactedCount: integer("compactedCount").notNull().default(0),
    compactedTokens: integer("compactedTokens").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastMessageAt: timestamp("lastMessageAt", { withTimezone: true }),
    lastMessageId: uuid("lastMessageId"),
    recalcStatus: varchar("recalcStatus", {
      enum: ["clean", "dirty"],
      length: 16,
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
    chatIdUnique: uniqueIndex("ChatContextSummary_chatId_key").on(table.chatId),
    userIdIdx: index("ChatContextSummary_userId_idx").on(table.userId),
  })
);

export type ChatContextSummary = InferSelectModel<typeof chatContextSummary>;

export const chatSecurity = pgTable("ChatSecurity", {
  chatId: uuid("chatId")
    .primaryKey()
    .notNull()
    .references(() => chat.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  pinHash: text("pinHash").notNull(),
  pinUpdatedAt: timestamp("pinUpdatedAt").notNull().defaultNow(),
  pinVersion: integer("pinVersion").notNull().default(1),
  resetAttempts: integer("resetAttempts").notNull().default(0),
  resetCodeExpiresAt: timestamp("resetCodeExpiresAt"),
  resetCodeHash: text("resetCodeHash"),
  resetLastSentAt: timestamp("resetLastSentAt"),
});

export type ChatSecurity = InferSelectModel<typeof chatSecurity>;

export const documentProposal = pgTable(
  "DocumentProposal",
  {
    baseHash: text("baseHash").notNull(),
    chatId: uuid("chatId").references(() => chat.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    documentId: uuid("documentId").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    ops: jsonb("ops").notNull(),
    resolvedAt: timestamp("resolvedAt"),
    status: varchar("status", {
      enum: ["pending", "accepted", "rejected", "stale"],
    })
      .notNull()
      .default("pending"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    documentStatusIdx: index("DocumentProposal_documentId_status_idx").on(
      table.documentId,
      table.status
    ),
    userCreatedIdx: index("DocumentProposal_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type DocumentProposal = InferSelectModel<typeof documentProposal>;

export const message = pgTable(
  "Message_v2",
  {
    attachments: json("attachments").notNull().default([]),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    estimatedTokens: integer("estimatedTokens"),
    id: text("id").primaryKey().notNull(),
    parts: json("parts").notNull(),
    role: varchar("role").notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("Message_v2_chatId_createdAt_id_idx").on(
      table.chatId,
      table.createdAt,
      table.id
    ),
  })
);

export const DBMessage = message;
export type DBMessage = Omit<
  InferSelectModel<typeof message>,
  "estimatedTokens"
> & {
  estimatedTokens?: number | null;
};

export const vote = pgTable(
  "Vote_v2",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    isUpvoted: boolean("isUpvoted").notNull(),
    messageId: text("messageId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.chatId, table.messageId] }),
  })
);

export type Vote = InferSelectModel<typeof vote>;

export const document = pgTable(
  "Document",
  {
    content: text("content"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").notNull().defaultRandom(),
    kind: varchar("text", {
      enum: ["text", "code", "image", "sheet", "html"],
    })
      .notNull()
      .default("text"),
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    idUserCreatedIdx: index("Document_id_userId_createdAt_idx").on(
      table.id,
      table.userId,
      table.createdAt
    ),
    pk: primaryKey({ columns: [table.id, table.createdAt] }),
    projectIdx: index("Document_projectId_idx").on(table.projectId),
  })
);

export type Document = InferSelectModel<typeof document>;

export const suggestion = pgTable(
  "Suggestion",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    documentCreatedAt: timestamp("documentCreatedAt").notNull(),
    documentId: uuid("documentId").notNull(),
    id: uuid("id").notNull().defaultRandom(),
    isResolved: boolean("isResolved").notNull().default(false),
    originalText: text("originalText").notNull(),
    suggestedText: text("suggestedText").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    docUserCreatedIdx: index("Suggestion_documentId_userId_createdAt_idx").on(
      table.documentId,
      table.userId,
      table.createdAt
    ),
    documentRef: foreignKey({
      columns: [table.documentId, table.documentCreatedAt],
      foreignColumns: [document.id, document.createdAt],
    }),
    pk: primaryKey({ columns: [table.id] }),
  })
);

export type Suggestion = InferSelectModel<typeof suggestion>;

export const stream = pgTable(
  "Stream",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("Stream_chatId_createdAt_idx").on(
      table.chatId,
      table.createdAt
    ),
    chatRef: foreignKey({
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }),
    pk: primaryKey({ columns: [table.id] }),
  })
);

export type Stream = InferSelectModel<typeof stream>;

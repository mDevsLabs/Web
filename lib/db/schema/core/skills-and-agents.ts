import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  json,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

export const skill = pgTable(
  "Skill",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isEnabled: boolean("isEnabled").notNull().default(true),
    isPublic: boolean("isPublic").notNull().default(false),
    lastUsedAt: timestamp("lastUsedAt"),
    mcpServerIds: uuid("mcpServerIds").array().notNull().default([]),
    mcpToolFilter: json("mcpToolFilter").notNull().default({}),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    pinned: boolean("pinned").notNull().default(false),
    shareId: text("shareId"),
    tags: text("tags").array().notNull().default([]),
    templateId: text("templateId"),
    tools: json("tools").notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    usageCount: integer("usageCount").notNull().default(0),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).default("v1"),
  },
  (table) => ({
    shareIdIdx: index("Skill_shareId_idx").on(table.shareId),
    shareIdUnique: uniqueIndex("Skill_shareId_key")
      .on(table.shareId)
      .where(sql`${table.shareId} is not null`),
    userIdIdx: index("Skill_userId_idx").on(table.userId),
    userPinnedIdx: index("Skill_userId_pinned_idx").on(
      table.userId,
      table.pinned
    ),
  })
);

export type Skill = InferSelectModel<typeof skill>;

export const skillVersion = pgTable(
  "SkillVersion",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    mcpServerIds: json("mcpServerIds").notNull().default([]),
    mcpToolFilter: json("mcpToolFilter").notNull().default({}),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    skillId: uuid("skillId")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
    tags: text("tags").array().notNull().default([]),
    tools: json("tools").notNull().default([]),
    userId: text("userId").notNull(),
    versionLabel: varchar("versionLabel", { length: 20 }).default("v1"),
  },
  (table) => ({
    skillIdIdx: index("SkillVersion_skillId_idx").on(table.skillId),
    userIdIdx: index("SkillVersion_userId_idx").on(table.userId),
  })
);

export type SkillVersion = InferSelectModel<typeof skillVersion>;

export const skillUsage = pgTable(
  "SkillUsage",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    invocationCount: integer("invocationCount").notNull().default(0),
    lastInvokedAt: timestamp("lastInvokedAt"),
    skillId: uuid("skillId")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    skillIdIdx: index("SkillUsage_skillId_idx").on(table.skillId),
    skillUserUnique: uniqueIndex("SkillUsage_skillId_userId_key").on(
      table.skillId,
      table.userId
    ),
    userIdIdx: index("SkillUsage_userId_idx").on(table.userId),
  })
);

export type SkillUsage = InferSelectModel<typeof skillUsage>;

export const customCommand = pgTable(
  "CustomCommand",
  {
    actionType: varchar("actionType", {
      enum: ["mcp", "agent", "skill", "prompt", "tools", "navigation"],
    }).notNull(),
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    enabled: boolean("enabled").notNull().default(true),
    icon: text("icon").default("zap"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", { enum: ["slash", "mention"] }).notNull(),
    name: text("name").notNull(),
    payload: json("payload").notNull().default({}),
    pinned: boolean("pinned").notNull().default(false),
    trigger: varchar("trigger", { length: 32 }).notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    usageCount: integer("usageCount").notNull().default(0),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userIdIdx: index("CustomCommand_userId_idx").on(table.userId),
    userIdKindIdx: index("CustomCommand_userId_kind_idx").on(
      table.userId,
      table.kind
    ),
    userIdKindTriggerIdx: uniqueIndex(
      "CustomCommand_userId_kind_trigger_key"
    ).on(table.userId, table.kind, table.trigger),
  })
);

export type CustomCommand = InferSelectModel<typeof customCommand>;

export const agent = pgTable(
  "Agent",
  {
    cloudFileUrls: json("cloudFileUrls").notNull().default([]),
    color: varchar("color", { length: 7 }).default("#6366f1").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    defaultModelId: text("defaultModelId")
      .notNull()
      .default(DEFAULT_CHAT_MODEL),
    description: varchar("description", { length: 500 }).default(""),
    icon: varchar("icon", { length: 50 }).default("sparkles").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(false),
    maxTokens: integer("maxTokens"),
    mcpServerIds: json("mcpServerIds").notNull().default([]),
    memoryMode: varchar("memoryMode", { length: 10 })
      .notNull()
      .default("global"),
    name: varchar("name", { length: 100 }).notNull(),
    pinned: boolean("pinned").notNull().default(false),
    shareId: text("shareId"),
    skillIds: json("skillIds").notNull().default([]),
    starterPrompts: json("starterPrompts").notNull().default([]),
    temperature: doublePrecision("temperature"),
    topP: doublePrecision("topP"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    welcomeMessage: text("welcomeMessage"),
  },
  (table) => ({
    shareIdIdx: index("Agent_shareId_idx").on(table.shareId),
    shareIdUnique: uniqueIndex("Agent_shareId_key")
      .on(table.shareId)
      .where(sql`${table.shareId} is not null`),
    userCreatedIdx: index("Agent_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("Agent_userId_idx").on(table.userId),
  })
);
export type Agent = InferSelectModel<typeof agent>;

export const agentTemplate = pgTable(
  "AgentTemplate",
  {
    color: varchar("color", { length: 7 }).default("#6366f1").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    defaultModelId: text("defaultModelId")
      .default(DEFAULT_CHAT_MODEL)
      .notNull(),
    description: varchar("description", { length: 500 }).default(""),
    icon: varchar("icon", { length: 50 }).default("bot").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(true),
    mcpServerIds: json("mcpServerIds").default([]),
    name: varchar("name", { length: 100 }).notNull(),
    skillIds: json("skillIds").default([]),
    tags: text("tags").array().notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    isPublicIdx: index("AgentTemplate_isPublic_idx").on(table.isPublic),
    nameKey: uniqueIndex("AgentTemplate_name_key").on(table.name),
  })
);
export type AgentTemplate = InferSelectModel<typeof agentTemplate>;

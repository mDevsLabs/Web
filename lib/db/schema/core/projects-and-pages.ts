import type { InferSelectModel } from "drizzle-orm";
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

export const project = pgTable(
  "Project",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customInstructions: text("customInstructions"),
    defaultModel: text("defaultModel"),
    description: text("description").default(""),
    icon: text("icon").default("folder"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isArchived: boolean("isArchived").notNull().default(false),
    name: text("name").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userCreatedIdx: index("Project_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("Project_userId_idx").on(table.userId),
  })
);

export type Project = InferSelectModel<typeof project>;

// Projets partagés (migration 0020) : membres, invitations et fichiers.
export const projectMember = pgTable(
  "ProjectMember",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    invitedBy: text("invitedBy"),
    joinedAt: timestamp("joinedAt").notNull().defaultNow(),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    role: varchar("role", { enum: ["owner", "editor", "viewer", "member"] })
      .notNull()
      .default("editor"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    projectIdx: index("ProjectMember_projectId_idx").on(table.projectId),
    projectUserUnique: uniqueIndex("ProjectMember_projectId_userId_key").on(
      table.projectId,
      table.userId
    ),
    userIdIdx: index("ProjectMember_userId_idx").on(table.userId),
  })
);

export type ProjectMember = InferSelectModel<typeof projectMember>;

export const projectInvite = pgTable(
  "ProjectInvite",
  {
    code: text("code").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createdBy: text("createdBy").notNull(),
    expiresAt: timestamp("expiresAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    maxUses: integer("maxUses"),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    revokedAt: timestamp("revokedAt"),
    role: varchar("role", { enum: ["editor", "viewer"], length: 20 })
      .notNull()
      .default("editor"),
    useCount: integer("useCount").notNull().default(0),
  },
  (table) => ({
    codeUnique: uniqueIndex("ProjectInvite_code_key").on(table.code),
    projectIdx: index("ProjectInvite_projectId_idx").on(table.projectId),
  })
);

export type ProjectInvite = InferSelectModel<typeof projectInvite>;

export const projectFile = pgTable(
  "ProjectFile",
  {
    contentType: text("contentType")
      .notNull()
      .default("application/octet-stream"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    extractedText: text("extractedText"),
    extractionStatus: varchar("extractionStatus", {
      enum: ["pending", "ready", "unsupported", "failed"],
    })
      .notNull()
      .default("pending"),
    fileName: text("fileName").notNull(),
    fileRef: text("fileRef"),
    fileSize: integer("fileSize"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    storageUrl: text("storageUrl").notNull(),
    uploadedBy: text("uploadedBy").notNull(),
  },
  (table) => ({
    projectCreatedIdx: index("ProjectFile_projectId_createdAt_idx").on(
      table.projectId,
      table.createdAt
    ),
  })
);

export type ProjectFile = InferSelectModel<typeof projectFile>;

export const page = pgTable(
  "Page",
  {
    content: text("content").notNull().default(""),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customPrompt: text("customPrompt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    modelId: text("modelId"),
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    revision: integer("revision").notNull().default(1),
    title: text("title").notNull().default("Sans titre"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    wordCount: integer("wordCount").notNull().default(0),
  },
  (table) => ({
    projectIdx: index("Page_projectId_idx").on(table.projectId),
    userIdx: index("Page_userId_idx").on(table.userId),
    userUpdatedIdx: index("Page_userId_updatedAt_idx").on(
      table.userId,
      table.updatedAt
    ),
  })
);

export type Page = InferSelectModel<typeof page>;

export const pageShare = pgTable(
  "PageShare",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    enabled: boolean("enabled").notNull().default(true),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    revokedAt: timestamp("revokedAt"),
    token: varchar("token", { length: 64 }).notNull(),
  },
  (table) => ({
    pageUnique: uniqueIndex("PageShare_pageId_idx").on(table.pageId),
    tokenUnique: uniqueIndex("PageShare_token_idx").on(table.token),
  })
);

export type PageShare = InferSelectModel<typeof pageShare>;

export const pageRevision = pgTable(
  "PageRevision",
  {
    content: text("content").notNull().default(""),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createdBy: text("createdBy").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    source: varchar("source", {
      enum: ["manual", "assistant", "restore"],
    }).notNull(),
    title: text("title").notNull(),
  },
  (table) => ({
    pageCreatedIdx: index("PageRevision_pageId_createdAt_idx").on(
      table.pageId,
      table.createdAt
    ),
  })
);

export type PageRevision = InferSelectModel<typeof pageRevision>;

export const pageMessage = pgTable(
  "PageMessage",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    parts: json("parts").notNull(),
    role: varchar("role", { enum: ["user", "assistant", "system"] }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pageCreatedIdx: index("PageMessage_pageId_createdAt_idx").on(
      table.pageId,
      table.createdAt
    ),
  })
);

export type PageMessage = InferSelectModel<typeof pageMessage>;

export const pageProposal = pgTable(
  "PageProposal",
  {
    baseHash: text("baseHash").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    ops: jsonb("ops").notNull(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    resolvedAt: timestamp("resolvedAt"),
    status: varchar("status", {
      enum: ["pending", "accepted", "rejected", "stale"],
    })
      .notNull()
      .default("pending"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pageStatusIdx: index("PageProposal_pageId_status_idx").on(
      table.pageId,
      table.status
    ),
  })
);

export type PageProposal = InferSelectModel<typeof pageProposal>;

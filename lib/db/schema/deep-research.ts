import type { InferSelectModel } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { chat } from "./core";

/**
 * Tables Deep Research (migration 0145).
 * Identité canonique : `userId text`, zéro FK vers l'ancienne table `User` uuid.
 */

export const deepResearchJob = pgTable(
  "DeepResearchJob",
  {
    budget: jsonb("budget")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    cancelRequested: boolean("cancelRequested").notNull().default(false),
    chatId: uuid("chatId").references(() => chat.id, { onDelete: "set null" }),
    completedAt: timestamp("completedAt", { withTimezone: true }),
    consumed: jsonb("consumed")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    depth: varchar("depth", {
      enum: ["fast", "standard", "deep"],
      length: 16,
    })
      .notNull()
      .default("standard"),
    documentId: uuid("documentId"),
    error: text("error"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    leaseOwner: text("leaseOwner"),
    leaseUntil: timestamp("leaseUntil", { withTimezone: true }),
    mode: varchar("mode", {
      enum: ["chat", "agent", "plan", "may"],
      length: 16,
    })
      .notNull()
      .default("chat"),
    planVersion: integer("planVersion").notNull().default(1),
    progress: jsonb("progress")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    query: text("query").notNull(),
    selectedSources: jsonb("selectedSources")
      .$type<{
        connectorIds: string[];
        files: boolean;
        library: boolean;
        projects: boolean;
        web: boolean;
      }>()
      .notNull()
      .default({
        connectorIds: [],
        files: true,
        library: true,
        projects: true,
        web: true,
      }),
    startedAt: timestamp("startedAt", { withTimezone: true }),
    status: varchar("status", {
      enum: [
        "queued",
        "planning",
        "researching",
        "synthesizing",
        "completed",
        "partial",
        "cancelled",
        "failed",
      ],
      length: 24,
    })
      .notNull()
      .default("queued"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userCreatedIdx: index("DeepResearchJob_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userStatusIdx: index("DeepResearchJob_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type DeepResearchJob = InferSelectModel<typeof deepResearchJob>;

export const deepResearchAngle = pgTable(
  "DeepResearchAngle",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    error: text("error"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    jobId: uuid("jobId")
      .notNull()
      .references(() => deepResearchJob.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    queries: jsonb("queries").$type<string[]>().notNull().default([]),
    question: text("question").notNull(),
    round: integer("round").notNull().default(1),
    status: varchar("status", {
      enum: ["pending", "running", "completed", "removed", "failed"],
      length: 24,
    })
      .notNull()
      .default("pending"),
    summary: text("summary"),
    title: text("title").notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    jobPosIdx: index("DeepResearchAngle_jobId_position_idx").on(
      table.jobId,
      table.position
    ),
  })
);

export type DeepResearchAngle = InferSelectModel<typeof deepResearchAngle>;

export const deepResearchPlanEvent = pgTable(
  "DeepResearchPlanEvent",
  {
    angleId: uuid("angleId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    eventType: varchar("eventType", { length: 32 }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    jobId: uuid("jobId")
      .notNull()
      .references(() => deepResearchJob.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    jobCreatedIdx: index("DeepResearchPlanEvent_jobId_createdAt_idx").on(
      table.jobId,
      table.createdAt
    ),
  })
);

export const deepResearchSource = pgTable(
  "DeepResearchSource",
  {
    angleId: uuid("angleId"),
    contentExcerpt: text("contentExcerpt"),
    contentHash: varchar("contentHash", { length: 64 }).notNull(),
    fetchedOk: boolean("fetchedOk").notNull().default(true),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isPersonal: boolean("isPersonal").notNull().default(false),
    jobId: uuid("jobId")
      .notNull()
      .references(() => deepResearchJob.id, { onDelete: "cascade" }),
    originKind: varchar("originKind", { length: 32 }).notNull(),
    publishedAt: text("publishedAt"),
    readAt: timestamp("readAt", { withTimezone: true }).notNull().defaultNow(),
    reliabilityBreakdown: jsonb("reliabilityBreakdown")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    reliabilityScore: real("reliabilityScore").notNull().default(0.5),
    snippet: text("snippet").notNull().default(""),
    title: text("title").notNull(),
    url: text("url"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    jobHashUnique: uniqueIndex("DeepResearchSource_jobId_contentHash_key").on(
      table.jobId,
      table.contentHash
    ),
    jobIdx: index("DeepResearchSource_jobId_idx").on(table.jobId),
  })
);

export type DeepResearchSource = InferSelectModel<typeof deepResearchSource>;

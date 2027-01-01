import type { InferSelectModel } from "drizzle-orm";
import {
  bigint,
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
  MAY_COMPUTER_ACTIVE_SURFACES,
  MAY_COMPUTER_CONTROL_OWNERS,
  MAY_COMPUTER_FILE_ORIGINS,
  MAY_COMPUTER_INCIDENT_KINDS,
  MAY_COMPUTER_INCIDENT_STATUSES,
  MAY_COMPUTER_JOURNAL_STEP_TYPES,
  MAY_COMPUTER_OWNER_SCOPES,
  MAY_COMPUTER_QUEUE_STATUSES,
  MAY_COMPUTER_SCAN_STATUSES,
  MAY_COMPUTER_SESSION_STATUSES,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
  MAY_COMPUTER_WORKSPACE_STATUSES,
} from "@/lib/may/computer/constants";

/**
 * Tables dédiées à l'ordinateur cloud de May (migration 0134_may_computer.sql).
 *
 * Conventions 1.0.0 :
 * - `userId` en `text` (`users.id::text`), jamais de FK vers l'ancienne table `User` uuid.
 * - Isolation stricte : chaque requête filtre explicitement par `userId`.
 * - Aucune commande terminal brute ni contenu complet de page n'est stocké
 *   dans `MayComputerJournalEntry`.
 */

export const mayComputerWorkspace = pgTable(
  "MayComputerWorkspace",
  {
    abuseCooldownUntil: timestamp("abuseCooldownUntil", { withTimezone: true }),
    abusePenaltyLevel: integer("abusePenaltyLevel").notNull().default(0),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    erasedAt: timestamp("erasedAt", { withTimezone: true }),
    evictedAt: timestamp("evictedAt", { withTimezone: true }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastActivityAt: timestamp("lastActivityAt", { withTimezone: true }),
    quotaBytes: bigint("quotaBytes", { mode: "number" })
      .notNull()
      .default(MAY_COMPUTER_WORKSPACE_QUOTA_BYTES),
    recentUsageSeconds: integer("recentUsageSeconds").notNull().default(0),
    status: varchar("status", {
      enum: MAY_COMPUTER_WORKSPACE_STATUSES,
      length: 20,
    })
      .notNull()
      .default("active"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usedBytes: bigint("usedBytes", { mode: "number" }).notNull().default(0),
    userId: text("userId").notNull(),
  },
  (table) => ({
    statusActivityIdx: index(
      "MayComputerWorkspace_status_lastActivityAt_idx"
    ).on(table.status, table.lastActivityAt),
    userUnique: uniqueIndex("MayComputerWorkspace_userId_key").on(table.userId),
  })
);

export type MayComputerWorkspace = InferSelectModel<
  typeof mayComputerWorkspace
>;

export const mayComputerFile = pgTable(
  "MayComputerFile",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deletedAt", { withTimezone: true }),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    mimeType: varchar("mimeType", { length: 160 })
      .notNull()
      .default("application/octet-stream"),
    origin: varchar("origin", {
      enum: MAY_COMPUTER_FILE_ORIGINS,
      length: 24,
    }).notNull(),
    path: text("path").notNull(),
    scanDetail: text("scanDetail"),
    scanStatus: varchar("scanStatus", {
      enum: MAY_COMPUTER_SCAN_STATUSES,
      length: 20,
    })
      .notNull()
      .default("pending"),
    sizeBytes: bigint("sizeBytes", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
    warningSentAt: timestamp("warningSentAt", { withTimezone: true }),
    workspaceId: uuid("workspaceId")
      .notNull()
      .references(() => mayComputerWorkspace.id, { onDelete: "cascade" }),
  },
  (table) => ({
    expiresIdx: index("MayComputerFile_expiresAt_deletedAt_idx").on(
      table.expiresAt,
      table.deletedAt
    ),
    userPathIdx: index("MayComputerFile_userId_path_idx").on(
      table.userId,
      table.path
    ),
    workspacePathUnique: uniqueIndex("MayComputerFile_workspaceId_path_key").on(
      table.workspaceId,
      table.path
    ),
  })
);

export type MayComputerFile = InferSelectModel<typeof mayComputerFile>;

export const mayComputerSession = pgTable(
  "MayComputerSession",
  {
    activeSurface: varchar("activeSurface", {
      enum: MAY_COMPUTER_ACTIVE_SURFACES,
      length: 16,
    })
      .notNull()
      .default("none"),
    chatId: uuid("chatId"),
    containerName: varchar("containerName", { length: 120 }),
    controlChangedAt: timestamp("controlChangedAt", { withTimezone: true }),
    controlOwner: varchar("controlOwner", {
      enum: MAY_COMPUTER_CONTROL_OWNERS,
      length: 16,
    })
      .notNull()
      .default("ai"),
    controlPauseReason: text("controlPauseReason"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentActionFr: varchar("currentActionFr", { length: 240 }),
    currentSite: varchar("currentSite", { length: 160 }),
    currentTitle: varchar("currentTitle", { length: 240 }),
    currentUrl: text("currentUrl"),
    endReason: varchar("endReason", { length: 64 }),
    endedAt: timestamp("endedAt", { withTimezone: true }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastActivityAt: timestamp("lastActivityAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastScreenAt: timestamp("lastScreenAt", { withTimezone: true }),
    ownerScope: varchar("ownerScope", {
      enum: MAY_COMPUTER_OWNER_SCOPES,
      length: 32,
    })
      .notNull()
      .default("may"),
    runId: uuid("runId"),
    startedAt: timestamp("startedAt", { withTimezone: true }),
    status: varchar("status", {
      enum: MAY_COMPUTER_SESSION_STATUSES,
      length: 20,
    })
      .notNull()
      .default("queued"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
    viewportHeight: integer("viewportHeight")
      .notNull()
      .default(MAY_COMPUTER_VIEWPORT_HEIGHT),
    viewportWidth: integer("viewportWidth")
      .notNull()
      .default(MAY_COMPUTER_VIEWPORT_WIDTH),
  },
  (table) => ({
    statusActivityIdx: index("MayComputerSession_status_lastActivityAt_idx").on(
      table.status,
      table.lastActivityAt
    ),
    userScopeStatusIdx: index(
      "MayComputerSession_userId_ownerScope_status_idx"
    ).on(table.userId, table.ownerScope, table.status),
    userStatusIdx: index("MayComputerSession_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type MayComputerSession = InferSelectModel<typeof mayComputerSession>;

export const mayComputerQueueEntry = pgTable(
  "MayComputerQueueEntry",
  {
    computedPosition: integer("computedPosition").notNull().default(1),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    estimatedWaitSeconds: integer("estimatedWaitSeconds").notNull().default(0),
    fairnessScore: doublePrecision("fairnessScore").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    recentUsageSeconds: integer("recentUsageSeconds").notNull().default(0),
    runId: uuid("runId"),
    sessionId: uuid("sessionId")
      .notNull()
      .references(() => mayComputerSession.id, { onDelete: "cascade" }),
    status: varchar("status", {
      enum: MAY_COMPUTER_QUEUE_STATUSES,
      length: 20,
    })
      .notNull()
      .default("waiting"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    sessionUnique: uniqueIndex("MayComputerQueueEntry_sessionId_key").on(
      table.sessionId
    ),
    statusFairnessIdx: index(
      "MayComputerQueueEntry_status_fairnessScore_idx"
    ).on(table.status, table.fairnessScore),
    userStatusIdx: index("MayComputerQueueEntry_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type MayComputerQueueEntry = InferSelectModel<
  typeof mayComputerQueueEntry
>;

export const mayComputerJournalEntry = pgTable(
  "MayComputerJournalEntry",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    sessionId: uuid("sessionId").references(() => mayComputerSession.id, {
      onDelete: "set null",
    }),
    stepType: varchar("stepType", {
      enum: MAY_COMPUTER_JOURNAL_STEP_TYPES,
      length: 24,
    }).notNull(),
    summaryFr: text("summaryFr").notNull(),
    userId: text("userId").notNull(),
    visitedSite: text("visitedSite"),
  },
  (table) => ({
    expiresIdx: index("MayComputerJournalEntry_expiresAt_idx").on(
      table.expiresAt
    ),
    userCreatedIdx: index("MayComputerJournalEntry_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type MayComputerJournalEntry = InferSelectModel<
  typeof mayComputerJournalEntry
>;

export const mayComputerIncident = pgTable(
  "MayComputerIncident",
  {
    adminDetail: jsonb("adminDetail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    detectedAt: timestamp("detectedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", {
      enum: MAY_COMPUTER_INCIDENT_KINDS,
      length: 32,
    }).notNull(),
    publicMessage: text("publicMessage").notNull(),
    resolvedAt: timestamp("resolvedAt", { withTimezone: true }),
    resolvedBy: text("resolvedBy"),
    severity: varchar("severity", {
      enum: ["warning", "critical"],
      length: 16,
    })
      .notNull()
      .default("critical"),
    status: varchar("status", {
      enum: MAY_COMPUTER_INCIDENT_STATUSES,
      length: 20,
    })
      .notNull()
      .default("open"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usersNotifiedAt: timestamp("usersNotifiedAt", { withTimezone: true }),
  },
  (table) => ({
    statusDetectedIdx: index("MayComputerIncident_status_detectedAt_idx").on(
      table.status,
      table.detectedAt
    ),
  })
);

export type MayComputerIncident = InferSelectModel<typeof mayComputerIncident>;

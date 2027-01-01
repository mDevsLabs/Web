import type { InferSelectModel } from "drizzle-orm";
import {
  boolean,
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
import { chat } from "./core";

/**
 * Synchronisation Web ↔ CLI des étapes, diffs et sorties de commandes bornées
 * (rétention 90 jours, CLI-D14 / CLI-D38) et tombstones de suppression
 * (CLI-D39). Les fichiers source du projet ne transitent jamais par ces tables.
 */

export const syncedRunArtifact = pgTable(
  "SyncedRunArtifact",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    clientEventId: varchar("clientEventId", { length: 128 }).notNull(),
    commandOutput: text("commandOutput"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceId: uuid("deviceId"),
    diffText: text("diffText"),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    kind: varchar("kind", {
      enum: ["step", "tool_call", "diff", "command_output", "plan_deliverable"],
      length: 24,
    }).notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    purgedAt: timestamp("purgedAt", { withTimezone: true }),
    runId: uuid("runId"),
    seq: integer("seq").notNull().default(0),
    title: text("title").notNull().default(""),
    truncated: boolean("truncated").notNull().default(false),
    userId: text("userId").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
  },
  (table) => ({
    chatSeqIdx: index("SyncedRunArtifact_chatId_seq_idx").on(
      table.chatId,
      table.seq
    ),
    clientEventUnique: uniqueIndex(
      "SyncedRunArtifact_chatId_clientEventId_key"
    ).on(table.chatId, table.clientEventId),
    expiresAtIdx: index("SyncedRunArtifact_expiresAt_idx").on(table.expiresAt),
    userIdIdx: index("SyncedRunArtifact_userId_idx").on(table.userId),
  })
);

export type SyncedRunArtifact = InferSelectModel<typeof syncedRunArtifact>;

export const cliSyncTombstone = pgTable(
  "CliSyncTombstone",
  {
    chatId: uuid("chatId").notNull(),
    cliSessionId: text("cliSessionId"),
    deletedAt: timestamp("deletedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    originSurface: varchar("originSurface", {
      enum: ["web", "cli"],
      length: 16,
    })
      .notNull()
      .default("web"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatUnique: uniqueIndex("CliSyncTombstone_userId_chatId_key").on(
      table.userId,
      table.chatId
    ),
    userDeletedIdx: index("CliSyncTombstone_userId_deletedAt_idx").on(
      table.userId,
      table.deletedAt
    ),
  })
);

export type CliSyncTombstone = InferSelectModel<typeof cliSyncTombstone>;

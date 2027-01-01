import type { InferSelectModel } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Tables du socle Connecteurs Plugins (migration 0144).
 *
 * Isolation stricte par `userId` (`users.id::text`, jamais email/username).
 * La colonne `searchVector` (`tsvector` générée + index GIN) vit côté SQL ;
 * elle est interrogée via Drizzle `sql` dans `lib/connectors/index/store.ts`.
 */

export const connectorIndexItem = pgTable(
  "ConnectorIndexItem",
  {
    byteSize: integer("byteSize").notNull().default(0),
    contentHash: varchar("contentHash", { length: 64 }).notNull(),
    excerpt: text("excerpt").notNull().default(""),
    externalId: text("externalId").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    indexedAt: timestamp("indexedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    itemType: varchar("itemType", { length: 32 }).notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    provider: varchar("provider", { length: 32 }).notNull(),
    service: varchar("service", { length: 32 }).notNull(),
    sourceUpdatedAt: timestamp("sourceUpdatedAt", { withTimezone: true }),
    title: text("title").notNull(),
    url: text("url"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    uniqueItem: uniqueIndex(
      "ConnectorIndexItem_user_provider_service_ext_key"
    ).on(table.userId, table.provider, table.service, table.externalId),
    userProviderServiceIdx: index(
      "ConnectorIndexItem_userId_provider_service_idx"
    ).on(table.userId, table.provider, table.service),
  })
);

export type ConnectorIndexItem = InferSelectModel<typeof connectorIndexItem>;

export const connectorSyncState = pgTable(
  "ConnectorSyncState",
  {
    bytesUsed: integer("bytesUsed").notNull().default(0),
    cursor: jsonb("cursor")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    itemCount: integer("itemCount").notNull().default(0),
    lastError: text("lastError"),
    lastRunAt: timestamp("lastRunAt", { withTimezone: true }),
    nextAllowedSyncAt: timestamp("nextAllowedSyncAt", { withTimezone: true }),
    provider: varchar("provider", { length: 32 }).notNull(),
    rateLimitedUntil: timestamp("rateLimitedUntil", { withTimezone: true }),
    service: varchar("service", { length: 32 }).notNull(),
    status: varchar("status", {
      enum: ["idle", "syncing", "rate_limited", "error", "reconnect_required"],
      length: 24,
    })
      .notNull()
      .default("idle"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    uniqueState: uniqueIndex("ConnectorSyncState_user_provider_service_key").on(
      table.userId,
      table.provider,
      table.service
    ),
  })
);

export type ConnectorSyncState = InferSelectModel<typeof connectorSyncState>;

export const mayAlertDedupe = pgTable(
  "MayAlertDedupe",
  {
    alertType: varchar("alertType", { length: 48 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    externalKey: text("externalKey").notNull(),
    provider: varchar("provider", { length: 32 }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    createdAtIdx: index("MayAlertDedupe_createdAt_idx").on(table.createdAt),
    pk: primaryKey({
      columns: [
        table.userId,
        table.provider,
        table.alertType,
        table.externalKey,
      ],
    }),
  })
);

export type MayAlertDedupe = InferSelectModel<typeof mayAlertDedupe>;

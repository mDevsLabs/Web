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

/**
 * Registre des appareils CLI enregistrés, racines autorisées, sessions CLI
 * glissantes 30 jours, défis de connexion navigateur et journal d'audit
 * distant (Phase 2 — CLI-D5 à D8, CLI-D22 à D26, SEC-2, SEC-4).
 *
 * Convention 1.0.0 : `userId` en `text` canonique, aucune FK vers l'ancienne
 * table `User` uuid. Aucun secret en clair n'est jamais renvoyé au navigateur.
 */

export type CliDeviceCapabilities = {
  arch?: string;
  cpuCount?: number;
  maxConcurrentRuns?: number;
  modes?: ("agent" | "plan" | "chat" | "may")[];
  serviceSupported?: boolean;
  totalRamMb?: number;
};

export const cliDevice = pgTable(
  "CliDevice",
  {
    arch: varchar("arch", { length: 32 }).notNull().default("x64"),
    autoApproveMode: varchar("autoApproveMode", {
      enum: ["off", "auto", "yolo"],
      length: 16,
    })
      .notNull()
      .default("off"),
    availabilityMode: varchar("availabilityMode", {
      enum: ["background_service", "cli_open_only"],
      length: 32,
    })
      .notNull()
      .default("cli_open_only"),
    capabilities: jsonb("capabilities")
      .$type<CliDeviceCapabilities>()
      .notNull()
      .default({}),
    cliVersion: varchar("cliVersion", { length: 32 })
      .notNull()
      .default("1.0.0"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    fingerprint: varchar("fingerprint", { length: 128 }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastSeenAt: timestamp("lastSeenAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    name: text("name").notNull(),
    platform: varchar("platform", { length: 32 }).notNull(),
    protocolVersion: integer("protocolVersion").notNull().default(1),
    publicKey: text("publicKey").notNull(),
    relaySecretEncrypted: text("relaySecretEncrypted"),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    serviceInstalled: boolean("serviceInstalled").notNull().default(false),
    status: varchar("status", {
      enum: ["online", "offline", "cli_open_only"],
      length: 24,
    })
      .notNull()
      .default("offline"),
    tunnelUrlEncrypted: text("tunnelUrlEncrypted"),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    fingerprintUnique: uniqueIndex("CliDevice_fingerprint_key").on(
      table.fingerprint
    ),
    userIdIdx: index("CliDevice_userId_idx").on(table.userId),
    userRevokedIdx: index("CliDevice_userId_revokedAt_idx").on(
      table.userId,
      table.revokedAt
    ),
  })
);

export type CliDevice = InferSelectModel<typeof cliDevice>;

export const cliDeviceRoot = pgTable(
  "CliDeviceRoot",
  {
    approvedAt: timestamp("approvedAt", { withTimezone: true }),
    canonicalPath: text("canonicalPath").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceId: uuid("deviceId")
      .notNull()
      .references(() => cliDevice.id, { onDelete: "cascade" }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    label: text("label"),
    requestedFrom: varchar("requestedFrom", {
      enum: ["cli", "web"],
      length: 16,
    })
      .notNull()
      .default("cli"),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    status: varchar("status", {
      enum: ["pending_device_approval", "approved", "revoked"],
      length: 32,
    })
      .notNull()
      .default("approved"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    deviceIdx: index("CliDeviceRoot_deviceId_idx").on(table.deviceId),
    devicePathUnique: uniqueIndex(
      "CliDeviceRoot_deviceId_canonicalPath_key"
    ).on(table.deviceId, table.canonicalPath),
    userIdIdx: index("CliDeviceRoot_userId_idx").on(table.userId),
  })
);

export type CliDeviceRoot = InferSelectModel<typeof cliDeviceRoot>;

export const cliDeviceSession = pgTable(
  "CliDeviceSession",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceId: uuid("deviceId").references(() => cliDevice.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastUsedAt: timestamp("lastUsedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    // `users.token_version` à l'émission. `null` : session antérieure à la
    // migration 0161, rattachée à la version courante au premier refresh.
    tokenVersion: integer("tokenVersion"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    deviceIdx: index("CliDeviceSession_deviceId_idx").on(table.deviceId),
    tokenHashUnique: uniqueIndex("CliDeviceSession_tokenHash_key").on(
      table.tokenHash
    ),
    userIdIdx: index("CliDeviceSession_userId_idx").on(table.userId),
  })
);

export type CliDeviceSession = InferSelectModel<typeof cliDeviceSession>;

export const cliBrowserLoginChallenge = pgTable(
  "CliBrowserLoginChallenge",
  {
    approvedAt: timestamp("approvedAt", { withTimezone: true }),
    approvedByUserId: text("approvedByUserId"),
    codeHash: varchar("codeHash", { length: 64 }).notNull(),
    consumedAt: timestamp("consumedAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceName: text("deviceName"),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    issuedTokenEncrypted: text("issuedTokenEncrypted"),
    platform: varchar("platform", { length: 32 }),
    status: varchar("status", {
      enum: ["pending", "approved", "consumed", "expired", "denied"],
      length: 16,
    })
      .notNull()
      .default("pending"),
    userCode: varchar("userCode", { length: 16 }).notNull(),
  },
  (table) => ({
    codeHashUnique: uniqueIndex("CliBrowserLoginChallenge_codeHash_key").on(
      table.codeHash
    ),
    userCodeIdx: index("CliBrowserLoginChallenge_userCode_idx").on(
      table.userCode
    ),
  })
);

export type CliBrowserLoginChallenge = InferSelectModel<
  typeof cliBrowserLoginChallenge
>;

export const cliRemoteAudit = pgTable(
  "CliRemoteAudit",
  {
    action: varchar("action", { length: 64 }).notNull(),
    chatId: uuid("chatId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deviceId: uuid("deviceId"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    result: varchar("result", {
      enum: ["allowed", "denied", "error"],
      length: 16,
    }).notNull(),
    runId: uuid("runId"),
    surface: varchar("surface", {
      enum: ["web", "cli", "acp"],
      length: 16,
    }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    deviceIdx: index("CliRemoteAudit_deviceId_idx").on(table.deviceId),
    userCreatedIdx: index("CliRemoteAudit_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type CliRemoteAudit = InferSelectModel<typeof cliRemoteAudit>;

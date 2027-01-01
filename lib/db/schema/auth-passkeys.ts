import type { InferSelectModel } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * État d'activation du système de clés d'accès (Passkeys / WebAuthn) par compte.
 *
 * Isolé de la table `users` (non versionnée dans Drizzle) afin de conserver un
 * schéma strictement typé et une activation explicite protégée par mot de passe.
 */
export const userPasskeySettings = pgTable("user_passkey_settings", {
  enabled: boolean("enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  userId: text("user_id").primaryKey().notNull(),
});

export type UserPasskeySettings = InferSelectModel<typeof userPasskeySettings>;

/**
 * Clés d'accès WebAuthn (Passkeys) enregistrées sur un compte mAI.
 *
 * Ne stocke que la clé publique SPKI DER encodée en base64url et les métadonnées
 * nécessaires à la vérification cryptographique d'étape 2 (identifiant de
 * credential, algorithme COSE, compteur anti-clonage, transports et libellé).
 */
export const userPasskeys = pgTable(
  "user_passkeys",
  {
    aaguid: varchar("aaguid", { length: 64 }),
    algorithm: integer("algorithm").notNull(),
    backedUp: boolean("backed_up").notNull().default(false),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    credentialId: text("credential_id").notNull(),
    deviceType: varchar("device_type", {
      enum: ["singleDevice", "multiDevice"] as const,
      length: 32,
    })
      .notNull()
      .default("singleDevice"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    name: varchar("name", { length: 80 }).notNull(),
    publicKey: text("public_key").notNull(),
    transports: text("transports").array().notNull().default([]),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    credentialIdUnique: uniqueIndex("user_passkeys_credential_id_key").on(
      table.credentialId
    ),
    userIdIdx: index("user_passkeys_user_id_idx").on(table.userId),
  })
);

export type UserPasskey = InferSelectModel<typeof userPasskeys>;

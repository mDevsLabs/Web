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
import type { ChatModelReasoning } from "@/lib/ai/models/types";
import type { CanonicalTier } from "@/lib/auth/plan";

/**
 * Fournisseurs API externes compatibles OpenAI (`chat/completions`) utilisés
 * pour héberger des modèles temporaires / promotionnels, indépendamment
 * d'OpenRouter et de CometAPI.
 *
 * Les clés API chiffrées le sont via `lib/mcp/encryption.ts` (`MCP_ENCRYPTION_KEY`)
 * avec le contexte HKDF/AAD `promo_provider:<id>` — jamais stockées en clair.
 */
export const promoApiProvider = pgTable(
  "PromoApiProvider",
  {
    apiKeyEncrypted: text("apiKeyEncrypted"),
    apiKeyEnvVar: varchar("apiKeyEnvVar", { length: 80 }),
    authMode: varchar("authMode", {
      enum: ["encrypted", "env", "none"],
      length: 16,
    })
      .notNull()
      .default("encrypted"),
    baseUrl: text("baseUrl").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    defaultProviderLabel: varchar("defaultProviderLabel", { length: 80 }),
    extraHeaders: jsonb("extraHeaders")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("isActive").notNull().default(true),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    slugUniqueIdx: uniqueIndex("PromoApiProvider_slug_key").on(table.slug),
  })
);

export type PromoApiProviderRow = InferSelectModel<typeof promoApiProvider>;

export type PromoModelArchitecture = {
  input_modalities?: string[];
  modality?: string;
  output_modalities?: string[];
};

/**
 * Modèles temporaires et promotionnels routés vers un `PromoApiProvider`.
 *
 * La fenêtre de disponibilité (`startsAt` ≤ maintenant < `expiresAt`) et le
 * forfait minimal (`minTier`) sont toujours arbitrés côté serveur, hors cache
 * longue durée. Aucun champ fournisseur sensible n'est exposé au client.
 */
export const promoModel = pgTable(
  "PromoModel",
  {
    architecture: jsonb("architecture")
      .$type<PromoModelArchitecture>()
      .notNull()
      .default({
        input_modalities: ["text"],
        modality: "text->text",
        output_modalities: ["text"],
      }),
    badgeLabel: varchar("badgeLabel", { length: 40 })
      .notNull()
      .default("Promo"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description").notNull().default(""),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    id: varchar("id", { length: 160 }).primaryKey().notNull(),
    isActive: boolean("isActive").notNull().default(true),
    labProvider: varchar("labProvider", { length: 80 })
      .notNull()
      .default("promo"),
    maxContext: integer("maxContext").notNull().default(128_000),
    maxOutput: integer("maxOutput").notNull().default(16_384),
    minTier: varchar("minTier", {
      enum: ["free", "plus", "pro", "max"],
      length: 16,
    })
      .$type<CanonicalTier>()
      .notNull()
      .default("free"),
    name: varchar("name", { length: 160 }).notNull(),
    providerId: uuid("providerId")
      .notNull()
      .references(() => promoApiProvider.id, { onDelete: "cascade" }),
    reasoning: jsonb("reasoning").$type<ChatModelReasoning | null>(),
    startsAt: timestamp("startsAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    supportedParameters: jsonb("supportedParameters")
      .$type<string[]>()
      .notNull()
      .default(["temperature", "top_p", "max_tokens", "stream", "stop"]),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    upstreamModelId: varchar("upstreamModelId", { length: 200 }).notNull(),
  },
  (table) => ({
    providerIdx: index("PromoModel_providerId_idx").on(table.providerId),
    windowIdx: index("PromoModel_window_idx").on(
      table.isActive,
      table.startsAt,
      table.expiresAt
    ),
  })
);

export type PromoModelRow = InferSelectModel<typeof promoModel>;

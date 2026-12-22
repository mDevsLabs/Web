import type { InferSelectModel } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Comptes OAuth externes liés à un compte mAI pour l'authentification.
 *
 * Table strictement séparée de `IntegrationConnection` (connecteurs plugins) :
 * aucun jeton d'accès ni de rafraîchissement fournisseur n'est conservé ici,
 * uniquement l'identité vérifiée nécessaire à la connexion et à la gestion
 * dans Paramètres > Profil.
 */
export const userOAuthAccount = pgTable(
  "user_oauth_accounts",
  {
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    emailVerified: boolean("email_verified").notNull().default(false),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    provider: varchar("provider", {
      enum: ["google", "github", "discord", "notion", "vercel"] as const,
      length: 24,
    }).notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    providerEmail: text("provider_email"),
    providerLabel: text("provider_label"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    providerAccountUnique: uniqueIndex(
      "user_oauth_accounts_provider_account_key"
    ).on(table.provider, table.providerAccountId),
    userIdIdx: index("user_oauth_accounts_user_id_idx").on(table.userId),
    userProviderUnique: uniqueIndex("user_oauth_accounts_user_provider_key").on(
      table.userId,
      table.provider
    ),
  })
);

export type UserOAuthAccount = InferSelectModel<typeof userOAuthAccount>;

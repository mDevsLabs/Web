import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/queries";
import {
  type IntegrationConnection,
  integrationConnection,
} from "@/lib/db/schema";
import {
  decryptWithLegacyContextInfo,
  encrypt,
  integrationSecretContext,
  isEncryptionConfigured,
  needsReencrypt,
} from "@/lib/mcp/encryption";
import { redactMcpError } from "@/lib/mcp/redaction";
import type { IntegrationProviderId } from "./providers";

/**
 * Dépôt des connexions externes.
 *
 * Le format au repos n'appartient qu'à ce module : il chiffre à l'écriture et
 * déchiffre à la lecture, pour qu'un appelant ne puisse jamais stocker un jeton
 * en clair par oubli, ni croire qu'une colonne vide est un jeton valide.
 *
 * `decrypt()` renvoie `""` au lieu de lever (choix de `lib/mcp/encryption.ts`) :
 * une valeur indéchiffrable — rotation de clé sans trousseau, ligne corrompue —
 * est ici traitée comme une connexion révoquée, jamais comme un bearer vide.
 */

export type StorableConnection = {
  accessToken: string;
  accountEmail: string | null;
  accountLabel: string | null;
  /** Nom personnalisé saisi par l'utilisateur (conservé au re-consentement). */
  displayAlias?: string | null;
  expiresAt: Date | null;
  /** Si `false`, conserve le compte principal existant s'il y en a déjà un. */
  makePrimary?: boolean;
  provider: IntegrationProviderId;
  providerAccountId: string;
  refreshToken: string | null;
  scopes: string;
  userId: string;
};

/** Insertion, ou re-consentement sur la même ligne : jamais de doublon pour un même compte. */
export async function storeConnection(
  params: StorableConnection
): Promise<IntegrationConnection | undefined> {
  const database = await getDb();
  const now = new Date();
  // L'AAD lie le jeton à SON fournisseur ET à SON compte : un ciphertext
  // déplacé vers une autre ligne échoue à l'authentification GCM.
  const context = integrationSecretContext({
    provider: params.provider,
    userId: params.userId,
  });
  const existingActive = await database
    .select({
      displayAlias: integrationConnection.displayAlias,
      id: integrationConnection.id,
      isPrimary: integrationConnection.isPrimary,
      providerAccountId: integrationConnection.providerAccountId,
    })
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.userId, params.userId),
        eq(integrationConnection.provider, params.provider),
        isNull(integrationConnection.revokedAt)
      )
    );
  const matchingExisting = existingActive.find(
    (r) => r.providerAccountId === params.providerAccountId
  );
  const hasOtherPrimary = existingActive.some(
    (r) => r.providerAccountId !== params.providerAccountId && r.isPrimary
  );
  const shouldBePrimary =
    params.makePrimary === true
      ? true
      : matchingExisting
        ? matchingExisting.isPrimary || !hasOtherPrimary
        : !hasOtherPrimary;
  const normalizedAlias =
    params.displayAlias === undefined
      ? (matchingExisting?.displayAlias ?? null)
      : params.displayAlias?.trim().slice(0, 48) || null;

  const [row] = await database
    .insert(integrationConnection)
    .values({
      accessToken: encrypt(params.accessToken, context),
      accountEmail: params.accountEmail,
      accountLabel: params.accountLabel,
      createdAt: now,
      displayAlias: normalizedAlias,
      expiresAt: params.expiresAt,
      id: randomUUID(),
      isPrimary: shouldBePrimary,
      lastRefreshedAt: null,
      provider: params.provider,
      providerAccountId: params.providerAccountId,
      refreshToken: params.refreshToken
        ? encrypt(params.refreshToken, context)
        : null,
      // Reconnecter un compte précédemment déconnecté le réactive : l'histoire
      // de la ligne reste, son drapeau de révocation repart.
      revokedAt: null,
      scopes: params.scopes,
      updatedAt: now,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        accessToken: encrypt(params.accessToken, context),
        accountEmail: params.accountEmail,
        accountLabel: params.accountLabel,
        displayAlias:
          params.displayAlias === undefined
            ? sql`COALESCE(${integrationConnection.displayAlias}, ${normalizedAlias})`
            : normalizedAlias,
        expiresAt: params.expiresAt,
        isPrimary: shouldBePrimary,
        refreshToken: params.refreshToken
          ? encrypt(params.refreshToken, context)
          : null,
        revokedAt: null,
        scopes: params.scopes,
        updatedAt: now,
      },
      target: [
        integrationConnection.userId,
        integrationConnection.provider,
        integrationConnection.providerAccountId,
      ],
    })
    .returning();
  return row;
}

/**
 * Connexion de travail d'un compte pour un fournisseur. L'ordre est celui qui
 * rend l'absence d'`isPrimary` rattrapable : la connexion explicite passe avant
 * la plus ancienne.
 */
export async function getPrimaryConnection(params: {
  provider: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationConnection | null> {
  const database = await getDb();
  const [row] = await database
    .select()
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.userId, params.userId),
        eq(integrationConnection.provider, params.provider),
        isNull(integrationConnection.revokedAt)
      )
    )
    .orderBy(
      desc(integrationConnection.isPrimary),
      integrationConnection.createdAt
    )
    .limit(1);
  return row ?? null;
}

export async function listActiveConnections(params: {
  userId: string;
}): Promise<IntegrationConnection[]> {
  const database = await getDb();
  return await database
    .select()
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.userId, params.userId),
        isNull(integrationConnection.revokedAt)
      )
    )
    .orderBy(
      integrationConnection.provider,
      desc(integrationConnection.isPrimary),
      integrationConnection.createdAt
    );
}

/** Le porteur en clair, ou `null` si la ligne n'est plus utilisable. */
async function readAndMigrateIntegrationSecret(params: {
  column: "accessToken" | "refreshToken";
  rawValue: string | null | undefined;
  row: IntegrationConnection;
}): Promise<string | null> {
  const { column, rawValue, row } = params;
  if (!rawValue) {
    return null;
  }
  const context = integrationSecretContext({
    provider: row.provider,
    userId: row.userId,
  });
  const { plain, usedFallbackContext } = decryptWithLegacyContextInfo(
    rawValue,
    context
  );
  if (!plain) {
    return null;
  }
  if (
    (usedFallbackContext || needsReencrypt(rawValue)) &&
    isEncryptionConfigured()
  ) {
    const upgraded = encrypt(plain, context);
    try {
      const db = await getDb();
      const targetColumn =
        column === "accessToken"
          ? integrationConnection.accessToken
          : integrationConnection.refreshToken;
      const updated = await db
        .update(integrationConnection)
        .set({
          [column]: upgraded,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(integrationConnection.id, row.id),
            eq(integrationConnection.userId, row.userId),
            eq(targetColumn, rawValue)
          )
        )
        .returning({ id: integrationConnection.id });
      if (updated.length > 0) {
        console.info(
          `[integrations] Migration AAD contextuelle (${column}) effectuée pour connexion=${row.id} provider=${row.provider}`
        );
      }
    } catch (error) {
      console.error(
        `[integrations] Ré-encodage contextuel (${column}) impossible :`,
        redactMcpError(error)
      );
    }
  }
  return plain;
}

export async function readAccessToken(
  row: IntegrationConnection
): Promise<string | null> {
  return readAndMigrateIntegrationSecret({
    column: "accessToken",
    rawValue: row.accessToken,
    row,
  });
}

export async function readRefreshToken(
  row: IntegrationConnection
): Promise<string | null> {
  return readAndMigrateIntegrationSecret({
    column: "refreshToken",
    rawValue: row.refreshToken,
    row,
  });
}

/**
 * Écriture conditionnelle : la mise à jour ne s'applique que si le jeton stocké
 * est toujours celui dont on est parti. Sans cette comparaison, deux rafraîchis
 * simultanés perdraient l'un des deux `refresh_token` tournants de Google — et
 * la connexion avec.
 */
export async function persistRefreshedTokens(params: {
  accessToken: string;
  connectionId: string;
  expectedAccessToken: string;
  expiresAt: Date | null;
  provider?: IntegrationProviderId;
  refreshToken: string | null;
  scopes: string;
  userId?: string;
}): Promise<boolean> {
  const database = await getDb();
  const now = new Date();
  let context: string | undefined;
  if (params.provider && params.userId) {
    context = integrationSecretContext({
      provider: params.provider,
      userId: params.userId,
    });
  } else {
    const [existing] = await database
      .select({
        provider: integrationConnection.provider,
        userId: integrationConnection.userId,
      })
      .from(integrationConnection)
      .where(eq(integrationConnection.id, params.connectionId))
      .limit(1);
    if (existing) {
      context = integrationSecretContext({
        provider: existing.provider,
        userId: existing.userId,
      });
    }
  }
  const rows = await database
    .update(integrationConnection)
    .set({
      accessToken: encrypt(params.accessToken, context),
      expiresAt: params.expiresAt,
      lastRefreshedAt: now,
      refreshToken: params.refreshToken
        ? encrypt(params.refreshToken, context)
        : null,
      scopes: params.scopes,
      updatedAt: now,
    })
    .where(
      and(
        eq(integrationConnection.id, params.connectionId),
        sql`${integrationConnection.accessToken} = ${params.expectedAccessToken}`
      )
    )
    .returning({ id: integrationConnection.id });
  return rows.length > 0;
}

/** Déconnexion : la ligne survit sans jeton exploitable, pour que « Connecté » ne revienne pas tout seul. */
export async function markConnectionRevoked(params: {
  connectionId: string;
  userId: string;
}): Promise<boolean> {
  const database = await getDb();
  const now = new Date();
  const rows = await database
    .update(integrationConnection)
    .set({
      // Un jeton invalide ne doit plus jamais pouvoir être lu, même si la clé
      // du coffre change : on remplace la valeur chiffrée par une marque vide.
      accessToken: "",
      refreshToken: null,
      revokedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(integrationConnection.id, params.connectionId),
        eq(integrationConnection.userId, params.userId)
      )
    )
    .returning({ id: integrationConnection.id });
  return rows.length > 0;
}

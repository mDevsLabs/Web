import "server-only";

import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/queries";
import {
  type IntegrationConnection,
  integrationConnection,
} from "@/lib/db/schema";
import type { IntegrationProviderId } from "./providers";

/**
 * Gestion multi-comptes nommables des connexions externes (`IntegrationConnection`).
 *
 * Un compte principal (`isPrimary = true`) sert par défaut ; tout appelant peut
 * cibler explicitement un autre compte par identifiant UUID, alias personnalisé
 * (`displayAlias`), e-mail ou libellé renvoyé par le fournisseur.
 */

export const MAX_ACCOUNT_ALIAS_LENGTH = 48;

export function normalizeAccountAlias(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const cleaned = raw
    .trim()
    .replaceAll(/\s+/g, " ")
    .slice(0, MAX_ACCOUNT_ALIAS_LENGTH);
  return cleaned.length > 0 ? cleaned : null;
}

export async function listActiveConnectionsForProvider(params: {
  provider: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationConnection[]> {
  const database = await getDb();
  return database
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
    );
}

export async function getConnectionById(params: {
  connectionId: string;
  provider?: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationConnection | null> {
  const database = await getDb();
  const conditions = [
    eq(integrationConnection.id, params.connectionId),
    eq(integrationConnection.userId, params.userId),
    isNull(integrationConnection.revokedAt),
  ];
  if (params.provider) {
    conditions.push(eq(integrationConnection.provider, params.provider));
  }
  const [row] = await database
    .select()
    .from(integrationConnection)
    .where(and(...conditions))
    .limit(1);
  return row ?? null;
}

/**
 * Résout un compte par référence optionnelle (`id`, `displayAlias`, `accountEmail`,
 * `accountLabel`), avec repli automatique sur le compte principal actif.
 */
export async function getConnectionByRef(params: {
  accountRef?: string | null;
  provider: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationConnection | null> {
  const rows = await listActiveConnectionsForProvider({
    provider: params.provider,
    userId: params.userId,
  });
  if (rows.length === 0) {
    return null;
  }
  const ref = params.accountRef?.trim();
  if (!ref) {
    return rows[0] ?? null;
  }
  const lower = ref.toLowerCase();
  return (
    rows.find((row) => row.id === ref) ??
    rows.find((row) => row.displayAlias?.trim().toLowerCase() === lower) ??
    rows.find((row) => row.accountEmail?.trim().toLowerCase() === lower) ??
    rows.find((row) => row.accountLabel?.trim().toLowerCase() === lower) ??
    null
  );
}

export async function setPrimaryConnection(params: {
  connectionId: string;
  provider: IntegrationProviderId;
  userId: string;
}): Promise<boolean> {
  const database = await getDb();
  const now = new Date();
  return database.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: integrationConnection.id })
      .from(integrationConnection)
      .where(
        and(
          eq(integrationConnection.id, params.connectionId),
          eq(integrationConnection.userId, params.userId),
          eq(integrationConnection.provider, params.provider),
          isNull(integrationConnection.revokedAt)
        )
      )
      .limit(1);
    if (!target) {
      return false;
    }
    await tx
      .update(integrationConnection)
      .set({ isPrimary: false, updatedAt: now })
      .where(
        and(
          eq(integrationConnection.userId, params.userId),
          eq(integrationConnection.provider, params.provider),
          isNull(integrationConnection.revokedAt),
          ne(integrationConnection.id, params.connectionId)
        )
      );
    await tx
      .update(integrationConnection)
      .set({ isPrimary: true, updatedAt: now })
      .where(eq(integrationConnection.id, params.connectionId));
    return true;
  });
}

export async function renameConnection(params: {
  connectionId: string;
  displayAlias: string | null;
  provider: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationConnection | null> {
  const database = await getDb();
  const alias = normalizeAccountAlias(params.displayAlias);
  const [updated] = await database
    .update(integrationConnection)
    .set({ displayAlias: alias, updatedAt: new Date() })
    .where(
      and(
        eq(integrationConnection.id, params.connectionId),
        eq(integrationConnection.userId, params.userId),
        eq(integrationConnection.provider, params.provider),
        isNull(integrationConnection.revokedAt)
      )
    )
    .returning();
  return updated ?? null;
}

/** Après révocation du compte principal, promeut le plus ancien compte encore actif. */
export async function promoteNextPrimaryConnection(params: {
  provider: IntegrationProviderId;
  userId: string;
}): Promise<void> {
  const remaining = await listActiveConnectionsForProvider(params);
  if (remaining.length === 0 || remaining.some((r) => r.isPrimary)) {
    return;
  }
  await setPrimaryConnection({
    connectionId: remaining[0]!.id,
    provider: params.provider,
    userId: params.userId,
  });
}

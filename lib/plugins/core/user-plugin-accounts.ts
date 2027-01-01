import "server-only";

import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/queries";
import {
  type UserPluginAccount,
  userPlugin,
  userPluginAccount,
} from "@/lib/db/schema";
import { normalizeAccountAlias } from "@/lib/integrations/accounts";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  pluginSecretContext,
} from "@/lib/mcp/encryption";

/**
 * Comptes OAuth multiples et nommables pour un plugin personnel (`UserPlugin`).
 *
 * Chaque jeton est chiffré avec l'AAD du couple `(pluginId, userId)` afin
 * d'interdire tout déplacement de ciphertext entre plugins ou comptes mAI.
 */

export type UserPluginAccountSummary = {
  accountEmail: string | null;
  accountLabel: string | null;
  displayAlias: string | null;
  expiresAt: string | null;
  id: string;
  isPrimary: boolean;
  scopes: string[];
};

export async function listUserPluginAccounts(params: {
  pluginId: string;
  userId: string;
}): Promise<UserPluginAccount[]> {
  const database = await getDb();
  return database
    .select()
    .from(userPluginAccount)
    .where(
      and(
        eq(userPluginAccount.pluginId, params.pluginId),
        eq(userPluginAccount.userId, params.userId),
        isNull(userPluginAccount.revokedAt)
      )
    )
    .orderBy(desc(userPluginAccount.isPrimary), userPluginAccount.createdAt);
}

export async function listUserPluginAccountSummaries(params: {
  pluginId: string;
  userId: string;
}): Promise<UserPluginAccountSummary[]> {
  const rows = await listUserPluginAccounts(params);
  return rows.map((row) => ({
    accountEmail: row.accountEmail ?? null,
    accountLabel: row.accountLabel ?? null,
    displayAlias: row.displayAlias ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    id: row.id,
    isPrimary: Boolean(row.isPrimary),
    scopes: row.scopes ? row.scopes.split(/[\s,]+/).filter(Boolean) : [],
  }));
}

export async function upsertUserPluginAccount(params: {
  accessToken: string;
  accountEmail?: string | null;
  accountLabel: string;
  displayAlias?: string | null;
  expiresAt?: Date | null;
  makePrimary?: boolean;
  pluginId: string;
  providerAccountId?: string | null;
  refreshToken?: string | null;
  scopes?: string;
  userId: string;
}): Promise<UserPluginAccount | undefined> {
  if (!isEncryptionConfigured()) {
    throw new Error("La connexion sécurisée est momentanément indisponible.");
  }
  const database = await getDb();
  const existing = await listUserPluginAccounts({
    pluginId: params.pluginId,
    userId: params.userId,
  });
  const providerAccountId = (
    params.providerAccountId?.trim() ||
    params.accountEmail?.trim().toLowerCase() ||
    params.accountLabel.trim().toLowerCase() ||
    `account-${existing.length + 1}`
  ).slice(0, 160);
  const matching = existing.find(
    (r) => r.providerAccountId === providerAccountId
  );
  const hasOtherPrimary = existing.some(
    (r) => r.providerAccountId !== providerAccountId && r.isPrimary
  );
  const shouldBePrimary =
    params.makePrimary === true
      ? true
      : matching
        ? matching.isPrimary || !hasOtherPrimary
        : !hasOtherPrimary;
  const alias =
    params.displayAlias === undefined
      ? (matching?.displayAlias ?? null)
      : normalizeAccountAlias(params.displayAlias);

  const context = pluginSecretContext({
    pluginId: params.pluginId,
    userId: params.userId,
  });
  const now = new Date();
  const [row] = await database
    .insert(userPluginAccount)
    .values({
      accessTokenEncrypted: encrypt(params.accessToken, context),
      accountEmail: params.accountEmail ?? null,
      accountLabel: params.accountLabel.slice(0, 120),
      createdAt: now,
      displayAlias: alias,
      expiresAt: params.expiresAt ?? null,
      isPrimary: shouldBePrimary,
      pluginId: params.pluginId,
      providerAccountId,
      refreshTokenEncrypted: params.refreshToken
        ? encrypt(params.refreshToken, context)
        : null,
      revokedAt: null,
      scopes: params.scopes ?? "",
      updatedAt: now,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        accessTokenEncrypted: encrypt(params.accessToken, context),
        accountEmail: params.accountEmail ?? null,
        accountLabel: params.accountLabel.slice(0, 120),
        displayAlias: alias,
        expiresAt: params.expiresAt ?? null,
        isPrimary: shouldBePrimary,
        refreshTokenEncrypted: params.refreshToken
          ? encrypt(params.refreshToken, context)
          : null,
        revokedAt: null,
        scopes: params.scopes ?? "",
        updatedAt: now,
      },
      target: [userPluginAccount.pluginId, userPluginAccount.providerAccountId],
    })
    .returning();

  await database
    .update(userPlugin)
    .set({
      connectedAccount: (alias ?? params.accountLabel).slice(0, 120),
      isEnabled: true,
      updatedAt: now,
    })
    .where(
      and(
        eq(userPlugin.id, params.pluginId),
        eq(userPlugin.userId, params.userId)
      )
    );

  return row;
}

export async function readUserPluginAccountToken(params: {
  accountRef?: string | null;
  pluginId: string;
  userId: string;
}): Promise<{ account: UserPluginAccount; token: string } | null> {
  const rows = await listUserPluginAccounts({
    pluginId: params.pluginId,
    userId: params.userId,
  });
  if (rows.length === 0) {
    return null;
  }
  const ref = params.accountRef?.trim();
  const lower = ref?.toLowerCase();
  const account = ref
    ? (rows.find((r) => r.id === ref) ??
      rows.find((r) => r.displayAlias?.trim().toLowerCase() === lower) ??
      rows.find((r) => r.accountEmail?.trim().toLowerCase() === lower) ??
      rows.find((r) => r.accountLabel?.trim().toLowerCase() === lower) ??
      null)
    : (rows[0] ?? null);
  if (!account) {
    return null;
  }
  const context = pluginSecretContext({
    pluginId: params.pluginId,
    userId: params.userId,
  });
  const token = decrypt(account.accessTokenEncrypted, context);
  return token ? { account, token } : null;
}

export async function renameUserPluginAccount(params: {
  accountId: string;
  displayAlias: string | null;
  pluginId: string;
  userId: string;
}): Promise<boolean> {
  const database = await getDb();
  const [updated] = await database
    .update(userPluginAccount)
    .set({
      displayAlias: normalizeAccountAlias(params.displayAlias),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(userPluginAccount.id, params.accountId),
        eq(userPluginAccount.pluginId, params.pluginId),
        eq(userPluginAccount.userId, params.userId),
        isNull(userPluginAccount.revokedAt)
      )
    )
    .returning({ id: userPluginAccount.id });
  return Boolean(updated);
}

export async function setPrimaryUserPluginAccount(params: {
  accountId: string;
  pluginId: string;
  userId: string;
}): Promise<boolean> {
  const database = await getDb();
  const now = new Date();
  return database.transaction(async (tx) => {
    const [target] = await tx
      .select({
        accountLabel: userPluginAccount.accountLabel,
        displayAlias: userPluginAccount.displayAlias,
        id: userPluginAccount.id,
      })
      .from(userPluginAccount)
      .where(
        and(
          eq(userPluginAccount.id, params.accountId),
          eq(userPluginAccount.pluginId, params.pluginId),
          eq(userPluginAccount.userId, params.userId),
          isNull(userPluginAccount.revokedAt)
        )
      )
      .limit(1);
    if (!target) {
      return false;
    }
    await tx
      .update(userPluginAccount)
      .set({ isPrimary: false, updatedAt: now })
      .where(
        and(
          eq(userPluginAccount.pluginId, params.pluginId),
          eq(userPluginAccount.userId, params.userId),
          isNull(userPluginAccount.revokedAt),
          ne(userPluginAccount.id, params.accountId)
        )
      );
    await tx
      .update(userPluginAccount)
      .set({ isPrimary: true, updatedAt: now })
      .where(eq(userPluginAccount.id, params.accountId));
    await tx
      .update(userPlugin)
      .set({
        connectedAccount: (
          target.displayAlias ??
          target.accountLabel ??
          ""
        ).slice(0, 120),
        updatedAt: now,
      })
      .where(
        and(
          eq(userPlugin.id, params.pluginId),
          eq(userPlugin.userId, params.userId)
        )
      );
    return true;
  });
}

export async function revokeUserPluginAccount(params: {
  accountId: string;
  pluginId: string;
  userId: string;
}): Promise<boolean> {
  const database = await getDb();
  const now = new Date();
  const [revoked] = await database
    .update(userPluginAccount)
    .set({
      accessTokenEncrypted: "",
      refreshTokenEncrypted: null,
      revokedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(userPluginAccount.id, params.accountId),
        eq(userPluginAccount.pluginId, params.pluginId),
        eq(userPluginAccount.userId, params.userId)
      )
    )
    .returning({ id: userPluginAccount.id });
  if (!revoked) {
    return false;
  }
  const remaining = await listUserPluginAccounts({
    pluginId: params.pluginId,
    userId: params.userId,
  });
  if (remaining.length > 0 && !remaining.some((r) => r.isPrimary)) {
    await setPrimaryUserPluginAccount({
      accountId: remaining[0]!.id,
      pluginId: params.pluginId,
      userId: params.userId,
    });
  } else if (remaining.length === 0) {
    await database
      .update(userPlugin)
      .set({ connectedAccount: null, updatedAt: now })
      .where(
        and(
          eq(userPlugin.id, params.pluginId),
          eq(userPlugin.userId, params.userId)
        )
      );
  }
  return true;
}

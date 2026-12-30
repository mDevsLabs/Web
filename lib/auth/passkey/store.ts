import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { extractPgErrorInfo } from "@/lib/auth/oauth/repository";
import { dbReady, getHttpDb } from "@/lib/db/queries/connection";
import {
  type UserPasskey,
  userPasskeySettings,
  userPasskeys,
} from "@/lib/db/schema";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

/**
 * Persistance des clés d'accès WebAuthn (`user_passkeys` et
 * `user_passkey_settings`).
 *
 * - Les clés publiques sont strictement isolées par `user_id`.
 * - Les fonctions exposées à l'UI ne renvoient jamais la clé publique brute.
 * - `hasActiveUserPasskeys` est fail-closed en cas d'erreur de base.
 */

export const MAX_PASSKEYS_PER_USER = 10;

export type PublicUserPasskey = {
  backedUp: boolean;
  createdAt: string;
  deviceType: "multiDevice" | "singleDevice";
  id: string;
  lastUsedAt: string | null;
  name: string;
  transports: string[];
};

export type UserPasskeyStatus = {
  enabled: boolean;
  maxPasskeys: number;
  passkeys: PublicUserPasskey[];
  updatedAt: string | null;
};

function toPublicPasskey(row: UserPasskey): PublicUserPasskey {
  return {
    backedUp: Boolean(row.backedUp),
    createdAt: row.createdAt.toISOString(),
    deviceType:
      row.deviceType === "multiDevice" ? "multiDevice" : "singleDevice",
    id: row.id,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    name: row.name,
    transports: Array.isArray(row.transports) ? row.transports : [],
  };
}

async function resolvePasskeyReadDb() {
  if (
    isCloudflareRuntime() &&
    (process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim())
  ) {
    return getHttpDb();
  }
  return dbReady();
}

export async function getUserPasskeyStatus(
  userId: string
): Promise<UserPasskeyStatus> {
  const db = await resolvePasskeyReadDb();
  const [settingsRows, passkeyRows] = await Promise.all([
    db
      .select({
        enabled: userPasskeySettings.enabled,
        updatedAt: userPasskeySettings.updatedAt,
      })
      .from(userPasskeySettings)
      .where(eq(userPasskeySettings.userId, userId))
      .limit(1),
    db
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, userId))
      .orderBy(desc(userPasskeys.createdAt)),
  ]);

  const settings = settingsRows[0];
  return {
    enabled: Boolean(settings?.enabled),
    maxPasskeys: MAX_PASSKEYS_PER_USER,
    passkeys: passkeyRows.map(toPublicPasskey),
    updatedAt: settings?.updatedAt ? settings.updatedAt.toISOString() : null,
  };
}

export async function getActiveUserPasskeyCredentials(
  userId: string
): Promise<{ enabled: boolean; credentials: UserPasskey[] }> {
  const db = await resolvePasskeyReadDb();
  const [settingsRows, passkeyRows] = await Promise.all([
    db
      .select({ enabled: userPasskeySettings.enabled })
      .from(userPasskeySettings)
      .where(eq(userPasskeySettings.userId, userId))
      .limit(1),
    db
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, userId))
      .orderBy(desc(userPasskeys.createdAt)),
  ]);

  const enabled = Boolean(settingsRows[0]?.enabled);
  return {
    credentials: enabled ? passkeyRows : [],
    enabled,
  };
}

/**
 * Indique si le compte possède le système de clés d'accès activé avec au moins
 * une clé enregistrée. Fail-closed en cas d'erreur de base.
 */
export async function hasActiveUserPasskeys(userId: string): Promise<boolean> {
  try {
    const active = await getActiveUserPasskeyCredentials(userId);
    return active.enabled && active.credentials.length > 0;
  } catch (error) {
    console.error(
      "[passkey] Impossible de vérifier l'état des clés d'accès :",
      error instanceof Error ? error.message : error
    );
    throw new Error("passkey_state_unavailable");
  }
}

export async function setUserPasskeysEnabled(
  userId: string,
  enabled: boolean
): Promise<{ enabled: boolean; updatedAt: string }> {
  const db = await dbReady();
  const now = new Date();
  await db
    .insert(userPasskeySettings)
    .values({
      enabled,
      updatedAt: now,
      userId,
    })
    .onConflictDoUpdate({
      set: {
        enabled,
        updatedAt: now,
      },
      target: userPasskeySettings.userId,
    });
  return { enabled, updatedAt: now.toISOString() };
}

export async function listUserPasskeyCredentialIds(
  userId: string
): Promise<Array<{ credentialId: string; transports: string[] }>> {
  const db = await resolvePasskeyReadDb();
  const rows = await db
    .select({
      credentialId: userPasskeys.credentialId,
      transports: userPasskeys.transports,
    })
    .from(userPasskeys)
    .where(eq(userPasskeys.userId, userId));
  return rows.map((row) => ({
    credentialId: row.credentialId,
    transports: Array.isArray(row.transports) ? row.transports : [],
  }));
}

export async function findUserPasskeyByCredentialId(
  userId: string,
  credentialId: string
): Promise<UserPasskey | null> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(userPasskeys)
    .where(
      and(
        eq(userPasskeys.userId, userId),
        eq(userPasskeys.credentialId, credentialId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

export type CreatePasskeyResult =
  | { ok: true; passkey: PublicUserPasskey }
  | { ok: false; reason: "duplicate" | "limit_reached" };

export async function createUserPasskey(params: {
  aaguid: string | null;
  algorithm: number;
  backedUp: boolean;
  counter: number;
  credentialId: string;
  deviceType: "multiDevice" | "singleDevice";
  name: string;
  publicKey: string;
  transports: string[];
  userId: string;
}): Promise<CreatePasskeyResult> {
  const db = await dbReady();
  const existing = await db
    .select({ id: userPasskeys.id })
    .from(userPasskeys)
    .where(eq(userPasskeys.userId, params.userId));
  if (existing.length >= MAX_PASSKEYS_PER_USER) {
    return { ok: false, reason: "limit_reached" };
  }

  try {
    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(userPasskeys)
        .values({
          aaguid: params.aaguid,
          algorithm: params.algorithm,
          backedUp: params.backedUp,
          counter: params.counter,
          credentialId: params.credentialId,
          deviceType: params.deviceType,
          name: params.name,
          publicKey: params.publicKey,
          transports: params.transports,
          userId: params.userId,
        })
        .returning();

      await tx
        .insert(userPasskeySettings)
        .values({
          enabled: true,
          updatedAt: new Date(),
          userId: params.userId,
        })
        .onConflictDoUpdate({
          set: {
            enabled: true,
            updatedAt: new Date(),
          },
          target: userPasskeySettings.userId,
        });

      return row;
    });

    return { ok: true, passkey: toPublicPasskey(inserted) };
  } catch (error) {
    const info = extractPgErrorInfo(error);
    if (info.code === "23505") {
      return { ok: false, reason: "duplicate" };
    }
    throw error;
  }
}

export async function recordPasskeyUsage(params: {
  id: string;
  nextCounter: number;
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(userPasskeys)
    .set({
      counter: params.nextCounter,
      lastUsedAt: new Date(),
    })
    .where(
      and(
        eq(userPasskeys.id, params.id),
        eq(userPasskeys.userId, params.userId)
      )
    );
}

export async function renameUserPasskey(params: {
  id: string;
  name: string;
  userId: string;
}): Promise<PublicUserPasskey | null> {
  const db = await dbReady();
  const [updated] = await db
    .update(userPasskeys)
    .set({ name: params.name })
    .where(
      and(
        eq(userPasskeys.id, params.id),
        eq(userPasskeys.userId, params.userId)
      )
    )
    .returning();
  return updated ? toPublicPasskey(updated) : null;
}

export async function deleteUserPasskey(params: {
  id: string;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const deleted = await db
    .delete(userPasskeys)
    .where(
      and(
        eq(userPasskeys.id, params.id),
        eq(userPasskeys.userId, params.userId)
      )
    )
    .returning({ id: userPasskeys.id });
  return deleted.length > 0;
}

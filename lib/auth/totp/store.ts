import "server-only";

import { and, eq, isNull, lt, or } from "drizzle-orm";
import { dbReady, getHttpDb } from "@/lib/db/queries/connection";
import { userTotp } from "@/lib/db/schema";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  needsReencrypt,
  totpSecretContext,
} from "@/lib/mcp/encryption";
import { isCloudflareRuntime } from "@/lib/runtime/platform";
import {
  buildTotpOtpauthUrl,
  generateTotpSecret,
  verifyTotpCodeWithStep,
} from "./core";
import {
  BACKUP_CODE_COUNT,
  generateRecoveryCodes,
  hashTotpBackupCode,
  verifyTotpBackupCodeHash,
} from "./recovery-codes";

/**
 * Persistance sécurisée du second facteur TOTP (`user_totp`).
 *
 * - `secret` est TOUJOURS chiffré avec AES-256-GCM (`MCP_ENCRYPTION_KEY`) et
 *   contexte lié au compte (`totp:<userId>`), authentifié par AAD.
 * - `backup_codes` ne stocke que des empreintes `scrypt` salées individuelles.
 * - `last_used_step` assure l'anti-rejeu atomique (RFC 6238 §5.2).
 */

export function encryptTotpSecret(
  secretBase32: string,
  userId: string
): string {
  return encrypt(secretBase32, totpSecretContext({ userId }));
}

export function decryptTotpSecret(
  storedSecret: string,
  userId: string
): string | null {
  if (!storedSecret) {
    return null;
  }
  const plain = decrypt(storedSecret, totpSecretContext({ userId }));
  return plain || null;
}

export function isTotpVaultConfigured(): boolean {
  return isEncryptionConfigured();
}

export type UserTotpStatus = {
  backupCodesRemaining: number;
  enrolled: boolean;
  recoveryCodesTotal: number;
  vaultConfigured: boolean;
  verified: boolean;
  verifiedAt: string | null;
};

async function resolveTotpReadDb() {
  if (
    isCloudflareRuntime() &&
    (process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim())
  ) {
    return getHttpDb();
  }
  return dbReady();
}

export async function getUserTotpStatus(
  userId: string
): Promise<UserTotpStatus> {
  const vaultConfigured = isTotpVaultConfigured();
  const db = await resolveTotpReadDb();
  const [row] = await db
    .select({
      backupCodes: userTotp.backupCodes,
      verified: userTotp.verified,
      verifiedAt: userTotp.verifiedAt,
    })
    .from(userTotp)
    .where(eq(userTotp.userId, userId))
    .limit(1);

  if (!row) {
    return {
      backupCodesRemaining: 0,
      enrolled: false,
      recoveryCodesTotal: BACKUP_CODE_COUNT,
      vaultConfigured,
      verified: false,
      verifiedAt: null,
    };
  }

  return {
    backupCodesRemaining: Array.isArray(row.backupCodes)
      ? row.backupCodes.length
      : 0,
    enrolled: true,
    recoveryCodesTotal: BACKUP_CODE_COUNT,
    vaultConfigured,
    verified: Boolean(row.verified),
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
  };
}

export async function isUserTotpEnabled(userId: string): Promise<boolean> {
  try {
    const db = await resolveTotpReadDb();
    const [row] = await db
      .select({ verified: userTotp.verified })
      .from(userTotp)
      .where(eq(userTotp.userId, userId))
      .limit(1);
    return Boolean(row?.verified);
  } catch (error) {
    // FAIL-CLOSED : une base illisible ne doit jamais faire croire que la 2FA
    // est désactivée. L'appelant renvoie 503 au lieu d'émettre une session.
    console.error(
      "[totp] Impossible de vérifier l'état TOTP du compte :",
      error instanceof Error ? error.message : error
    );
    throw new Error("totp_state_unavailable");
  }
}

export async function enrollUserTotp(params: {
  accountLabel: string;
  issuer?: string;
  userId: string;
}): Promise<{
  backupCodes: string[];
  otpauthUrl: string;
  secret: string;
}> {
  const db = await dbReady();
  const secret = generateTotpSecret();
  const backupCodes = generateRecoveryCodes(BACKUP_CODE_COUNT);
  const [encryptedSecret, hashedCodes] = await Promise.all([
    Promise.resolve(encryptTotpSecret(secret, params.userId)),
    Promise.all(backupCodes.map((code) => hashTotpBackupCode(code))),
  ]);

  await db
    .insert(userTotp)
    .values({
      backupCodes: hashedCodes,
      lastUsedStep: null,
      secret: encryptedSecret,
      userId: params.userId,
      verified: false,
      verifiedAt: null,
    })
    .onConflictDoUpdate({
      set: {
        backupCodes: hashedCodes,
        lastUsedStep: null,
        secret: encryptedSecret,
        verified: false,
        verifiedAt: null,
      },
      target: userTotp.userId,
    })
    .returning();

  return {
    backupCodes,
    otpauthUrl: buildTotpOtpauthUrl({
      accountLabel: params.accountLabel,
      issuer: params.issuer,
      secret,
    }),
    secret,
  };
}

export async function verifyUserTotp(params: {
  code: string;
  requireVerified?: boolean;
  timestampMs?: number;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(userTotp)
    .where(eq(userTotp.userId, params.userId))
    .limit(1);

  if (!row) {
    return false;
  }
  if (params.requireVerified && !row.verified) {
    return false;
  }

  const secret = decryptTotpSecret(row.secret, params.userId);
  if (!secret) {
    return false;
  }

  const match = verifyTotpCodeWithStep(secret, params.code, {
    timestampMs: params.timestampMs,
  });
  if (!match.matched) {
    return false;
  }

  // Protection anti-rejeu (RFC 6238 §5.2) : un pas déjà consommé ou antérieur
  // est systématiquement refusé, y compris lors d'appels concurrents.
  if (row.lastUsedStep !== null && match.step <= row.lastUsedStep) {
    return false;
  }

  const shouldReencrypt = needsReencrypt(row.secret);
  const updated = await db
    .update(userTotp)
    .set({
      lastUsedStep: match.step,
      ...(shouldReencrypt
        ? { secret: encryptTotpSecret(secret, params.userId) }
        : {}),
      ...(row.verified ? {} : { verified: true, verifiedAt: new Date() }),
    })
    .where(
      and(
        eq(userTotp.userId, params.userId),
        or(isNull(userTotp.lastUsedStep), lt(userTotp.lastUsedStep, match.step))
      )
    )
    .returning({ userId: userTotp.userId });

  return updated.length > 0;
}

export async function verifyUserBackupCode(params: {
  code: string;
  requireVerified?: boolean;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(userTotp)
    .where(eq(userTotp.userId, params.userId))
    .limit(1);

  if (!row || row.backupCodes.length === 0) {
    return false;
  }
  if (params.requireVerified && !row.verified) {
    return false;
  }

  let matchedIndex = -1;
  for (let i = 0; i < row.backupCodes.length; i++) {
    if (await verifyTotpBackupCodeHash(params.code, row.backupCodes[i])) {
      matchedIndex = i;
      break;
    }
  }
  if (matchedIndex === -1) {
    return false;
  }

  const remaining = row.backupCodes.filter((_, idx) => idx !== matchedIndex);
  const updated = await db
    .update(userTotp)
    .set({ backupCodes: remaining })
    .where(
      and(
        eq(userTotp.userId, params.userId),
        eq(userTotp.backupCodes, row.backupCodes)
      )
    )
    .returning();

  return updated.length > 0;
}

export async function verifyUserTotpOrBackupCode(params: {
  code: string;
  requireVerified?: boolean;
  timestampMs?: number;
  userId: string;
}): Promise<{ method?: "backup_code" | "totp"; valid: boolean }> {
  const cleaned = params.code.trim();
  if (!cleaned) {
    return { valid: false };
  }
  if (/^\d{6}$/.test(cleaned)) {
    const ok = await verifyUserTotp({
      code: cleaned,
      requireVerified: params.requireVerified,
      timestampMs: params.timestampMs,
      userId: params.userId,
    });
    // Un code de récupération fait 40 caractères (ou 10 en format historique) :
    // court-circuiter sur 6 chiffres évite 10 dérivations `scrypt` inutiles.
    return ok ? { method: "totp", valid: true } : { valid: false };
  }
  const backupOk = await verifyUserBackupCode({
    code: cleaned,
    requireVerified: params.requireVerified,
    userId: params.userId,
  });
  return backupOk ? { method: "backup_code", valid: true } : { valid: false };
}

/** Suppression réelle de l'enrôlement TOTP (jamais de soft-delete trompeur). */
export async function disableUserTotp(userId: string): Promise<boolean> {
  const db = await dbReady();
  const deleted = await db
    .delete(userTotp)
    .where(eq(userTotp.userId, userId))
    .returning({ userId: userTotp.userId });
  return deleted.length > 0;
}

/**
 * Régénère 10 codes de récupération de 40 caractères à usage unique
 * (retournés en clair une seule fois ; les anciens sont immédiatement invalidés).
 */
export async function regenerateUserBackupCodes(
  userId: string
): Promise<string[] | null> {
  const db = await dbReady();
  const [row] = await db
    .select({ verified: userTotp.verified })
    .from(userTotp)
    .where(eq(userTotp.userId, userId))
    .limit(1);
  if (!row?.verified) {
    return null;
  }
  const backupCodes = generateRecoveryCodes(BACKUP_CODE_COUNT);
  const hashedCodes = await Promise.all(
    backupCodes.map((code) => hashTotpBackupCode(code))
  );
  const updated = await db
    .update(userTotp)
    .set({ backupCodes: hashedCodes })
    .where(eq(userTotp.userId, userId))
    .returning({ userId: userTotp.userId });
  return updated.length > 0 ? backupCodes : null;
}

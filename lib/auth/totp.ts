import "server-only";

import {
  createHmac,
  randomBytes,
  randomInt,
  type ScryptOptions,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { and, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { userTotp } from "@/lib/db/schema";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  needsReencrypt,
  totpSecretContext,
} from "@/lib/mcp/encryption";

/**
 * Gestion sécurisée du second facteur TOTP (`user_totp`).
 *
 * - `user_totp.secret` est TOUJOURS chiffré avec le coffre AES-256-GCM
 *   (`MCP_ENCRYPTION_KEY`) et un contexte lié au `userId` (`totp:<userId>`),
 *   authentifié par AAD : un ciphertext déplacé vers un autre compte échoue
 *   au déchiffrement.
 * - `user_totp.backup_codes` ne stocke que des empreintes `scrypt` salées
 *   individuelles ; les codes en clair ne sont retournés qu'une fois à
 *   l'enrôlement et chaque code consommé est retiré.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BACKUP_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const BACKUP_CODE_COUNT = 8;
const BACKUP_CODE_LENGTH = 10;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 32;
const SCRYPT_SALT_LEN = 16;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SCRYPT_HASH_RE =
  /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;

function scryptAsync(
  value: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(value, salt, keylen, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret
    .trim()
    .toUpperCase()
    .replace(/[\s=-]+/g, "");
  if (!clean) {
    return Buffer.alloc(0);
  }
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error("Secret TOTP base32 invalide.");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(randomBytes(byteLength));
}

export function buildTotpOtpauthUrl(params: {
  accountLabel: string;
  issuer?: string;
  secret: string;
}): string {
  const issuer = params.issuer?.trim() || "mAI";
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountLabel.trim())}`;
  const query = new URLSearchParams({
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    issuer,
    period: String(TOTP_PERIOD_SECONDS),
    secret: params.secret,
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS,
  digits = TOTP_DIGITS
): string {
  const key = decodeBase32(secretBase32);
  if (key.length === 0) {
    throw new Error("Secret TOTP vide.");
  }
  const counter = Math.floor(timestampMs / 1000 / periodSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const digest = createHmac("sha1", key).update(counterBuf).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, "0");
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  options?: { timestampMs?: number; window?: number }
): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }
  const timestampMs = options?.timestampMs ?? Date.now();
  const window = options?.window ?? 1;
  const providedBuf = Buffer.from(normalized, "utf8");

  let matched = false;
  for (let step = -window; step <= window; step++) {
    const candidate = generateTotpCode(
      secretBase32,
      timestampMs + step * TOTP_PERIOD_SECONDS * 1000
    );
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === providedBuf.length &&
      timingSafeEqual(candidateBuf, providedBuf)
    ) {
      matched = true;
    }
  }
  return matched;
}

function normalizeBackupCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function generateRawBackupCode(): string {
  let raw = "";
  for (let i = 0; i < BACKUP_CODE_LENGTH; i++) {
    raw += BACKUP_CODE_ALPHABET[randomInt(0, BACKUP_CODE_ALPHABET.length)];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

export async function hashTotpBackupCode(code: string): Promise<string> {
  const normalized = normalizeBackupCode(code);
  if (!normalized) {
    throw new Error("Code de secours vide.");
  }
  const salt = randomBytes(SCRYPT_SALT_LEN);
  const digest = await scryptAsync(normalized, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    maxmem: SCRYPT_MAXMEM,
    p: SCRYPT_P,
    r: SCRYPT_R,
  });
  return [
    SCRYPT_PREFIX,
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString("base64"),
    digest.toString("base64"),
  ].join("$");
}

export async function verifyTotpBackupCodeHash(
  code: string,
  expectedHash: string
): Promise<boolean> {
  const normalized = normalizeBackupCode(code);
  if (!normalized) {
    return false;
  }
  const match = SCRYPT_HASH_RE.exec(expectedHash);
  if (!match) {
    return false;
  }
  const N = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 4096 ||
    N > 131_072 ||
    r < 1 ||
    r > 16 ||
    p < 1 ||
    p > 4
  ) {
    return false;
  }
  const salt = Buffer.from(match[4], "base64");
  const expectedDigest = Buffer.from(match[5], "base64");
  if (
    salt.length < SCRYPT_SALT_LEN ||
    expectedDigest.length !== SCRYPT_KEY_LEN
  ) {
    return false;
  }
  const derived = await scryptAsync(normalized, salt, expectedDigest.length, {
    N,
    maxmem: SCRYPT_MAXMEM,
    p,
    r,
  });
  return (
    derived.length === expectedDigest.length &&
    timingSafeEqual(derived, expectedDigest)
  );
}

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
  const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () =>
    generateRawBackupCode()
  );
  const [encryptedSecret, hashedCodes] = await Promise.all([
    Promise.resolve(encryptTotpSecret(secret, params.userId)),
    Promise.all(backupCodes.map((code) => hashTotpBackupCode(code))),
  ]);

  await db
    .insert(userTotp)
    .values({
      backupCodes: hashedCodes,
      secret: encryptedSecret,
      userId: params.userId,
      verified: false,
      verifiedAt: null,
    })
    .onConflictDoUpdate({
      set: {
        backupCodes: hashedCodes,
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

export function isTotpVaultConfigured(): boolean {
  return isEncryptionConfigured();
}

export type UserTotpStatus = {
  enrolled: boolean;
  verified: boolean;
  verifiedAt: string | null;
  backupCodesRemaining: number;
  vaultConfigured: boolean;
};

export async function getUserTotpStatus(
  userId: string
): Promise<UserTotpStatus> {
  const vaultConfigured = isTotpVaultConfigured();
  const db = await dbReady();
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
    vaultConfigured,
    verified: Boolean(row.verified),
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
  };
}

export async function isUserTotpEnabled(userId: string): Promise<boolean> {
  try {
    const db = await dbReady();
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

export async function verifyUserTotp(params: {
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

  if (!verifyTotpCode(secret, params.code)) {
    return false;
  }

  const shouldReencrypt = needsReencrypt(row.secret);
  if (!row.verified || shouldReencrypt) {
    await db
      .update(userTotp)
      .set({
        ...(shouldReencrypt
          ? { secret: encryptTotpSecret(secret, params.userId) }
          : {}),
        ...(row.verified ? {} : { verified: true, verifiedAt: new Date() }),
      })
      .where(eq(userTotp.userId, params.userId))
      .returning();
  }

  return true;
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
      userId: params.userId,
    });
    if (ok) {
      return { method: "totp", valid: true };
    }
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

/** Régénère 8 codes de secours à usage unique (retournés en clair une seule fois). */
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
  const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () =>
    generateRawBackupCode()
  );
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

import {
  randomBytes,
  randomInt,
  type ScryptOptions,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

/**
 * Génération, formatage, normalisation et hachage `scrypt` des codes de
 * récupération 2FA (10 codes de 40 caractères alphanumériques sans ambiguïté,
 * soit 200 bits d'entropie par code).
 *
 * Les empreintes suivent le format `scrypt$N$r$p$salt$digest`, compatible avec
 * les anciens codes à 10 caractères et avec la maintenance des secrets.
 */

export const BACKUP_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const BACKUP_CODE_COUNT = 10;
export const BACKUP_CODE_LENGTH = 40;
export const BACKUP_CODE_GROUP_SIZE = 5;
/** Longueur maximale acceptée par les formulaires/API (40 car. + tirets/espaces). */
export const BACKUP_CODE_MAX_INPUT_LENGTH = 96;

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

/** Normalise un code saisi : majuscules et retrait des tirets/espaces. */
export function normalizeBackupCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Formate un code brut en groupes de 5 caractères séparés par des tirets. */
export function formatBackupCode(rawCode: string): string {
  const normalized = normalizeBackupCode(rawCode);
  return (
    normalized
      .match(new RegExp(`.{1,${BACKUP_CODE_GROUP_SIZE}}`, "g"))
      ?.join("-") ?? normalized
  );
}

/** Génère un code de récupération unique de 40 caractères (affiché 8×5). */
export function generateRawBackupCode(): string {
  let raw = "";
  for (let i = 0; i < BACKUP_CODE_LENGTH; i++) {
    raw += BACKUP_CODE_ALPHABET[randomInt(0, BACKUP_CODE_ALPHABET.length)];
  }
  return formatBackupCode(raw);
}

/** Génère un lot garanti sans doublon de codes de récupération. */
export function generateRecoveryCodes(count = BACKUP_CODE_COUNT): string[] {
  const seen = new Set<string>();
  const codes: string[] = [];
  while (codes.length < count) {
    const code = generateRawBackupCode();
    if (!seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  }
  return codes;
}

export async function hashTotpBackupCode(code: string): Promise<string> {
  const normalized = normalizeBackupCode(code);
  if (!normalized) {
    throw new Error("Code de récupération vide.");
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

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Moteur TOTP pur conforme à la RFC 6238 (HMAC-SHA-1, 6 chiffres, pas de 30 s).
 *
 * Paramètres choisis pour une compatibilité maximale avec les applications
 * d'authentification grand public (Microsoft Authenticator, Google Authenticator,
 * Mots de passe d'Apple, 1Password, Bitwarden, Proton Pass, Authy) :
 * - secret aléatoire 160 bits encodé en Base32 sans remplissage `=` ;
 * - URI `otpauth://` encodée strictement selon RFC 3986 (`%20` pour les espaces).
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Fenêtre par défaut ±2 pas (±60 s) pour absorber les dérives d'horloge mobiles. */
export const TOTP_DEFAULT_WINDOW = 2;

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

/** Génère un secret Base32 aléatoire sans padding (160 bits par défaut). */
export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(randomBytes(byteLength));
}

/** Formate un secret Base32 par groupes de 4 caractères pour la saisie manuelle. */
export function formatTotpSecret(secret: string): string {
  const clean = secret.trim().toUpperCase().replace(/\s+/g, "");
  return clean.match(/.{1,4}/g)?.join(" ") ?? clean;
}

/**
 * Construit l'URI `otpauth://totp/...` encodée RFC 3986 (`%20` et non `+`)
 * afin d'être reconnue de manière homogène sur iOS, Android et desktop.
 */
export function buildTotpOtpauthUrl(params: {
  accountLabel: string;
  issuer?: string;
  secret: string;
}): string {
  const issuer = params.issuer?.trim() || "mAI";
  const account = params.accountLabel.trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = [
    ["secret", params.secret.trim().toUpperCase().replace(/[=]+$/g, "")],
    ["issuer", issuer],
    ["algorithm", "SHA1"],
    ["digits", String(TOTP_DIGITS)],
    ["period", String(TOTP_PERIOD_SECONDS)],
  ]
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
    )
    .join("&");
  return `otpauth://totp/${label}?${query}`;
}

/** Calcule le pas de temps RFC 6238 pour un horodatage donné en millisecondes. */
export function getTotpStep(
  timestampMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS
): number {
  return Math.floor(timestampMs / 1000 / periodSeconds);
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
  const counter = getTotpStep(timestampMs, periodSeconds);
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

export type TotpStepMatch =
  { matched: true; step: number } | { matched: false; step: null };

/**
 * Vérifie un code TOTP à 6 chiffres en temps constant sur la fenêtre
 * `[-window, +window]` et retourne le pas de temps correspondant pour la
 * protection anti-rejeu (RFC 6238 §5.2).
 */
export function verifyTotpCodeWithStep(
  secretBase32: string,
  code: string,
  options?: { timestampMs?: number; window?: number }
): TotpStepMatch {
  const normalized = code.replace(/[\s-]+/g, "").trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { matched: false, step: null };
  }
  const timestampMs = options?.timestampMs ?? Date.now();
  const window = options?.window ?? TOTP_DEFAULT_WINDOW;
  const baseStep = getTotpStep(timestampMs);
  const providedBuf = Buffer.from(normalized, "utf8");

  let matchedStep: number | null = null;
  for (let delta = -window; delta <= window; delta++) {
    const candidateStep = baseStep + delta;
    const candidate = generateTotpCode(
      secretBase32,
      candidateStep * TOTP_PERIOD_SECONDS * 1000
    );
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === providedBuf.length &&
      timingSafeEqual(candidateBuf, providedBuf)
    ) {
      matchedStep = candidateStep;
    }
  }

  return matchedStep === null
    ? { matched: false, step: null }
    : { matched: true, step: matchedStep };
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  options?: { timestampMs?: number; window?: number }
): boolean {
  return verifyTotpCodeWithStep(secretBase32, code, options).matched;
}

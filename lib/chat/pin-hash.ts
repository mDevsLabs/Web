import "server-only";

import {
  createHash,
  randomBytes,
  randomInt,
  type ScryptOptions,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { timingSafeCompare } from "@/lib/security/timing";

// Hachage du PIN de conversation.
//
// Un PIN fait 4 à 6 chiffres, soit ~1,1 million de combinaisons : un SHA-256
// nu (l'implémentation précédente) se cassait en quelques millisecondes sur
// GPU, et deux conversations partageant le même PIN avaient le même hash. On
// utilise donc scrypt, salé par conversation et étiré en mémoire
// (N = 16384, r = 8, p = 1, soit 16 Mio par calcul).
//
// Format stocké, versionné et auto-descriptif :
//   scrypt$<N>$<r>$<p>$<selBase64>$<hashBase64>
// Les paramètres voyagent avec le hash : durcir les coûts plus tard reste
// rétro-compatible, l'ancien hash continuant d'être vérifié avec SES paramètres.
//
// Un hash hérité (64 caractères hexadécimaux = SHA-256 nu) reste vérifiable en
// temps constant, et la vérification indique qu'il faut le ré-encoder : voir
// `isLegacyChatPinHash` et le ré-encodage dans les routes de déverrouillage et
// de définition du PIN.
const SCRYPT_PREFIX = "scrypt";
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 32;
const SCRYPT_SALT_LEN = 16;
// N = 16384 × r = 8 × 128 ≈ 16 Mio ; la limite par défaut de Node (32 Mio)
// suffit tout juste, cette marge évite un échec silencieux sur une plateforme
// qui compte autrement.
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

// Bornes de relecture : un hash stocké ne doit pas pouvoir imposer un coût
// arbitraire (déni de service par une ligne modifiée en base).
const SCRYPT_MIN_N = 4096;
const SCRYPT_MAX_N = 131_072;
const SCRYPT_MAX_R = 16;
const SCRYPT_MAX_P = 4;

const LEGACY_SHA256_RE = /^[0-9a-f]{64}$/;
const SCRYPT_HASH_RE =
  /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;

// scrypt est asynchrone (thread pool) : la route ne bloque pas la boucle
// d'événements pendant les ~50 ms d'étirement mémoire.
function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

type ScryptHash = {
  N: number;
  digest: Buffer;
  p: number;
  r: number;
  salt: Buffer;
};

function parseScryptHash(hash: string): ScryptHash | null {
  const match = SCRYPT_HASH_RE.exec(hash);
  if (!match) {
    return null;
  }
  const N = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < SCRYPT_MIN_N ||
    N > SCRYPT_MAX_N ||
    r < 1 ||
    r > SCRYPT_MAX_R ||
    p < 1 ||
    p > SCRYPT_MAX_P
  ) {
    return null;
  }
  const salt = Buffer.from(match[4], "base64");
  const digest = Buffer.from(match[5], "base64");
  // On n'accepte que ce que l'on produit : sel d'au moins 16 octets et empreinte
  // de 32 octets. Une ligne modifiée ne peut donc pas imposer un coût arbitraire.
  if (salt.length < SCRYPT_SALT_LEN || digest.length !== SCRYPT_KEY_LEN) {
    return null;
  }
  return { N, digest, p, r, salt };
}

/** Vrai pour un hash hérité (SHA-256 nu, 64 caractères hexadécimaux). */
export function isLegacyChatPinHash(hash: string): boolean {
  return LEGACY_SHA256_RE.test(hash);
}

export async function hashChatPin(pin: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_LEN);
  const digest = await scryptAsync(pin, salt, SCRYPT_KEY_LEN, {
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

// Comparaison en temps constant des deux seules formes acceptées. Un hash
// hérité passe par l'ancien chemin, uniquement pour permettre son
// ré-encodage ; il n'est jamais produit.
export async function verifyChatPin(
  pin: string,
  expectedHash: string
): Promise<boolean> {
  const parsed = parseScryptHash(expectedHash);
  if (parsed) {
    const digest = await scryptAsync(pin, parsed.salt, parsed.digest.length, {
      N: parsed.N,
      maxmem: SCRYPT_MAXMEM,
      p: parsed.p,
      r: parsed.r,
    });
    return digest.length === parsed.digest.length
      ? timingSafeEqual(digest, parsed.digest)
      : false;
  }
  if (isLegacyChatPinHash(expectedHash)) {
    const legacy = createHash("sha256").update(pin, "utf8").digest("hex");
    return timingSafeCompare(legacy, expectedHash);
  }
  return false;
}

// Six chiffres, générés par `randomInt` (jamais `Math.random`).
export function generateChatPinResetCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

// Le chatId sert de séparation de domaine : deux conversations qui reçoivent
// le même code n'ont pas le même hash stocké. Ce hash protège un code à six
// chiffres à durée de vie courte (10 min, cinq tentatives), pas un secret
// durable : SHA-256 y suffit.
export function hashChatPinResetCode({
  chatId,
  code,
}: {
  chatId: string;
  code: string;
}): string {
  return createHash("sha256").update(`${chatId}:${code}`, "utf8").digest("hex");
}

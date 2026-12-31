import crypto from "node:crypto";

import { timingSafeCompare } from "@/lib/security/timing";

// Signature des jetons de contournement de maintenance.
//
// L'ancienne version retombait sur `AUTH_SECRET` → `NEXTAUTH_SECRET` →
// `MCP_ENCRYPTION_KEY` → `MAI_BUILD_ID` → une constante codée en dur. Les deux
// derniers replis sont publics (l'identifiant de build l'est, la constante est
// dans le dépôt) : l'identifiant de maintenance étant exposé par
// `/api/maintenance/status`, le jeton `<id>.<hmac>` devenait forgeable hors
// ligne. La clé AES du coffre de secrets (`MCP_ENCRYPTION_KEY`) n'a rien à
// faire dans un HMAC.
//
// Politique actuelle, fail-closed :
//   • `MAINTENANCE_BYPASS_SECRET` est la source dédiée et prioritaire ;
//   • à défaut, `AUTH_SECRET` est accepté mais passe par HKDF avec une
//     séparation de domaine : la clé HMAC obtenue ne permet pas de dériver le
//     secret JWT ;
//   • sans aucune des deux, AUCUNE signature n'est produite : ni création de
//     jeton, ni validation. Un déploiement incomplet refuse le contournement
//     au lieu d'en inventer un.

const DEDICATED_SECRET_ENV = "MAINTENANCE_BYPASS_SECRET";
const HKDF_INFO = "mai-maintenance-bypass-v1";
const HKDF_SALT = "mai-maintenance";

let cachedSecret: Buffer | null | undefined;

/** Réinitialise le cache de secret (tests et rotation à chaud). */
export function resetMaintenanceBypassSecretForTests(): void {
  cachedSecret = undefined;
}

function readSecretMaterial(): string | null {
  const dedicated = process.env[DEDICATED_SECRET_ENV]?.trim();
  if (dedicated) {
    return dedicated;
  }
  const authSecret =
    process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  return authSecret || null;
}

/**
 * Clé HMAC dérivée, ou `null` si l'environnement ne la fournit pas.
 * `hkdfSync` est déterministe : la même valeur produit toujours la même clé,
 * et la séparation de domaine garantit qu'elle diffère du secret d'origine.
 */
export function getMaintenanceBypassSecret(): Buffer | null {
  if (cachedSecret !== undefined) {
    return cachedSecret;
  }
  const material = readSecretMaterial();
  if (!material) {
    cachedSecret = null;
    return null;
  }
  cachedSecret = Buffer.from(
    crypto.hkdfSync("sha256", material, HKDF_SALT, HKDF_INFO, 32)
  );
  return cachedSecret;
}

/**
 * Code d'accès aléatoire, 128 bits, sans préfixe prévisible.
 *
 * L'ancien code faisait 4 octets (`MAI-MAINT-XXXXXXXX`, soit 2^32 essais) avec
 * un préfixe connu : épuisable hors ligne en quelques heures. `base64url`
 * conserve la casse, donc la comparaison cesse d'être insensible à la casse
 * pour les nouveaux codes (voir `normalizeAccessCode`).
 */
export function generateMaintenanceAccessCode(): string {
  return crypto.randomBytes(16).toString("base64url");
}

/**
 * Les codes historiques (`MAI-MAINT-…`) restent acceptés et comparés sans
 * tenir compte de la casse : ils sont déjà stockés en majuscules. Les codes
 * base64url, eux, sont sensibles à la casse — les mettre en majuscules
 * changerait le secret.
 */
export function normalizeMaintenanceAccessCode(code: string): string {
  const trimmed = code.trim();
  return /^mai-maint-/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}

function computeSignature(
  maintenanceId: string,
  accessCode: string
): string | null {
  const secret = getMaintenanceBypassSecret();
  if (!secret) {
    return null;
  }
  return crypto
    .createHmac("sha256", secret)
    .update(`${maintenanceId}:${normalizeMaintenanceAccessCode(accessCode)}`)
    .digest("hex");
}

export class MaintenanceBypassNotConfiguredError extends Error {
  constructor() {
    super(
      `Le contournement de maintenance n'est pas configuré (${DEDICATED_SECRET_ENV} ou AUTH_SECRET absent).`
    );
    this.name = "MaintenanceBypassNotConfiguredError";
  }
}

/**
 * Crée le jeton de bypass scellé à stocker dans le cookie pour la maintenance
 * active. Lève une erreur si aucun secret n'est configuré : on ne signe jamais
 * avec un repli implicite.
 */
export function createMaintenanceBypassToken(
  maintenanceId: string,
  accessCode: string
): string {
  const sig = computeSignature(maintenanceId, accessCode);
  if (!sig) {
    throw new MaintenanceBypassNotConfiguredError();
  }
  return `${maintenanceId}.${sig}`;
}

/**
 * Vérifie si un jeton de bypass correspond exactement à la maintenance active
 * et à son code d'accès configuré.
 *
 * Règle stricte « un code = une maintenance » :
 * Si la maintenance change (nouvel ID) ou si le code change, l'ancien jeton
 * devient immédiatement invalide.
 *
 * Fail-closed : sans secret configuré, aucune valeur ne peut être validée —
 * pas même un jeton forgé avec l'ancienne constante publique.
 */
export function isMaintenanceBypassValid(
  token: string | null | undefined,
  activeMaintenanceId: string | null | undefined,
  activeAccessCode: string | null | undefined,
  alternateMaintenanceId?: string | null
): boolean {
  if (!token || !activeMaintenanceId || !activeAccessCode) {
    return false;
  }

  const cleanActiveCode = normalizeMaintenanceAccessCode(activeAccessCode);
  if (!cleanActiveCode) {
    // Si aucun code d'accès n'est défini sur la maintenance, aucun bypass n'est permis.
    return false;
  }

  const separator = token.indexOf(".");
  if (separator <= 0 || separator !== token.lastIndexOf(".")) {
    return false;
  }

  const tokenId = token.slice(0, separator);
  const tokenSig = token.slice(separator + 1);
  const acceptedIds = [activeMaintenanceId];
  if (
    alternateMaintenanceId &&
    alternateMaintenanceId !== activeMaintenanceId
  ) {
    acceptedIds.push(alternateMaintenanceId);
  }
  if (!acceptedIds.includes(tokenId)) {
    // Le jeton a été émis pour une autre maintenance : invalidation immédiate
    return false;
  }

  const expectedSig = computeSignature(tokenId, cleanActiveCode);
  if (!expectedSig) {
    return false;
  }

  return timingSafeCompare(tokenSig, expectedSig);
}

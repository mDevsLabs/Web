import { readEnv } from "@/lib/utils/env";
import "server-only";

import { randomBytes } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";
import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";

/**
 * État scellé et URI de rappel OAuth pour les plugins OAuth personnels
 * (`/api/user-plugins/[id]/connect` et `callback`).
 *
 * L'« état » porte l'identité du compte qui a lancé la connexion et est chiffré
 * via `MCP_ENCRYPTION_KEY` (AES-GCM), confronté au cookie nonce httpOnly.
 */

export const MAI_OAUTH_STATE_COOKIE = "mai_oauth_nonce";
/** Durée de vie d'un état : le temps d'un aller-retour sur l'écran de consentement. */
export const STATE_TTL_MS = 5 * 60 * 1000;
export const STATE_COOKIE_MAX_AGE_S = 10 * 60;

export function stateCookieName(provider: string): string {
  return `${MAI_OAUTH_STATE_COOKIE}-${provider}`;
}

export function stateCookiePath(basePath = ""): string {
  return `${basePath.replace(/\/+$/, "")}/api/user-plugins`;
}

export function newNonce(): string {
  return randomBytes(16).toString("base64url");
}

/**
 * Un état signé n'est valable QU'UNE fois.
 *
 * Le cookie nonce assure la double soumission, mais une personne qui aurait
 * capturé l'état ET le cookie peut rejouer le callback dans les 5 minutes :
 * le code d'autorisation serait rééchangé et le jeton remplacé. Le nonce est
 * donc aussi enregistré côté serveur à l'émission, puis CONSOMMÉ atomiquement
 * (`DEL`) au callback. Sans Redis partagé, on refuse : un compteur local par
 * instance laisserait le rejeu passer sur une autre instance.
 */
function nonceKey(nonce: string): string {
  return `oauth:state:${nonce}`;
}

export async function issueOauthNonce(nonce: string): Promise<boolean> {
  if (!nonce || nonce.length > 128) {
    return false;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return false;
    }
    await redis.set(nonceKey(nonce), "1", {
      EX: Math.floor(STATE_TTL_MS / 1000),
      NX: true,
    });
    return true;
  } catch {
    return false;
  }
}

/** `true` uniquement si ce nonce existait et vient d'être supprimé. */
export async function consumeOauthNonce(nonce: string): Promise<boolean> {
  if (!nonce || nonce.length > 128) {
    return false;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return false;
    }
    return (await redis.del(nonceKey(nonce))) === 1;
  } catch {
    return false;
  }
}

export type OAuthStatePayload = {
  /** Nonce confronté au cookie : double-submit qui ferme la porte à un état volé ailleurs. */
  n: string;
  p: string;
  /** Où ramener l'utilisateur après le consentement. */
  r: string;
  /** Identifiant du compte qui a lancé la connexion. */
  u: string;
  /** Identifiant du plugin personnel lié. */
  i?: string;
  /** Expiration, epoch ms. */
  x: number;
};

export function sanitizeReturnTo(
  raw: string | null | undefined
): string | null {
  if (!raw?.startsWith("/")) {
    return null;
  }
  if (raw.startsWith("//") || raw.includes("\\")) {
    return null;
  }
  return raw.slice(0, 500);
}

export function sealState(payload: OAuthStatePayload): string {
  if (!isEncryptionConfigured()) {
    throw new Error(
      "Coffre non configuré : MCP_ENCRYPTION_KEY manquante, impossible de sceller un état OAuth."
    );
  }
  return encrypt(JSON.stringify(payload));
}

export function openState(
  raw: string | null | undefined,
  expected: { nonce: string | undefined; provider: string }
): OAuthStatePayload | null {
  if (!raw || !isEncryptionConfigured()) {
    return null;
  }
  const plain = decrypt(raw);
  if (!plain) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const payload = parsed as Partial<OAuthStatePayload>;
  if (
    typeof payload.n !== "string" ||
    typeof payload.p !== "string" ||
    typeof payload.r !== "string" ||
    typeof payload.u !== "string" ||
    (payload.i !== undefined && typeof payload.i !== "string") ||
    typeof payload.x !== "number"
  ) {
    return null;
  }
  if (payload.p !== expected.provider) {
    return null;
  }
  if (!expected.nonce || payload.n !== expected.nonce) {
    return null;
  }
  if (payload.x < Date.now()) {
    return null;
  }
  return sanitizeReturnTo(payload.r) ? (payload as OAuthStatePayload) : null;
}

/**
 * Erreur de CONFIGURATION (et non d'appel) : l'URI de retour OAuth ne peut pas
 * être déterminée de façon sûre. Les routes la traduisent en 503 explicite au
 * lieu de laisser le fournisseur échouer silencieusement.
 */
export class OAuthRedirectConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthRedirectConfigError";
  }
}

/** Origines explicitement déclarées par l'instance, seules jugées fiables. */
const TRUSTED_ORIGIN_ENV = [
  "MAI_OAUTH_REDIRECT_BASE_URL",
  "APP_URL",
  "NEXTAUTH_URL",
  "NEXT_PUBLIC_APP_URL",
] as const;

function trustedOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const key of TRUSTED_ORIGIN_ENV) {
    const raw = readEnv(key);
    if (!raw) {
      continue;
    }
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // Valeur illisible : ignorée, jamais interprétée comme un joker.
    }
  }
  return origins;
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1"
  );
}

/**
 * Schéma du DERNIER maillon de `x-forwarded-proto` — celui posé par le proxy de
 * confiance (`lib/net/client-ip.ts` lit la dernière entrée de
 * `x-forwarded-for` pour la même raison : la première est écrite par le
 * client). Seuls `https:` et `http:` sont acceptés.
 */
function forwardedScheme(protocol: string | null | undefined): string | null {
  const hops = String(protocol ?? "")
    .split(",")
    .map((hop) => hop.trim().toLowerCase())
    .filter(Boolean);
  const last = hops.at(-1);
  if (!last) {
    return null;
  }
  const scheme = last.endsWith(":") ? last : `${last}:`;
  return scheme === "https:" || scheme === "http:" ? scheme : null;
}

/**
 * URI de retour OAuth transmise au fournisseur.
 *
 * L'en-tête `Host` (et le premier maillon de `x-forwarded-proto`) est contrôlé
 * par le client : il ne peut donc pas décider de la `redirect_uri`. Deux
 * chemins seulement, tous deux fail-closed :
 *
 *  1. `MAI_OAUTH_REDIRECT_BASE_URL` est configurée : son origine fait
 *     autorité, l'hôte de la requête est totalement ignoré (et doit être
 *     `https:` en production).
 *  2. Sinon, l'origine de la requête doit figurer dans les origines déclarées
 *     par l'instance (`APP_URL`, `NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL`) ; tout
 *     autre hôte lève `OAuthRedirectConfigError`.
 */
export function callbackUriFor(params: {
  protocol?: string | null;
  requestUrl: string;
}): string | null {
  let url: URL;
  try {
    url = new URL(params.requestUrl);
  } catch {
    return null;
  }
  if (!/\/(connect|callback)\/?$/.test(url.pathname)) {
    return null;
  }
  const pathname = url.pathname.replace(
    /\/(connect|callback)\/?$/,
    "/callback"
  );
  const isProduction = process.env.NODE_ENV === "production";

  const override = readEnv("MAI_OAUTH_REDIRECT_BASE_URL");
  if (override) {
    let base: URL;
    try {
      base = new URL(override);
    } catch {
      throw new OAuthRedirectConfigError(
        "MAI_OAUTH_REDIRECT_BASE_URL n'est pas une URL absolue valide."
      );
    }
    if (isProduction && base.protocol !== "https:") {
      throw new OAuthRedirectConfigError(
        "MAI_OAUTH_REDIRECT_BASE_URL doit utiliser https en production."
      );
    }
    return `${base.origin}${pathname}`;
  }

  if (!trustedOrigins().has(url.origin)) {
    throw new OAuthRedirectConfigError(
      "Hôte de retour OAuth non autorisé : configurez MAI_OAUTH_REDIRECT_BASE_URL " +
        "(ou APP_URL / NEXTAUTH_URL) avec l'origine publique de l'application."
    );
  }

  const scheme = forwardedScheme(params.protocol) ?? url.protocol;
  const loopbackDev = !isProduction && isLoopbackHostname(url.hostname);
  if (scheme !== "https:" && !(scheme === "http:" && loopbackDev)) {
    throw new OAuthRedirectConfigError(
      "Protocole de retour OAuth refusé : https est requis (http toléré uniquement sur la boucle locale en développement)."
    );
  }

  return `${scheme}//${url.host}${pathname}`;
}

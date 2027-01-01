import {
  DEFAULT_ENCRYPTION_CONTEXT,
  decrypt,
  encrypt,
  isEncryptionConfigured,
  McpEncryptionConfigError,
  mcpOAuthStateContext,
  mcpOAuthTransactionContext,
} from "@/lib/mcp/encryption";
import {
  isCloudflarePreview,
  isNetlifyPreview,
  isServerlessPreview,
} from "@/lib/runtime/platform";
import { timingSafeCompare } from "@/lib/security/timing";
import { readEnv } from "@/lib/utils/env";
import "server-only";

import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";

export type OauthNonceCookieBinding = {
  nonce: string;
  pluginId?: string;
  provider: string;
  userId?: string;
};

function deriveNonceHmacKey(): Buffer | null {
  const raw = readEnv("MCP_ENCRYPTION_KEY")?.trim();
  if (!raw) {
    return null;
  }
  const ikm = Buffer.from(raw, "utf8");
  const salt = Buffer.from("mai:oauth:nonce-cookie:salt:v1", "utf8");
  const info = Buffer.from("mai:oauth:nonce-cookie:mac:v1", "utf8");
  return Buffer.from(hkdfSync("sha256", ikm, salt, info, 32));
}

/**
 * Scelle le nonce de double soumission OAuth par HMAC-SHA256 dérivé par HKDF,
 * en liant le fournisseur, l'utilisateur connecté et le plugin cible.
 */
export function sealNonceCookie(binding: OauthNonceCookieBinding): string {
  const key = deriveNonceHmacKey();
  if (!key) {
    throw new Error("La connexion sécurisée est momentanément indisponible.");
  }
  const encoded = Buffer.from(
    JSON.stringify({
      i: binding.pluginId ?? "",
      n: binding.nonce,
      p: binding.provider,
      u: binding.userId ?? "",
      v: 1,
    }),
    "utf8"
  ).toString("base64url");
  const mac = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${mac}`;
}

/**
 * Vérifie et extrait le nonce d'un cookie de double soumission signé.
 * Refuse tout cookie brut non signé, falsifié ou lié à un autre contexte.
 */
export function openNonceCookie(
  rawCookie: string | undefined,
  expected: {
    pluginId?: string;
    provider: string;
    userId?: string;
  }
): string | null {
  if (!rawCookie) {
    return null;
  }
  const dotIdx = rawCookie.indexOf(".");
  if (dotIdx <= 0 || dotIdx === rawCookie.length - 1) {
    return null;
  }
  const encoded = rawCookie.slice(0, dotIdx);
  const providedMac = rawCookie.slice(dotIdx + 1);
  const key = deriveNonceHmacKey();
  if (!key) {
    return null;
  }
  const expectedMac = createHmac("sha256", key)
    .update(encoded)
    .digest("base64url");
  if (!timingSafeCompare(providedMac, expectedMac)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { i?: unknown; n?: unknown; p?: unknown; u?: unknown; v?: unknown };
    if (
      parsed.v !== 1 ||
      typeof parsed.n !== "string" ||
      !parsed.n ||
      parsed.p !== expected.provider
    ) {
      return null;
    }
    if (
      expected.pluginId !== undefined &&
      !timingSafeCompare(
        typeof parsed.i === "string" ? parsed.i : "",
        expected.pluginId
      )
    ) {
      return null;
    }
    if (
      expected.userId !== undefined &&
      !timingSafeCompare(
        typeof parsed.u === "string" ? parsed.u : "",
        expected.userId
      )
    ) {
      return null;
    }
    return parsed.n;
  } catch {
    return null;
  }
}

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

export const MCP_TEMPLATE_OAUTH_PROVIDER = "mcp-template";

export function stateCookieName(provider: string): string {
  return `${MAI_OAUTH_STATE_COOKIE}-${provider}`;
}

export function stateCookiePath(basePath = ""): string {
  return `${basePath.replace(/\/+$/, "")}/api/user-plugins`;
}

export function mcpOAuthCookiePath(basePath = ""): string {
  return `${basePath.replace(/\/+$/, "")}/api/mcp/templates`;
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

const PREVIEW_OAUTH_NONCES_MAX = 2000;
const previewOauthNonces = new Map<string, number>();

function prunePreviewOauthNonces(now: number): void {
  for (const [candidate, exp] of previewOauthNonces) {
    if (now >= exp) {
      previewOauthNonces.delete(candidate);
    }
  }
  while (previewOauthNonces.size >= PREVIEW_OAUTH_NONCES_MAX) {
    const oldest = previewOauthNonces.keys().next().value;
    if (!oldest) {
      break;
    }
    previewOauthNonces.delete(oldest);
  }
}

export async function issueOauthNonce(nonce: string): Promise<boolean> {
  if (!nonce || nonce.length > 128) {
    return false;
  }
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      await redis.set(nonceKey(nonce), "1", {
        EX: Math.floor(STATE_TTL_MS / 1000),
        NX: true,
      });
      return true;
    }
  } catch {
    if (!isServerlessPreview()) {
      return false;
    }
  }
  if (!isServerlessPreview()) {
    return false;
  }
  const now = Date.now();
  prunePreviewOauthNonces(now);
  if (previewOauthNonces.has(nonce)) {
    return false;
  }
  previewOauthNonces.set(nonce, now + STATE_TTL_MS);
  return true;
}

/** `true` uniquement si ce nonce existait et vient d'être supprimé. */
export async function consumeOauthNonce(nonce: string): Promise<boolean> {
  if (!nonce || nonce.length > 128) {
    return false;
  }
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      return (await redis.del(nonceKey(nonce))) === 1;
    }
  } catch {
    if (!isServerlessPreview()) {
      return false;
    }
  }
  if (!isServerlessPreview()) {
    return false;
  }
  const exp = previewOauthNonces.get(nonce);
  previewOauthNonces.delete(nonce);
  return exp !== undefined && Date.now() < exp;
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

export function sealState(
  payload: OAuthStatePayload,
  context: string = DEFAULT_ENCRYPTION_CONTEXT
): string {
  if (!isEncryptionConfigured()) {
    throw new McpEncryptionConfigError(
      "La connexion sécurisée est momentanément indisponible."
    );
  }
  return encrypt(JSON.stringify(payload), context);
}

export function openState(
  raw: string | null | undefined,
  expected: { context?: string; nonce: string | undefined; provider: string }
): OAuthStatePayload | null {
  if (!raw || !isEncryptionConfigured()) {
    return null;
  }
  const plain = decrypt(raw, expected.context ?? DEFAULT_ENCRYPTION_CONTEXT);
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
  if (!expected.nonce || !timingSafeCompare(payload.n, expected.nonce)) {
    return null;
  }
  if (payload.x < Date.now()) {
    return null;
  }
  return sanitizeReturnTo(payload.r) ? (payload as OAuthStatePayload) : null;
}

export type McpOAuthTransaction = {
  clientId: string;
  clientSecret?: string;
  codeVerifier: string;
  expiresAt: number;
  redirectUri: string;
  revocationEndpoint?: string;
  scopes?: string[];
  templateId: string;
  tokenEndpoint: string;
  tokenEndpointAuthMethod?: string;
  userId: string;
};

function mcpTxnKey(nonce: string): string {
  return `oauth:mcp-tx:${nonce}`;
}

/**
 * Émet un état OAuth dédié aux modèles MCP :
 * - stocke de façon chiffrée (HKDF + AAD) le `code_verifier` PKCE et les métadonnées
 *   d'échange côté serveur dans Redis (jamais exposés au navigateur) ;
 * - émet le nonce à usage unique (`issueOauthNonce`) dans Redis ;
 * - scelle l'état URL (`sealState` avec contexte par utilisateur et modèle) et
 *   le cookie de double soumission signé (`sealNonceCookie`).
 */
export async function issueMcpTemplateOAuthState(params: {
  canonicalUserId: string;
  clientId: string;
  clientSecret?: string;
  codeVerifier: string;
  redirectUri: string;
  returnTo?: string | null;
  revocationEndpoint?: string;
  scopes?: string[];
  templateId: string;
  tokenEndpoint: string;
  tokenEndpointAuthMethod?: string;
}): Promise<{
  cookieName: string;
  cookieValue: string;
  nonce: string;
  state: string;
} | null> {
  if (!isEncryptionConfigured()) {
    throw new McpEncryptionConfigError(
      "La connexion sécurisée est momentanément indisponible."
    );
  }
  if (!params.canonicalUserId || !params.templateId) {
    return null;
  }

  const nonce = newNonce();
  const expiresAt = Date.now() + STATE_TTL_MS;
  const ttlSeconds = Math.floor(STATE_TTL_MS / 1000);
  const txn: McpOAuthTransaction = {
    clientId: params.clientId,
    ...(params.clientSecret ? { clientSecret: params.clientSecret } : {}),
    codeVerifier: params.codeVerifier,
    expiresAt,
    redirectUri: params.redirectUri,
    ...(params.revocationEndpoint
      ? { revocationEndpoint: params.revocationEndpoint }
      : {}),
    ...(params.scopes?.length ? { scopes: params.scopes } : {}),
    templateId: params.templateId,
    tokenEndpoint: params.tokenEndpoint,
    ...(params.tokenEndpointAuthMethod
      ? { tokenEndpointAuthMethod: params.tokenEndpointAuthMethod }
      : {}),
    userId: params.canonicalUserId,
  };

  let redis: Awaited<ReturnType<typeof getRedisClient>>;
  try {
    redis = await getRedisClient();
    if (!redis?.isReady) {
      return null;
    }
    const encryptedTxn = encrypt(
      JSON.stringify(txn),
      mcpOAuthTransactionContext({
        nonce,
        templateId: params.templateId,
        userId: params.canonicalUserId,
      })
    );
    await redis.set(mcpTxnKey(nonce), encryptedTxn, { EX: ttlSeconds });
  } catch {
    return null;
  }

  const nonceIssued = await issueOauthNonce(nonce);
  if (!nonceIssued) {
    await redis.del(mcpTxnKey(nonce)).catch(() => {});
    return null;
  }

  const state = sealState(
    {
      i: params.templateId,
      n: nonce,
      p: MCP_TEMPLATE_OAUTH_PROVIDER,
      r: sanitizeReturnTo(params.returnTo) ?? `/tools/mcp/${params.templateId}`,
      u: params.canonicalUserId,
      x: expiresAt,
    },
    mcpOAuthStateContext({
      templateId: params.templateId,
      userId: params.canonicalUserId,
    })
  );

  const cookieValue = sealNonceCookie({
    nonce,
    pluginId: params.templateId,
    provider: MCP_TEMPLATE_OAUTH_PROVIDER,
    userId: params.canonicalUserId,
  });

  return {
    cookieName: stateCookieName(MCP_TEMPLATE_OAUTH_PROVIDER),
    cookieValue,
    nonce,
    state,
  };
}

export type ConsumeMcpTemplateOAuthStateResult =
  | {
      ok: true;
      payload: OAuthStatePayload;
      txn: McpOAuthTransaction;
    }
  | {
      message: string;
      ok: false;
      reason:
        | "cookie_invalid"
        | "replay_or_expired"
        | "state_invalid"
        | "txn_missing"
        | "user_mismatch";
    };

/**
 * Valide et consomme de façon atomique un retour OAuth MCP :
 * vérifie la session utilisateur canonique, le cookie signé HMAC, l'état chiffré,
 * puis consomme le nonce dans Redis avant tout échange de code.
 */
export async function consumeMcpTemplateOAuthState(params: {
  canonicalUserId: string;
  rawNonceCookie: string | undefined;
  rawState: string | null | undefined;
  templateId: string;
}): Promise<ConsumeMcpTemplateOAuthStateResult> {
  const nonce = openNonceCookie(params.rawNonceCookie, {
    pluginId: params.templateId,
    provider: MCP_TEMPLATE_OAUTH_PROVIDER,
    userId: params.canonicalUserId,
  });
  if (!nonce) {
    return {
      message: "Jeton de session OAuth invalide ou absent.",
      ok: false,
      reason: "cookie_invalid",
    };
  }

  const payload = openState(params.rawState, {
    context: mcpOAuthStateContext({
      templateId: params.templateId,
      userId: params.canonicalUserId,
    }),
    nonce,
    provider: MCP_TEMPLATE_OAUTH_PROVIDER,
  });
  if (!payload || payload.i !== params.templateId) {
    return {
      message: "État de connexion OAuth invalide ou expiré. Recommencez.",
      ok: false,
      reason: "state_invalid",
    };
  }
  if (!timingSafeCompare(params.canonicalUserId, payload.u)) {
    return {
      message: "Session utilisateur incompatible avec l'état OAuth.",
      ok: false,
      reason: "user_mismatch",
    };
  }

  // Consommation atomique AVANT toute lecture/échange auprès du fournisseur.
  if (!(await consumeOauthNonce(payload.n))) {
    return {
      message: "État de connexion OAuth déjà utilisé ou expiré. Recommencez.",
      ok: false,
      reason: "replay_or_expired",
    };
  }

  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return {
        message: "Le magasin de transactions OAuth est indisponible.",
        ok: false,
        reason: "txn_missing",
      };
    }
    const encryptedTxn = await redis.get(mcpTxnKey(payload.n));
    await redis.del(mcpTxnKey(payload.n)).catch(() => {});
    if (!encryptedTxn) {
      return {
        message: "Transaction OAuth expirée ou introuvable. Recommencez.",
        ok: false,
        reason: "txn_missing",
      };
    }
    const plain = decrypt(
      encryptedTxn,
      mcpOAuthTransactionContext({
        nonce: payload.n,
        templateId: params.templateId,
        userId: params.canonicalUserId,
      })
    );
    if (!plain) {
      return {
        message: "Transaction OAuth corrompue ou indéchiffrable.",
        ok: false,
        reason: "txn_missing",
      };
    }
    const txn = JSON.parse(plain) as Partial<McpOAuthTransaction>;
    if (
      typeof txn.clientId !== "string" ||
      !txn.clientId ||
      typeof txn.codeVerifier !== "string" ||
      !txn.codeVerifier ||
      typeof txn.tokenEndpoint !== "string" ||
      !txn.tokenEndpoint ||
      typeof txn.redirectUri !== "string" ||
      !txn.redirectUri ||
      txn.templateId !== params.templateId ||
      !timingSafeCompare(txn.userId ?? "", params.canonicalUserId) ||
      typeof txn.expiresAt !== "number" ||
      txn.expiresAt < Date.now()
    ) {
      return {
        message: "Transaction OAuth expirée ou invalide. Recommencez.",
        ok: false,
        reason: "txn_missing",
      };
    }
    return {
      ok: true,
      payload,
      txn: txn as McpOAuthTransaction,
    };
  } catch {
    return {
      message: "Impossible de valider la transaction OAuth.",
      ok: false,
      reason: "txn_missing",
    };
  }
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

function trustedPreviewOrigins(): {
  exact: Set<string>;
  wildcardSuffixes: string[];
} {
  const exact = new Set<string>();
  const wildcardSuffixes: string[] = [];
  const isVercelPreview = readEnv("VERCEL_ENV") === "preview";
  const isCfPreview = isCloudflarePreview();
  const isNfPreview = isNetlifyPreview();
  const isExplicitPreview =
    readEnv("MAI_DEPLOY_ENV")?.trim().toLowerCase() === "preview";
  if (!(isVercelPreview || isCfPreview || isNfPreview || isExplicitPreview)) {
    return { exact, wildcardSuffixes };
  }
  // Variables fournies par l'environnement de déploiement preview (non falsifiables par Host).
  const platformHosts: Array<string | undefined> = [];
  if (isVercelPreview) {
    platformHosts.push(readEnv("VERCEL_URL"), readEnv("VERCEL_BRANCH_URL"));
  }
  if (isCfPreview || isExplicitPreview) {
    platformHosts.push(readEnv("CF_PAGES_URL"));
  }
  if (isNfPreview || isExplicitPreview) {
    // Accès littéraux directs `process.env.NEXT_PUBLIC_NETLIFY_*` pour
    // garantir l'inlining au build (DefinePlugin) — `readEnv(...)` utilise
    // une lecture dynamique `process.env[cle]` non remplacée par Next.js.
    platformHosts.push(
      readEnv("DEPLOY_PRIME_URL"),
      process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL?.trim() || undefined,
      readEnv("DEPLOY_URL"),
      process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_URL?.trim() || undefined,
      readEnv("URL")
    );
  }
  for (const rawHost of platformHosts) {
    const clean = rawHost
      ?.trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");
    if (!clean || clean.includes("/")) {
      continue;
    }
    try {
      const parsed = new URL(`https://${clean}`);
      if (parsed.protocol === "https:") {
        exact.add(parsed.origin);
      }
    } catch {
      // Valeur illisible : ignorée (fail-closed).
    }
  }
  const extraList = readEnv("MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS") ?? "";
  for (const rawEntry of extraList.split(",")) {
    const entry = rawEntry.trim();
    if (!entry) {
      continue;
    }
    // Motifs joker HTTPS stricts (`https://*.netlify.app`, `*.netlify.app`,
    // `https://**.workers.dev`) : au moins 2 labels fixes après le joker afin
    // d'empêcher tout motif trop large (`*` ou `*.com`).
    const wildcardMatch =
      /^(?:https:\/\/)?\*{1,2}\.([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/i.exec(entry);
    if (wildcardMatch) {
      wildcardSuffixes.push(`.${wildcardMatch[1].toLowerCase()}`);
      continue;
    }
    try {
      const parsed = new URL(
        entry.includes("://") ? entry : `https://${entry}`
      );
      if (parsed.protocol === "https:") {
        exact.add(parsed.origin);
      }
    } catch {
      // Valeur illisible : ignorée (fail-closed).
    }
  }
  return { exact, wildcardSuffixes };
}

function matchesPreviewWildcard(
  candidate: URL,
  wildcardSuffixes: readonly string[]
): boolean {
  if (candidate.protocol !== "https:" || wildcardSuffixes.length === 0) {
    return false;
  }
  const hostname = candidate.hostname.trim().toLowerCase();
  const labels = hostname.split(".").filter(Boolean);
  if (labels.length < 3) {
    return false;
  }
  return wildcardSuffixes.some(
    (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length
  );
}

/**
 * Détecte un hôte de prévisualisation Cloudflare officiel (`*.workers.dev` ou
 * `*.pages.dev` avec au moins 3 labels DNS, jamais un hôte tiers).
 * Utilisé uniquement lorsque l'instance s'exécute explicitement en preview
 * Cloudflare (`CLOUDFLARE=1` + `MAI_DEPLOY_ENV=preview`) et qu'aucune liste
 * blanche `MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS` plus restrictive n'est posée.
 */
function isCloudflarePreviewHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  const labels = normalized.split(".").filter(Boolean);
  if (labels.length < 3) {
    return false;
  }
  return (
    normalized.endsWith(".workers.dev") || normalized.endsWith(".pages.dev")
  );
}

function isAllowedCloudflareDynamicPreviewOrigin(candidate: URL): boolean {
  if (!isCloudflarePreview()) {
    return false;
  }
  if (readEnv("MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS")) {
    return false;
  }
  return (
    candidate.protocol === "https:" &&
    isCloudflarePreviewHostname(candidate.hostname)
  );
}

/**
 * Détecte un hôte de prévisualisation ou de branche Netlify officiel
 * (`*.netlify.app` avec au moins 3 labels DNS, jamais un hôte tiers).
 * Actif uniquement en preview/branch-deploy Netlify et sans liste blanche
 * `MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS` plus restrictive.
 */
function isNetlifyPreviewHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  const labels = normalized.split(".").filter(Boolean);
  if (labels.length < 3) {
    return false;
  }
  return normalized.endsWith(".netlify.app");
}

function isAllowedNetlifyDynamicPreviewOrigin(candidate: URL): boolean {
  if (!isNetlifyPreview()) {
    return false;
  }
  if (readEnv("MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS")) {
    return false;
  }
  return (
    candidate.protocol === "https:" &&
    isNetlifyPreviewHostname(candidate.hostname)
  );
}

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
function forwardedHostCandidate(
  forwardedHost: string | null | undefined,
  scheme: string
): URL | null {
  const hops = String(forwardedHost ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  const last = hops.at(-1);
  if (!last || last.includes("/") || last.includes("@")) {
    return null;
  }
  try {
    return new URL(`${scheme}//${last}`);
  } catch {
    return null;
  }
}

export function callbackUriFor(params: {
  forwardedHost?: string | null;
  host?: string | null;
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
  const scheme = forwardedScheme(params.protocol) ?? url.protocol;
  const forwardedUrl = forwardedHostCandidate(params.forwardedHost, scheme);
  const hostUrl = forwardedHostCandidate(params.host, scheme);
  const requestHostUrl = forwardedHostCandidate(url.host, scheme) ?? url;

  // En Preview (Vercel, Cloudflare ou Netlify), autoriser dynamiquement
  // l'origine de la preview si elle figure dans la liste blanche serveur
  // (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `DEPLOY_PRIME_URL`, `DEPLOY_URL`,
  // `CF_PAGES_URL` ou `MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS`), afin que le cookie
  // nonce et le callback partagent strictement la même origine sans faire
  // confiance à un en-tête Host non vérifié.
  const previewOrigins = trustedPreviewOrigins();
  const isAllowedPreviewCandidate = (candidate: URL): boolean =>
    previewOrigins.exact.has(candidate.origin) ||
    matchesPreviewWildcard(candidate, previewOrigins.wildcardSuffixes) ||
    isAllowedCloudflareDynamicPreviewOrigin(candidate) ||
    isAllowedNetlifyDynamicPreviewOrigin(candidate);

  for (const candidate of [forwardedUrl, hostUrl, requestHostUrl, url]) {
    if (candidate && isAllowedPreviewCandidate(candidate)) {
      if (scheme !== "https:") {
        throw new OAuthRedirectConfigError(
          "Protocole de retour OAuth preview refusé : https est requis."
        );
      }
      return `${scheme}//${candidate.host}${pathname}`;
    }
  }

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

  const allowedOrigins = trustedOrigins();
  const effectiveHostUrl =
    [forwardedUrl, hostUrl, requestHostUrl, url].find(
      (candidate): candidate is URL =>
        Boolean(candidate && allowedOrigins.has(candidate.origin))
    ) ?? url;
  if (!allowedOrigins.has(effectiveHostUrl.origin)) {
    throw new OAuthRedirectConfigError(
      "Hôte de retour OAuth non autorisé : configurez MAI_OAUTH_REDIRECT_BASE_URL " +
        "(ou APP_URL / NEXTAUTH_URL) avec l'origine publique de l'application."
    );
  }

  const loopbackDev =
    !isProduction && isLoopbackHostname(effectiveHostUrl.hostname);
  if (scheme !== "https:" && !(scheme === "http:" && loopbackDev)) {
    throw new OAuthRedirectConfigError(
      "Protocole de retour OAuth refusé : https est requis (http toléré uniquement sur la boucle locale en développement)."
    );
  }

  return `${scheme}//${effectiveHostUrl.host}${pathname}`;
}

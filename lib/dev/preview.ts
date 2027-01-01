/**
 * Mode « Aperçu Dev local » : accès sans connexion sur http://localhost:3000/
 * avec toutes les fonctionnalités débloquées (forfait Max) et zéro requête IA.
 *
 * POURQUOI CE MODULE EXISTE
 *
 * En développement local, inspecter toutes les vues (Chat, Agent,
 * Vibe, Images, Audio, Planning, Projets, Skills, MCP, Réglages, Site) exigeait
 * un compte connecté, un forfait payant et déclenchait de vrais appels aux API
 * IA (OpenRouter, CometAPI, DeepL).
 *
 * GARANTIES DE SÉCURITÉ
 *
 * Ce mode est STRICTEMENT IMPOSSIBLE hors développement local :
 *  - `NODE_ENV` doit être exactement `"development"` ;
 *  - `VERCEL`, `CI`, `VITEST`, `PLAYWRIGHT`, `PLAYWRIGHT_TEST_BASE_URL` et
 *    `CI_PLAYWRIGHT` doivent tous être absents ;
 *  - `DATABASE_URL`, si elle est définie, doit pointer vers une base locale ;
 *  - l'hôte de la REQUÊTE doit être une boucle locale (vérifié à chaque
 *    résolution de session, pas seulement par `proxy.ts`) ;
 *  - désactivable à tout moment via `MAI_DEV_PREVIEW=false` ;
 *  - les appels IA réels peuvent être réactivés séparément via
 *    `MAI_DEV_AI_LIVE=true` si nécessaire.
 *
 * `MAI_DEV_PREVIEW=true` ne lève JAMAIS le contrôle d'hôte : `pnpm dev --host`
 * sur un réseau partagé ne doit pas exposer une instance déverrouillée.
 */

import { getClientIp, normalizeIp } from "@/lib/net/client-ip";
import {
  hasCloudflareEnvMarker,
  isNetlifyRuntime,
} from "@/lib/runtime/platform";
import { timingSafeCompare } from "@/lib/security/timing";

export const DEV_PREVIEW_SESSION_TOKEN = "mai_dev_preview_session_token";
export const DEV_PREVIEW_USER_ID = "00000000-0000-4000-8000-000000000001";
export const DEV_PREVIEW_EMAIL = "dev@localhost.mai";
export const DEV_PREVIEW_USERNAME = "Dev Local";
export const DEV_PREVIEW_TIER = "Max" as const;

const LOCAL_LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const LOCAL_LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

let remoteDatabaseWarningEmitted = false;

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "on";
}

/**
 * Normalise un hôte HTTP : minuscules, sans port et sans crochets IPv6.
 * `"[::1]:3000"` → `"::1"`, `"localhost:3000"` → `"localhost"`.
 */
export function normalizeHostname(value: string | null | undefined): string {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  if (raw.startsWith("[")) {
    const closing = raw.indexOf("]");
    return closing > 0 ? raw.slice(1, closing) : raw;
  }
  const firstColon = raw.indexOf(":");
  const lastColon = raw.lastIndexOf(":");
  // Un seul « : » = port ; plusieurs = adresse IPv6 littérale (à conserver).
  if (firstColon > -1 && firstColon === lastColon) {
    return raw.slice(0, firstColon);
  }
  return raw;
}

/**
 * Une base est « locale » si son hôte est une boucle locale. Sans
 * `DATABASE_URL`, rien n'est exposé : on considère la configuration locale.
 */
export function isLocalDatabaseUrl(
  rawUrl: string | null | undefined = process.env.DATABASE_URL
): boolean {
  const url = String(rawUrl ?? "").trim();
  if (!url) return true;
  try {
    const host = normalizeHostname(new URL(url).hostname);
    return LOCAL_LOOPBACK_HOSTS.has(host) || host.endsWith(".localhost");
  } catch {
    // URL illisible : ne pas présumer qu'elle est locale.
    return false;
  }
}

/**
 * Retourne `true` uniquement en développement local interactif avec activation
 * explicite (`MAI_DEV_PREVIEW=true`), jamais en production, sur Vercel, en CI,
 * en conteneur, sur un bind non loopback (`0.0.0.0`), dans les suites de tests
 * ni avec une base distante.
 */
export function isDevPreviewEnabled(): boolean {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }
  // S-09 : opt-in explicite requis (jamais actif par défaut), et refus dès
  // qu'un marqueur de déploiement, CI ou conteneur est présent.
  if (process.env.MAI_DEV_PREVIEW?.trim().toLowerCase() !== "true") {
    return false;
  }
  if (
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    hasCloudflareEnvMarker() ||
    isNetlifyRuntime() ||
    process.env.CI ||
    process.env.STAGING ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.FLY_APP_NAME ||
    process.env.RENDER ||
    process.env.HEROKU_APP_NAME ||
    process.env.K_SERVICE ||
    process.env.KUBERNETES_SERVICE_HOST ||
    process.env.ECS_CONTAINER_METADATA_URI ||
    process.env.ECS_CONTAINER_METADATA_URI_V4 ||
    process.env.CONTAINER ||
    process.env.DOCKER_CONTAINER ||
    process.env.VITEST ||
    process.env.PLAYWRIGHT ||
    process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.CI_PLAYWRIGHT
  ) {
    return false;
  }
  // SEC-36 : exiger une preuve explicite de bind loopback (`MAI_DEV_BIND_HOST`)
  // ou un secret obligatoire (`MAI_DEV_PREVIEW_SECRET`) lorsque le bind est inconnu.
  const bindHost = process.env.MAI_DEV_BIND_HOST?.trim();
  const hasPreviewSecret = Boolean(process.env.MAI_DEV_PREVIEW_SECRET?.trim());
  if (bindHost) {
    if (!isAllowedDevPreviewHost(bindHost)) {
      return false;
    }
  } else if (!hasPreviewSecret) {
    return false;
  }
  if (!isLocalDatabaseUrl(process.env.DATABASE_URL)) {
    if (!remoteDatabaseWarningEmitted) {
      remoteDatabaseWarningEmitted = true;
      console.warn(
        "[dev-preview] Mode aperçu refusé : DATABASE_URL ne pointe pas vers une base locale."
      );
    }
    return false;
  }
  return true;
}

/**
 * Retourne `true` lorsque les requêtes vers les API IA (LLM, images, audio,
 * traduction) doivent être interceptées et simulées localement.
 */
export function isDevNoAiEnabled(): boolean {
  if (!isDevPreviewEnabled()) {
    return false;
  }
  return !isTruthyEnv(process.env.MAI_DEV_AI_LIVE);
}

/**
 * Vérifie que l'hôte de la requête est bien une boucle locale. Aucun drapeau
 * d'environnement ne lève cette vérification : `MAI_DEV_PREVIEW=true` autorise
 * le mode, jamais un hôte distant.
 */
export function isAllowedDevPreviewHost(hostname: string): boolean {
  return LOCAL_LOOPBACK_HOSTS.has(normalizeHostname(hostname));
}

type HeaderReader = { get: (name: string) => string | null };

/**
 * Vérifie qu'une requête HTTP provient réellement de la boucle locale sans
 * falsification via `Host` / `x-forwarded-*`.
 */
export function isAllowedDevPreviewRequest(params: {
  headers: HeaderReader;
  hostname?: string | null;
}): boolean {
  if (!isDevPreviewEnabled()) {
    return false;
  }
  const { headers } = params;
  // Si un secret explicite de prévisualisation est configuré, l'exiger.
  const previewSecret = process.env.MAI_DEV_PREVIEW_SECRET?.trim();
  if (previewSecret) {
    const provided = headers.get("x-mai-dev-preview-secret")?.trim() ?? "";
    if (!provided || !timingSafeCompare(provided, previewSecret)) {
      return false;
    }
  }

  // Rejeter dès qu'un en-tête de proxy désigne un pair ou un hôte non loopback.
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost && !isAllowedDevPreviewHost(forwardedHost)) {
    return false;
  }
  const forwarded = headers.get("forwarded");
  if (forwarded) {
    return false;
  }
  const xff = headers.get("x-forwarded-for");
  const xRealIp = headers.get("x-real-ip");
  if (xff || xRealIp) {
    const clientIp = getClientIp(headers);
    const normalized = normalizeIp(clientIp);
    if (!normalized || !LOCAL_LOOPBACK_IPS.has(normalized)) {
      return false;
    }
  }

  const hostHeader = headers.get("host") ?? "";
  const effectiveHost = params.hostname || hostHeader;
  if (!effectiveHost || !isAllowedDevPreviewHost(effectiveHost)) {
    return false;
  }
  if (hostHeader && !isAllowedDevPreviewHost(hostHeader)) {
    return false;
  }
  return true;
}

export function isDevPreviewToken(token: string | null | undefined): boolean {
  return Boolean(token && token === DEV_PREVIEW_SESSION_TOKEN);
}

export function isDevPreviewUserId(userId: string | null | undefined): boolean {
  if (!userId) {
    return false;
  }
  const normalized = userId.trim().toLowerCase();
  return (
    normalized === DEV_PREVIEW_USER_ID ||
    normalized === DEV_PREVIEW_EMAIL ||
    normalized === DEV_PREVIEW_USERNAME.toLowerCase()
  );
}

// Valeurs déterministes (sans `new Date()`) : Next.js 16 `cacheComponents`
// rejette toute lecture d'horloge pendant le prérendu d'une route comme `/site`.
const DEV_PREVIEW_WEEK_START = "2026-01-05";
const DEV_PREVIEW_RESET_AT = "2099-01-05T00:00:00.000Z";

/**
 * Utilisateur synthétique de développement local (forfait Max pour tester
 * l'ensemble des fonctionnalités et écrans sans paywall).
 */
export function getDevPreviewUser() {
  return {
    avatarUrl: null as string | null,
    email: DEV_PREVIEW_EMAIL,
    id: DEV_PREVIEW_USER_ID,
    limit: 1000,
    phone: "",
    resetAt: DEV_PREVIEW_RESET_AT,
    tier: DEV_PREVIEW_TIER,
    tokensUsed: 12,
    username: DEV_PREVIEW_USERNAME,
    weekStart: DEV_PREVIEW_WEEK_START,
  };
}

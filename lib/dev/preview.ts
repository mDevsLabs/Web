/**
 * Mode « Aperçu Dev local » : accès sans connexion sur http://localhost:3000/
 * avec toutes les fonctionnalités débloquées (forfait Max) et zéro requête IA.
 *
 * POURQUOI CE MODULE EXISTE
 *
 * En développement local, inspecter toutes les vues (Chat, Agent, Wakies,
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
 *  - désactivable à tout moment via `MAI_DEV_PREVIEW=false` ;
 *  - les appels IA réels peuvent être réactivés séparément via
 *    `MAI_DEV_AI_LIVE=true` si nécessaire.
 */

export const DEV_PREVIEW_SESSION_TOKEN = "mai_dev_preview_session_token";
export const DEV_PREVIEW_USER_ID = "00000000-0000-4000-8000-000000000001";
export const DEV_PREVIEW_EMAIL = "dev@localhost.mai";
export const DEV_PREVIEW_USERNAME = "Dev Local";
export const DEV_PREVIEW_TIER = "Max" as const;

const LOCAL_DEV_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "0.0.0.0",
]);

function isFalsyEnv(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "false" || normalized === "0" || normalized === "off";
}

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "on";
}

/**
 * Retourne `true` uniquement en développement local interactif (`pnpm dev`),
 * jamais en production, sur Vercel, en CI ou dans les suites de tests.
 */
export function isDevPreviewEnabled(): boolean {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }
  if (
    process.env.VERCEL ||
    process.env.CI ||
    process.env.VITEST ||
    process.env.PLAYWRIGHT ||
    process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.CI_PLAYWRIGHT
  ) {
    return false;
  }
  if (isFalsyEnv(process.env.MAI_DEV_PREVIEW)) {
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
 * Vérifie que l'hôte de la requête correspond bien à une boucle locale
 * (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`), sauf forçage explicite
 * (`MAI_DEV_PREVIEW=true`, ex. test mobile sur réseau local via `--host`).
 */
export function isAllowedDevPreviewHost(hostname: string): boolean {
  if (isTruthyEnv(process.env.MAI_DEV_PREVIEW)) {
    return true;
  }
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_DEV_HOSTS.has(normalized);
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

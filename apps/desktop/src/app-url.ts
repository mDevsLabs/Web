import fs from "node:fs";

export const OFFICIAL_APP_ORIGIN = "https://mai-officiel.vercel.app";

export const ALLOWED_HTTPS_ORIGINS: ReadonlySet<string> = new Set([
  OFFICIAL_APP_ORIGIN,
  "https://mai-web.vercel.app",
]);

export interface AppUrlValidationOptions {
  isPackaged?: boolean;
  allowDevLoopback?: boolean;
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

export function isExplicitDevMode(
  env: NodeJS.ProcessEnv = process.env,
  isPackaged = true
): boolean {
  if (isPackaged) {
    return false;
  }
  return (
    env.NODE_ENV === "development" ||
    env.MAI_DESKTOP_DEV_MODE === "1" ||
    env.MAI_DESKTOP_ALLOW_DEV_HTTP === "1"
  );
}

/**
 * Valide une URL d'application autorisée à héberger le bridge Electron.
 *
 * - Refuse strictement `http:` hors mode développement explicite non packagé sur loopback.
 * - Impose une allowlist exacte d'origines HTTPS autorisées.
 * - Refuse tout autre schéma (`file:`, `javascript:`, `data:`, etc.) ou identifiants intégrés.
 */
export function isValidAppUrl(
  value: string,
  options: AppUrlValidationOptions = {}
): boolean {
  if (typeof value !== "string" || !value.trim()) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.username || url.password) {
    return false;
  }
  if (url.protocol === "https:") {
    return ALLOWED_HTTPS_ORIGINS.has(url.origin);
  }
  if (url.protocol === "http:") {
    return (
      options.isPackaged === false &&
      options.allowDevLoopback === true &&
      isLoopbackHostname(url.hostname)
    );
  }
  return false;
}

export function normalizeAppOrigin(
  value: string,
  options: AppUrlValidationOptions = {}
): string | null {
  if (!isValidAppUrl(value, options)) {
    return null;
  }
  return new URL(value.trim()).origin;
}

export function resolveDefaultAppUrl(
  envUrl: string | undefined,
  options: AppUrlValidationOptions = {}
): string {
  const trimmed = typeof envUrl === "string" ? envUrl.trim() : "";
  if (!trimmed) {
    return OFFICIAL_APP_ORIGIN;
  }
  const normalized = normalizeAppOrigin(trimmed, options);
  if (normalized) {
    return normalized;
  }
  console.warn(
    `[mAI] MAI_DESKTOP_APP_URL refusée (origine non autorisée) : ${trimmed}`
  );
  return OFFICIAL_APP_ORIGIN;
}

/**
 * Vérifie que l'URL d'un frame émetteur appartient aux origines de confiance
 * immuables (indépendamment de toute préférence utilisateur).
 */
export function isTrustedSenderOrigin(
  frameUrl: string | undefined,
  options: AppUrlValidationOptions = {}
): boolean {
  if (!frameUrl) {
    return false;
  }
  return normalizeAppOrigin(frameUrl, options) !== null;
}

export function getTrustedOrigin(
  frameUrl: string | undefined,
  options: AppUrlValidationOptions = {}
): string | null {
  if (!frameUrl) {
    return null;
  }
  return normalizeAppOrigin(frameUrl, options);
}

/**
 * Lit la préférence `appUrl` et réinitialise immédiatement sur disque toute
 * préférence HTTP ou non autorisée déjà stockée.
 */
export function readAndSanitizeStoredAppUrl(
  preferencesPath: string,
  options: AppUrlValidationOptions = {}
): { url: string | null; wasReset: boolean } {
  try {
    if (!fs.existsSync(preferencesPath)) {
      return { url: null, wasReset: false };
    }
    const raw = fs.readFileSync(preferencesPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { url: null, wasReset: false };
    }
    const value =
      typeof parsed.appUrl === "string" ? parsed.appUrl.trim() : "";
    if (!value) {
      return { url: null, wasReset: false };
    }
    const normalized = normalizeAppOrigin(value, options);
    if (normalized) {
      return { url: normalized, wasReset: false };
    }
    // Préférence HTTP ou origine hors allowlist : invalider et réinitialiser.
    const nextPreferences = { ...parsed };
    delete nextPreferences.appUrl;
    fs.writeFileSync(
      preferencesPath,
      JSON.stringify(nextPreferences, null, 2),
      "utf8"
    );
    console.warn(
      `[mAI] Préférence appUrl non sécurisée réinitialisée au démarrage : ${value}`
    );
    return { url: null, wasReset: true };
  } catch {
    return { url: null, wasReset: false };
  }
}

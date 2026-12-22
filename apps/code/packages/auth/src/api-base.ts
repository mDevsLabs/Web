/**
 * Résolution de la base d'API mAICLI.
 *
 * Toutes les requêtes passent exclusivement par les routes Next.js /api/code/*
 * de la plateforme mAI (aucun appel à l'ancien backend Val Town).
 */
export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code"
export const DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE = "http://127.0.0.1:3000/api/code"

function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return DEFAULT_MAI_CODE_API_BASE
  // Accepter un domaine racine mAI passé sans suffixe /api/code
  if (!trimmed.endsWith("/api/code") && !trimmed.includes("/api/")) {
    return `${trimmed}/api/code`
  }
  return trimmed
}

export function isMaiCodeLocalDevEnv(env: Record<string, string | undefined> = process.env): boolean {
  const channel = env.MAI_CODE_CHANNEL?.trim().toLowerCase()
  return env.MAI_CODE_LOCAL === "1" || channel === "local" || env.NODE_ENV === "development"
}

export function resolveLocalDevMaiCodeApiBase(env: Record<string, string | undefined> = process.env): string {
  const explicitWeb = env.MAI_WEB_URL?.trim() || env.NEXT_PUBLIC_APP_URL?.trim()
  if (explicitWeb && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(explicitWeb)) {
    return normalizeBase(explicitWeb)
  }
  const rawPort = env.MAI_WEB_PORT?.trim() || env.PORT?.trim()
  const port = rawPort && /^\d+$/.test(rawPort) ? rawPort : "3000"
  return `http://127.0.0.1:${port}/api/code`
}

export function getMaiCodeApiBase(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.MAI_CODE_API_BASE || env.MAI_API_BASE || env.MAI_API_URL
  if (!explicit) return DEFAULT_MAI_CODE_API_BASE
  return normalizeBase(explicit)
}

/**
 * Retourne les bases API à essayer par ordre de priorité.
 * En mode développement local (`MAI_CODE_LOCAL=1` / `channel=local`),
 * inclut le serveur Next.js local en repli (ou en priorité si `MAI_CODE_PREFER_LOCAL=1`).
 */
export function getMaiCodeApiBaseCandidates(
  env: Record<string, string | undefined> = process.env,
  explicitApiBase?: string,
): string[] {
  const explicitEnv = env.MAI_CODE_API_BASE || env.MAI_API_BASE || env.MAI_API_URL
  if (explicitEnv) {
    return [normalizeBase(explicitEnv)]
  }
  const cleanedExplicit = explicitApiBase?.trim().replace(/\/+$/, "")
  if (cleanedExplicit && cleanedExplicit !== DEFAULT_MAI_CODE_API_BASE) {
    return [cleanedExplicit]
  }
  const primary = cleanedExplicit || DEFAULT_MAI_CODE_API_BASE
  if (!isMaiCodeLocalDevEnv(env)) {
    return [primary]
  }
  const localDev = resolveLocalDevMaiCodeApiBase(env)
  if (localDev === primary) {
    return [primary]
  }
  return env.MAI_CODE_PREFER_LOCAL === "1" ? [localDev, primary] : [primary, localDev]
}

export function getMaiCodeApiV1Base(env: Record<string, string | undefined> = process.env): string {
  return `${getMaiCodeApiBase(env)}/v1`
}

/**
 * Construit les en-têtes d'authentification vers les routes Web mAI (`/api/may/*`).
 * Transmet le même jeton de session valide en `Authorization: Bearer` (contrat CLI)
 * et en cookie de session (compatibilité immédiate avec les routes Web déployées
 * qui lisent uniquement le cookie HTTP-only).
 */
export function buildMaiWebAuthHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  const encoded = encodeURIComponent(token)
  return {
    Authorization: `Bearer ${token}`,
    Cookie: `__Host-mai_session_token=${encoded}; mai_session_token=${encoded}`,
    ...extra,
  }
}

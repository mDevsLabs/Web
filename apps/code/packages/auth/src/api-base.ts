import fs from "node:fs"
import path from "node:path"
import { resolveMaiDataDir } from "./cache.js"

/**
 * Résolution de la base d'API mAICLI.
 *
 * Toutes les requêtes passent exclusivement par les routes Next.js /api/code/*
 * de la plateforme mAI (aucun appel à l'ancien backend Val Town).
 */
export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code"
export const DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE = "http://127.0.0.1:3000/api/code"
export const MAI_CODE_DEV_API_FILENAME = "dev-api.json"

export type MaiCodeDevApiPreset = "prod" | "local" | "preview" | "custom"

export interface StoredMaiDevApiConfig {
  readonly apiBase: string
  readonly preset: MaiCodeDevApiPreset
  readonly updatedAt: string
  readonly lastPreviewApiBase?: string
}

export type MaiCodeApiBaseSource = "env" | "dev-config" | "default"

export interface MaiCodeApiBaseStatus {
  readonly apiBase: string
  readonly source: MaiCodeApiBaseSource
  readonly envVar?: "MAI_CODE_API_BASE" | "MAI_API_BASE"
  readonly stored: StoredMaiDevApiConfig | null
  readonly configPath: string
  readonly isLocalDev: boolean
  readonly presets: {
    readonly prod: string
    readonly local: string
    readonly preview: string | null
  }
}

export type ParsedMaiCodeApiBase =
  | {
      readonly ok: true
      readonly apiBase: string
      readonly preset: MaiCodeDevApiPreset
    }
  | {
      readonly ok: false
      readonly error: string
    }

function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return DEFAULT_MAI_CODE_API_BASE
  // Accepter un domaine racine mAI passé sans suffixe /api/code
  if (!trimmed.endsWith("/api/code") && !trimmed.includes("/api/")) {
    return `${trimmed}/api/code`
  }
  return trimmed
}

const DEFAULT_ALLOWED_API_HOSTS = new Set(["mai-officiel.vercel.app"])

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]"
}

function validateEnvApiBase(rawValue: string, env: Record<string, string | undefined>, envVar: string): string | null {
  const normalized = normalizeBase(rawValue)
  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    console.warn(`[mAI sécurité] ${envVar} ignoré : URL invalide.`)
    return null
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    console.warn(`[mAI sécurité] ${envVar} ignoré : identifiants, query ou fragment interdits.`)
    return null
  }
  const host = parsed.hostname.toLowerCase()
  const loopback = isLoopbackHost(host)
  const devAllowed = isMaiCodeDevApiOverrideAllowed(env)
  if (loopback) {
    if (!devAllowed) {
      console.warn(`[mAI sécurité] ${envVar} loopback ignoré hors mode développement explicite.`)
      return null
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    return normalized
  }
  // SEC-13 : HTTPS obligatoire hors loopback.
  if (parsed.protocol !== "https:") {
    console.warn(`[mAI sécurité] ${envVar} refusé : HTTPS obligatoire pour ${parsed.origin}.`)
    return null
  }
  const allowedByDefault = DEFAULT_ALLOWED_API_HOSTS.has(host) || (devAllowed && isVercelPreviewApiBase(normalized))
  if (allowedByDefault) return normalized
  if (env.MAI_CODE_ALLOW_CUSTOM_API_ORIGIN === "1") {
    console.warn(
      `[mAI sécurité] ATTENTION : origine d'API personnalisée explicitement autorisée via ${envVar} : ${parsed.origin}`,
    )
    return normalized
  }
  console.warn(
    `[mAI sécurité] ${envVar} refusé : hôte non autorisé (${parsed.origin}). Définissez MAI_CODE_ALLOW_CUSTOM_API_ORIGIN=1 pour forcer cette origine.`,
  )
  return null
}

// SEC-13 : retrait de l'alias générique `MAI_API_URL` susceptible d'exister dans un `.env` de projet.
function getExplicitApiEnv(env: Record<string, string | undefined>): {
  readonly key: "MAI_CODE_API_BASE" | "MAI_API_BASE"
  readonly value: string
} | null {
  if (env.MAI_CODE_API_BASE?.trim()) {
    const valid = validateEnvApiBase(env.MAI_CODE_API_BASE, env, "MAI_CODE_API_BASE")
    if (valid) return { key: "MAI_CODE_API_BASE", value: valid }
  }
  if (env.MAI_API_BASE?.trim()) {
    const valid = validateEnvApiBase(env.MAI_API_BASE, env, "MAI_API_BASE")
    if (valid) return { key: "MAI_API_BASE", value: valid }
  }
  return null
}

function isVercelPreviewApiBase(apiBase: string): boolean {
  try {
    const parsed = new URL(apiBase)
    const host = parsed.hostname.toLowerCase()
    return parsed.protocol === "https:" && host.endsWith(".vercel.app") && host !== "mai-officiel.vercel.app"
  } catch {
    return false
  }
}

function presetForNormalizedUrl(apiBase: string): MaiCodeDevApiPreset {
  if (apiBase === DEFAULT_MAI_CODE_API_BASE) return "prod"
  if (apiBase === DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE) return "local"
  if (isVercelPreviewApiBase(apiBase)) return "preview"
  return "custom"
}

export function resolveRememberedPreviewApiBase(env: Record<string, string | undefined> = process.env): string | null {
  const fromEnv = env.MAI_CODE_PREVIEW_URL?.trim()
  if (fromEnv) {
    const parsed = parseMaiCodeApiBaseInput(fromEnv)
    if (parsed.ok) return parsed.apiBase
  }
  const filePath = resolveMaiDevApiConfigPath(env)
  try {
    if (!fs.existsSync(filePath)) return null
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>
    if (typeof raw?.lastPreviewApiBase === "string" && raw.lastPreviewApiBase.trim()) {
      const parsed = parseMaiCodeApiBaseInput(raw.lastPreviewApiBase)
      if (parsed.ok) return parsed.apiBase
    }
    if (typeof raw?.apiBase === "string" && raw.apiBase.trim()) {
      const parsed = parseMaiCodeApiBaseInput(raw.apiBase)
      if (parsed.ok && parsed.preset === "preview") return parsed.apiBase
    }
  } catch {
    // Fichier absent ou illisible : aucun repli preview mémorisé.
  }
  return null
}

/**
 * Valide et normalise une sélection d'URL d'API mAI pour le mode dev.
 * Accepte les raccourcis `prod` / `local` / `preview` ou une URL HTTP(S) sans
 * identifiants, paramètres de requête ni fragment.
 */
export function parseMaiCodeApiBaseInput(
  raw: string,
  env: Record<string, string | undefined> = process.env,
): ParsedMaiCodeApiBase {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: "URL d’API requise (prod, local, preview ou URL HTTP(S))." }
  }

  const lower = trimmed.toLowerCase()
  if (lower === "prod" || lower === "production" || lower === "officiel") {
    return { ok: true, apiBase: DEFAULT_MAI_CODE_API_BASE, preset: "prod" }
  }
  if (lower === "local" || lower === "localhost") {
    return { ok: true, apiBase: DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE, preset: "local" }
  }
  if (lower === "preview" || lower === "vercel") {
    const remembered = resolveRememberedPreviewApiBase(env)
    if (remembered) {
      return { ok: true, apiBase: remembered, preset: "preview" }
    }
    return {
      ok: false,
      error:
        "Aucune URL Preview mémorisée. Passez-la une fois avec « mai dev api preview https://<preview>.vercel.app » (ou définissez MAI_CODE_PREVIEW_URL).",
    }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return {
      ok: false,
      error: `URL invalide : « ${trimmed} ». Utilisez prod, local, preview ou une URL HTTP(S) complète (ex. https://<preview>.vercel.app).`,
    }
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Seuls les schémas http:// et https:// sont autorisés." }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "L’URL d’API ne doit pas contenir d’identifiants intégrés." }
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: "L’URL d’API ne doit pas contenir de paramètres de requête ni de fragment." }
  }

  const apiBase = normalizeBase(trimmed)
  return { ok: true, apiBase, preset: presetForNormalizedUrl(apiBase) }
}

/** Indique si une URL d'API utilise HTTP non chiffré hors loopback. */
export function isInsecureRemoteApiBase(apiBase: string): boolean {
  try {
    const url = new URL(apiBase)
    if (url.protocol !== "http:") return false
    const host = url.hostname.toLowerCase()
    return host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]"
  } catch {
    return false
  }
}

export function resolveMaiDevApiConfigPath(env: Record<string, string | undefined> = process.env): string {
  if (env.MAI_CODE_DEV_API_FILE?.trim()) {
    return path.resolve(env.MAI_CODE_DEV_API_FILE.trim())
  }
  return path.join(resolveMaiDataDir(env), MAI_CODE_DEV_API_FILENAME)
}

/**
 * Lit la sélection d'URL d'API dev stockée sur disque (`0600`).
 * Retourne `null` si absente, illisible, invalide ou réinitialisée.
 */
export function readStoredMaiDevApiConfig(
  env: Record<string, string | undefined> = process.env,
): StoredMaiDevApiConfig | null {
  const filePath = resolveMaiDevApiConfigPath(env)
  try {
    if (!fs.existsSync(filePath)) return null
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    if (typeof raw.apiBase !== "string" || !raw.apiBase.trim()) return null
    const parsed = parseMaiCodeApiBaseInput(raw.apiBase)
    if (!parsed.ok) return null
    const preset: MaiCodeDevApiPreset =
      raw.preset === "prod" || raw.preset === "local" || raw.preset === "preview" || raw.preset === "custom"
        ? raw.preset
        : parsed.preset
    const lastPreviewApiBase =
      typeof raw.lastPreviewApiBase === "string" && raw.lastPreviewApiBase.trim()
        ? raw.lastPreviewApiBase.trim()
        : preset === "preview"
          ? parsed.apiBase
          : undefined
    return {
      apiBase: parsed.apiBase,
      preset,
      updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt : "",
      ...(lastPreviewApiBase ? { lastPreviewApiBase } : {}),
    }
  } catch {
    return null
  }
}

function writeDevApiJson(payload: Record<string, unknown>, env: Record<string, string | undefined>): string {
  const filePath = resolveMaiDevApiConfigPath(env)
  const dirPath = path.dirname(filePath)
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  try {
    fs.chmodSync(dirPath, 0o700)
  } catch {
    // Plateformes sans chmod POSIX (Windows)
  }
  const tmpPath = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  })
  try {
    fs.chmodSync(tmpPath, 0o600)
  } catch {
    // Windows NTFS
  }
  fs.renameSync(tmpPath, filePath)
  return filePath
}

export function writeStoredMaiDevApiConfig(
  input: string,
  env: Record<string, string | undefined> = process.env,
  options: { readonly forcePreset?: MaiCodeDevApiPreset } = {},
): StoredMaiDevApiConfig {
  const parsed = parseMaiCodeApiBaseInput(input, env)
  if (!parsed.ok) {
    throw new Error(parsed.error)
  }
  const previousPreview = resolveRememberedPreviewApiBase(env)
  const effectivePreset = options.forcePreset ?? parsed.preset
  const lastPreviewApiBase =
    effectivePreset === "preview" || isVercelPreviewApiBase(parsed.apiBase)
      ? parsed.apiBase
      : (previousPreview ?? undefined)
  const record: StoredMaiDevApiConfig = {
    apiBase: parsed.apiBase,
    preset: effectivePreset,
    updatedAt: new Date().toISOString(),
    ...(lastPreviewApiBase ? { lastPreviewApiBase } : {}),
  }
  writeDevApiJson(
    {
      apiBase: record.apiBase,
      preset: record.preset,
      updatedAt: record.updatedAt,
      ...(lastPreviewApiBase ? { lastPreviewApiBase } : {}),
    },
    env,
  )
  return record
}

/**
 * Réinitialise la sélection d'API dev. Si le fichier existait déjà, écrit un
 * marqueur `apiBase: null` pour faire avancer son `mtimeMs` afin que `bun dev`
 * redémarre automatiquement un serveur d'arrière-plan resté sur l'ancienne URL.
 */
export function clearStoredMaiDevApiConfig(env: Record<string, string | undefined> = process.env): boolean {
  const filePath = resolveMaiDevApiConfigPath(env)
  if (!fs.existsSync(filePath)) return false
  writeDevApiJson(
    {
      apiBase: null,
      preset: "default",
      updatedAt: new Date().toISOString(),
    },
    env,
  )
  return true
}

/**
 * Indique si le serveur d'arrière-plan local doit redémarrer parce que la
 * sélection `dev-api.json` a changé depuis son démarrage.
 */
export function shouldRestartLocalServiceForDevApiChange(
  env: Record<string, string | undefined>,
  registrationFilePath: string,
): boolean {
  if (!isMaiCodeDevApiOverrideAllowed(env)) return false
  if (getExplicitApiEnv(env)) return false
  const configPath = resolveMaiDevApiConfigPath(env)
  try {
    if (!fs.existsSync(configPath) || !fs.existsSync(registrationFilePath)) return false
    return fs.statSync(configPath).mtimeMs > fs.statSync(registrationFilePath).mtimeMs
  } catch {
    return false
  }
}

export function isMaiCodeLocalDevEnv(env: Record<string, string | undefined> = process.env): boolean {
  const channel = env.MAI_CODE_CHANNEL?.trim().toLowerCase()
  return env.MAI_CODE_LOCAL === "1" || channel === "local" || env.NODE_ENV === "development"
}

/**
 * Indique si la lecture/écriture de `dev-api.json` est autorisée.
 * Ignore volontairement `NODE_ENV=development`, souvent défini dans le shell
 * d'utilisateurs exécutant un binaire de production.
 */
export function isMaiCodeDevApiOverrideAllowed(env: Record<string, string | undefined> = process.env): boolean {
  const channel = env.MAI_CODE_CHANNEL?.trim().toLowerCase()
  return env.MAI_CODE_LOCAL === "1" || channel === "local"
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

export function describeMaiCodeApiBase(env: Record<string, string | undefined> = process.env): MaiCodeApiBaseStatus {
  const isLocalDev = isMaiCodeDevApiOverrideAllowed(env)
  const configPath = resolveMaiDevApiConfigPath(env)
  const stored = isLocalDev ? readStoredMaiDevApiConfig(env) : null
  const explicit = getExplicitApiEnv(env)
  const presets = {
    prod: DEFAULT_MAI_CODE_API_BASE,
    local: DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
    preview: resolveRememberedPreviewApiBase(env),
  }
  if (explicit) {
    return {
      apiBase: normalizeBase(explicit.value),
      source: "env",
      envVar: explicit.key,
      stored,
      configPath,
      isLocalDev,
      presets,
    }
  }
  if (stored) {
    return {
      apiBase: stored.apiBase,
      source: "dev-config",
      stored,
      configPath,
      isLocalDev,
      presets,
    }
  }
  return {
    apiBase: DEFAULT_MAI_CODE_API_BASE,
    source: "default",
    stored: null,
    configPath,
    isLocalDev,
    presets,
  }
}

export function getMaiCodeApiBase(env: Record<string, string | undefined> = process.env): string {
  const explicit = getExplicitApiEnv(env)
  if (explicit) return normalizeBase(explicit.value)
  if (isMaiCodeDevApiOverrideAllowed(env)) {
    const stored = readStoredMaiDevApiConfig(env)
    if (stored) return stored.apiBase
  }
  return DEFAULT_MAI_CODE_API_BASE
}

/**
 * Retourne les bases API à essayer par ordre de priorité.
 * En mode développement local (`MAI_CODE_LOCAL=1` / `channel=local`),
 * respecte en priorité la sélection `dev-api.json` sans repli silencieux,
 * sinon inclut le serveur Next.js local en repli (ou en priorité si `MAI_CODE_PREFER_LOCAL=1`).
 */
export function getMaiCodeApiBaseCandidates(
  env: Record<string, string | undefined> = process.env,
  explicitApiBase?: string,
): string[] {
  const explicitEnv = getExplicitApiEnv(env)
  if (explicitEnv) {
    return [normalizeBase(explicitEnv.value)]
  }
  const cleanedExplicit = explicitApiBase?.trim().replace(/\/+$/, "")
  if (cleanedExplicit && cleanedExplicit !== DEFAULT_MAI_CODE_API_BASE) {
    return [cleanedExplicit]
  }
  if (isMaiCodeDevApiOverrideAllowed(env)) {
    const stored = readStoredMaiDevApiConfig(env)
    if (stored) {
      return [stored.apiBase]
    }
  }
  const primary = cleanedExplicit || DEFAULT_MAI_CODE_API_BASE
  if (!isMaiCodeDevApiOverrideAllowed(env)) {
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

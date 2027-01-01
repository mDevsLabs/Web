import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { decodeMaiJwtPayload } from "./session-token.js"

/**
 * Cache disque local (0600) pour réduire les appels réseau vers le site mAI lors
 * du démarrage et des commandes CLI répétées, tout en préservant un repli hors ligne.
 */

export const DEFAULT_MAI_MODELS_CACHE_TTL_MS = 15 * 60 * 1000
export const DEFAULT_MAI_SYNC_CACHE_TTL_MS = 2 * 60 * 1000
export const FAST_MAI_STALE_REFRESH_TIMEOUT_MS = 2_500

export type MaiCacheKind = "models" | "sync" | "sync-plan"

interface MaiCacheEnvelope<T> {
  readonly version: 1
  readonly key: string
  readonly updatedAt: number
  readonly value: T
}

export interface MaiCacheLookup<T> {
  readonly value: T
  readonly fresh: boolean
  readonly updatedAt: number
}

export interface MaiCacheLocationOptions {
  readonly cacheFilePath?: string
  readonly sessionFilePath?: string
  readonly env?: Record<string, string | undefined>
}

export function isTruthyEnvFlag(value: string | undefined): boolean {
  if (!value) return false
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase())
}

export function isMaiOffline(env: Record<string, string | undefined> = process.env): boolean {
  return isTruthyEnvFlag(env.MAI_CODE_OFFLINE) || isTruthyEnvFlag(env.MAI_OFFLINE)
}

export function isMaiModelsFetchDisabled(env: Record<string, string | undefined> = process.env): boolean {
  return isMaiOffline(env) || isTruthyEnvFlag(env.MAI_CODE_DISABLE_MODELS_FETCH)
}

export function isMaiSyncExplicitlyDisabled(env: Record<string, string | undefined> = process.env): boolean {
  return isTruthyEnvFlag(env.MAI_CODE_DISABLE_SYNC)
}

export function resolveMaiDataDir(env: Record<string, string | undefined> = process.env): string {
  if (env.MAI_SESSION_FILE?.trim()) {
    return path.dirname(path.resolve(env.MAI_SESSION_FILE.trim()))
  }
  const home = env.HOME?.trim() || os.homedir()
  const dataHome = env.XDG_DATA_HOME?.trim() || path.join(home, ".local", "share")
  return path.join(dataHome, "mai")
}

export function resolveMaiCacheFilePath(kind: MaiCacheKind, options?: MaiCacheLocationOptions): string {
  if (options?.cacheFilePath?.trim()) {
    return path.resolve(options.cacheFilePath.trim())
  }
  const fileName =
    kind === "models" ? "models-cache.json" : kind === "sync-plan" ? "sync-plan-cache.json" : "sync-cache.json"
  if (options?.sessionFilePath?.trim()) {
    return path.join(path.dirname(path.resolve(options.sessionFilePath.trim())), fileName)
  }
  return path.join(resolveMaiDataDir(options?.env), fileName)
}

export function buildMaiCacheKey(baseUrl: string, token: string, variant?: string): string {
  const cleanedBase = baseUrl.trim().replace(/\/+$/, "")
  const payload = decodeMaiJwtPayload(token)
  const sub = typeof payload?.sub === "string" ? payload.sub.trim() : ""
  const tokenHash = createHash("sha256").update(token).digest("hex").slice(0, 16)
  const identity = sub ? `sub:${sub}` : `tok:${tokenHash}`
  const suffix = variant?.trim() ? `::${variant.trim()}` : ""
  return createHash("sha256").update(`${cleanedBase}::${identity}${suffix}`).digest("hex")
}

export function readMaiCacheEntry<T>(
  kind: MaiCacheKind,
  key: string,
  ttlMs: number,
  options?: MaiCacheLocationOptions & { readonly now?: number },
): MaiCacheLookup<T> | null {
  try {
    const filePath = resolveMaiCacheFilePath(kind, options)
    if (!fs.existsSync(filePath)) return null
    const raw = fs.readFileSync(filePath, "utf8")
    const parsed = JSON.parse(raw) as Partial<MaiCacheEnvelope<T>>
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.version !== 1 ||
      parsed.key !== key ||
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt) ||
      parsed.value === undefined
    ) {
      return null
    }
    const now = options?.now ?? Date.now()
    const fresh = ttlMs > 0 && now - parsed.updatedAt < ttlMs
    return {
      value: parsed.value,
      fresh,
      updatedAt: parsed.updatedAt,
    }
  } catch {
    return null
  }
}

export function writeMaiCacheEntry<T>(
  kind: MaiCacheKind,
  key: string,
  value: T,
  options?: MaiCacheLocationOptions & { readonly now?: number },
): void {
  try {
    const filePath = resolveMaiCacheFilePath(kind, options)
    const dir = path.dirname(filePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    }
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(dir, 0o700)
      } catch {
        // Ignore les systèmes de fichiers qui ne supportent pas chmod.
      }
    }
    const envelope: MaiCacheEnvelope<T> = {
      version: 1,
      key,
      updatedAt: options?.now ?? Date.now(),
      value,
    }
    // BUG-45 : écriture atomique tmp+fsync+rename en 0600 (refus des symlinks).
    try {
      const existing = fs.lstatSync(filePath)
      if (existing.isSymbolicLink() || !existing.isFile()) return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    const tmpFile = path.join(
      dir,
      `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`,
    )
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0)
    const fd = fs.openSync(tmpFile, flags, 0o600)
    try {
      if (process.platform !== "win32") {
        try {
          fs.fchmodSync(fd, 0o600)
        } catch {
          // Ignore les systèmes de fichiers qui ne supportent pas chmod.
        }
      }
      fs.writeFileSync(fd, JSON.stringify(envelope, null, 2), "utf8")
      try {
        fs.fsyncSync(fd)
      } catch {
        // Ignore les systèmes de fichiers qui ne supportent pas fsync.
      }
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(tmpFile, filePath)
  } catch {
    // Le cache disque ne doit jamais interrompre la CLI.
  }
}

export function deleteMaiCacheEntry(kind: MaiCacheKind, key?: string, options?: MaiCacheLocationOptions): void {
  try {
    const filePath = resolveMaiCacheFilePath(kind, options)
    if (!fs.existsSync(filePath)) return
    if (key) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<MaiCacheEnvelope<unknown>>
        if (parsed?.key && parsed.key !== key) return
      } catch {
        // Fichier corrompu : on le supprime ci-dessous.
      }
    }
    fs.rmSync(filePath, { force: true })
  } catch {
    // Suppression best-effort.
  }
}

export function clearAllMaiCaches(options?: Omit<MaiCacheLocationOptions, "cacheFilePath">): void {
  deleteMaiCacheEntry("models", undefined, options)
  deleteMaiCacheEntry("sync", undefined, options)
  deleteMaiCacheEntry("sync-plan", undefined, options)
}

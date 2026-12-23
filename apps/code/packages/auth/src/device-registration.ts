import fs from "node:fs"
import path from "node:path"
import { getMaiCodeApiBase } from "./api-base.js"
import { resolveMaiDataDir } from "./cache.js"
import { getLocalDevicePublicIdentity } from "./device-identity.js"
import type { FetchLike } from "./models.js"

/**
 * Enregistrement automatique, état local (0600) et heartbeat d'un appareil CLI
 * auprès du registre mAI (`/api/code/devices`).
 */

export const DEFAULT_CLI_PROTOCOL_VERSION = 1

export interface StoredLocalDeviceState {
  readonly deviceId: string
  readonly fingerprint: string
  readonly name: string
  readonly apiBase: string
  readonly registeredAt: string
  readonly relaySecret?: string
  readonly refreshToken?: string
  readonly sessionExpiresAt?: string
}

export interface RemoteCliDeviceSummary {
  readonly id: string
  readonly name: string
  readonly fingerprintShort?: string
  readonly fingerprint?: string
  readonly platform?: string
  readonly arch?: string
  readonly cliVersion?: string
  readonly status?: string
  readonly availabilityMode?: string
  readonly roots?: ReadonlyArray<{
    readonly id: string
    readonly canonicalPath?: string
    readonly path?: string
    readonly status: string
  }>
}

export type RegisterLocalDeviceResult =
  | {
      readonly ok: true
      readonly device: RemoteCliDeviceSummary
      readonly reassociated: boolean
      readonly state: StoredLocalDeviceState
    }
  | {
      readonly ok: false
      readonly status: number
      readonly code: string
      readonly message: string
    }

export function resolveDeviceStateFilePath(env: Record<string, string | undefined> = process.env): string {
  if (env.MAI_DEVICE_STATE_FILE?.trim()) {
    return path.resolve(env.MAI_DEVICE_STATE_FILE.trim())
  }
  return path.join(resolveMaiDataDir(env), "device-state.json")
}

export function readStoredLocalDeviceState(
  env: Record<string, string | undefined> = process.env,
): StoredLocalDeviceState | null {
  const filePath = resolveDeviceStateFilePath(env)
  try {
    if (!fs.existsSync(filePath)) return null
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<StoredLocalDeviceState>
    if (
      typeof raw.deviceId === "string" &&
      raw.deviceId.trim() &&
      typeof raw.fingerprint === "string" &&
      raw.fingerprint.trim() &&
      typeof raw.apiBase === "string" &&
      raw.apiBase.trim()
    ) {
      return {
        apiBase: raw.apiBase.trim(),
        deviceId: raw.deviceId.trim(),
        fingerprint: raw.fingerprint.trim(),
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Appareil mAI",
        refreshToken: typeof raw.refreshToken === "string" ? raw.refreshToken : undefined,
        registeredAt: typeof raw.registeredAt === "string" ? raw.registeredAt : new Date().toISOString(),
        relaySecret: typeof raw.relaySecret === "string" ? raw.relaySecret : undefined,
        sessionExpiresAt: typeof raw.sessionExpiresAt === "string" ? raw.sessionExpiresAt : undefined,
      }
    }
  } catch {
    // Fichier absent ou corrompu : l'enregistrement sera renouvelé automatiquement.
  }
  return null
}

export function writeStoredLocalDeviceState(
  state: StoredLocalDeviceState,
  env: Record<string, string | undefined> = process.env,
): void {
  const filePath = resolveDeviceStateFilePath(env)
  const dirPath = path.dirname(filePath)
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  try {
    fs.chmodSync(dirPath, 0o700)
  } catch {
    // Windows NTFS
  }
  const tmpPath = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 })
  try {
    fs.chmodSync(tmpPath, 0o600)
  } catch {
    // Windows NTFS
  }
  fs.renameSync(tmpPath, filePath)
}

export function clearStoredLocalDeviceState(env: Record<string, string | undefined> = process.env): void {
  const filePath = resolveDeviceStateFilePath(env)
  try {
    if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true })
  } catch {
    // Ignorer si déjà absent.
  }
}

/**
 * Identifie l'appareil courant dans une liste renvoyée par `GET /api/code/devices`,
 * même lorsque le serveur ne renvoie que l'empreinte tronquée (`fingerprintShort`).
 */
export function matchCurrentLocalDevice<T extends RemoteCliDeviceSummary>(
  devices: ReadonlyArray<T>,
  localFingerprint: string,
  storedDeviceId?: string | null,
): T | undefined {
  if (storedDeviceId) {
    const byId = devices.find((d) => d.id === storedDeviceId)
    if (byId) return byId
  }
  const normalizedFp = localFingerprint.trim().toLowerCase()
  if (!normalizedFp) return undefined
  return devices.find((d) => {
    if (typeof d.fingerprint === "string" && d.fingerprint.trim().toLowerCase() === normalizedFp) {
      return true
    }
    if (typeof d.fingerprintShort === "string") {
      const prefix = d.fingerprintShort
        .replace(/…|\.\.\.$/g, "")
        .trim()
        .toLowerCase()
      return prefix.length >= 8 && normalizedFp.startsWith(prefix)
    }
    return false
  })
}

export async function registerLocalDeviceWithServer(options: {
  readonly token: string
  readonly apiBase?: string
  readonly cliVersion?: string
  readonly availabilityMode?: "background_service" | "cli_open_only"
  readonly serviceInstalled?: boolean
  readonly fetchImpl?: FetchLike
  readonly env?: Record<string, string | undefined>
  readonly timeoutMs?: number
}): Promise<RegisterLocalDeviceResult> {
  const env = options.env ?? process.env
  const apiBase = (options.apiBase || getMaiCodeApiBase(env)).replace(/\/+$/, "")
  const fetcher = options.fetchImpl ?? fetch
  const identity = getLocalDevicePublicIdentity(env)
  const cliVersion = (options.cliVersion || env.MAI_CODE_VERSION || "1.0.0").trim().slice(0, 32)
  const serviceInstalled = Boolean(options.serviceInstalled)
  const availabilityMode = options.availabilityMode ?? (serviceInstalled ? "background_service" : "cli_open_only")

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000)

  try {
    const res = await fetcher(`${apiBase}/devices`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        arch: identity.arch,
        availabilityMode,
        cliVersion,
        cpuCount: identity.cpuCount,
        name: identity.hostname.slice(0, 80) || "Appareil mAI",
        platform: identity.platform,
        protocolVersion: DEFAULT_CLI_PROTOCOL_VERSION,
        publicKeyPem: identity.publicKeyPem,
        serviceInstalled,
        totalRamMb: identity.totalRamMb,
      }),
      signal: controller.signal,
    })

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      code?: string
      message?: string
      reassociated?: boolean
      relaySecret?: string
      device?: RemoteCliDeviceSummary
      session?: { expiresAt?: string; refreshToken?: string }
    }

    if (!res.ok || data.ok === false || !data.device?.id) {
      return {
        ok: false,
        status: res.status,
        code: typeof data.code === "string" ? data.code : "register_failed",
        message:
          typeof data.message === "string" && data.message.trim()
            ? data.message.trim()
            : `Impossible d'enregistrer cet appareil (HTTP ${res.status}).`,
      }
    }

    const previous = readStoredLocalDeviceState(env)
    const state: StoredLocalDeviceState = {
      apiBase,
      deviceId: data.device.id,
      fingerprint: identity.fingerprint,
      name: data.device.name || identity.hostname,
      refreshToken: data.session?.refreshToken ?? previous?.refreshToken,
      registeredAt: new Date().toISOString(),
      relaySecret: data.relaySecret ?? previous?.relaySecret,
      sessionExpiresAt: data.session?.expiresAt ?? previous?.sessionExpiresAt,
    }
    writeStoredLocalDeviceState(state, env)

    return {
      ok: true,
      device: data.device,
      reassociated: Boolean(data.reassociated),
      state,
    }
  } catch (error) {
    return {
      ok: false,
      status: 503,
      code: "network_error",
      message:
        error instanceof Error
          ? `Registre d'appareils mAI injoignable (${error.message}).`
          : "Registre d'appareils mAI injoignable.",
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Envoie un heartbeat léger de présence pour l'appareil courant.
 * Si l'appareil n'est pas encore enregistré ou a été révoqué côté serveur,
 * déclenche automatiquement un ré-enregistrement.
 */
export async function sendLocalDeviceHeartbeat(options: {
  readonly token: string
  readonly apiBase?: string
  readonly cliVersion?: string
  readonly status?: "online" | "cli_open_only" | "offline"
  readonly serviceInstalled?: boolean
  readonly fetchImpl?: FetchLike
  readonly env?: Record<string, string | undefined>
}): Promise<{ readonly ok: boolean; readonly deviceId?: string; readonly registered?: boolean }> {
  const env = options.env ?? process.env
  const apiBase = (options.apiBase || getMaiCodeApiBase(env)).replace(/\/+$/, "")
  const fetcher = options.fetchImpl ?? fetch
  const identity = getLocalDevicePublicIdentity(env)
  const stored = readStoredLocalDeviceState(env)

  if (!stored || stored.fingerprint !== identity.fingerprint || stored.apiBase !== apiBase) {
    const reg = await registerLocalDeviceWithServer({
      apiBase,
      cliVersion: options.cliVersion,
      env,
      fetchImpl: fetcher,
      serviceInstalled: options.serviceInstalled,
      token: options.token,
    })
    return { ok: reg.ok, deviceId: reg.ok ? reg.device.id : undefined, registered: reg.ok }
  }

  try {
    const res = await fetcher(`${apiBase}/devices/heartbeat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        cliVersion: (options.cliVersion || env.MAI_CODE_VERSION || "1.0.0").trim().slice(0, 32),
        deviceId: stored.deviceId,
        protocolVersion: DEFAULT_CLI_PROTOCOL_VERSION,
        serviceInstalled: Boolean(options.serviceInstalled),
        status: options.status ?? (options.serviceInstalled ? "online" : "cli_open_only"),
      }),
      signal: AbortSignal.timeout(10_000),
    })

    if (res.status === 404) {
      const reg = await registerLocalDeviceWithServer({
        apiBase,
        cliVersion: options.cliVersion,
        env,
        fetchImpl: fetcher,
        serviceInstalled: options.serviceInstalled,
        token: options.token,
      })
      return { ok: reg.ok, deviceId: reg.ok ? reg.device.id : undefined, registered: reg.ok }
    }

    const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; revoked?: boolean }
    if (payload.revoked) {
      clearStoredLocalDeviceState(env)
      return { ok: false }
    }
    return { ok: res.ok && payload.ok !== false, deviceId: stored.deviceId }
  } catch {
    return { ok: false, deviceId: stored.deviceId }
  }
}

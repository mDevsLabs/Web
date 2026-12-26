import {
  getLocalDevicePublicIdentity,
  getMaiCodeApiBase,
  matchCurrentLocalDevice,
  readStoredLocalDeviceState,
  registerLocalDeviceWithServer,
  writeStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import { MAI_CODE_VERSION } from "../../version"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai appareils` (CLI-D5, CLI-D6, CLI-D25, CLI-D26, CLI-D44) :
 * liste | enregistrer | renommer | révoquer | statut | disponibilité
 */

interface ApiDevice {
  readonly id: string
  readonly name: string
  readonly fingerprintShort?: string
  readonly platform: string
  readonly arch: string
  readonly cliVersion: string
  readonly status: string
  readonly availabilityMode: string
  readonly autoApproveMode: string
  readonly lastSeenAt: string
  readonly roots: Array<{ readonly id: string; readonly canonicalPath: string; readonly status: string }>
}

async function fetchDevices(apiBase: string, token: string): Promise<{ devices: ApiDevice[]; limit: number }> {
  const res = await fetch(`${apiBase}/devices`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as { devices?: ApiDevice[]; limit?: number; message?: string }
  if (!res.ok) {
    throw new Error(data.message || `Impossible de lister les appareils (HTTP ${res.status}).`)
  }
  return { devices: data.devices ?? [], limit: data.limit ?? 5 }
}

function getStoredDeviceIdForApi(apiBase: string): string | undefined {
  const stored = readStoredLocalDeviceState()
  return stored && stored.apiBase === apiBase ? stored.deviceId : undefined
}

async function resolveCurrentOrSpecifiedDeviceId(params: {
  readonly apiBase: string
  readonly token: string
  readonly explicitId?: string
}): Promise<string> {
  if (params.explicitId) return params.explicitId
  const localIdentity = getLocalDevicePublicIdentity()
  const { devices } = await fetchDevices(params.apiBase, params.token)
  const matched = matchCurrentLocalDevice(devices, localIdentity.fingerprint, getStoredDeviceIdForApi(params.apiBase))
  if (matched) return matched.id

  const reg = await registerLocalDeviceWithServer({
    apiBase: params.apiBase,
    cliVersion: MAI_CODE_VERSION,
    token: params.token,
  })
  if (reg.ok) return reg.device.id
  if (devices.length > 0) return devices[0]!.id
  throw new Error(reg.message || "Aucun appareil enregistré trouvé. Connectez-vous d'abord avec « mai login ».")
}

export const handleAppareils = Effect.fn("cli.appareils")(function* (input: {
  readonly action: string
  readonly target?: string
  readonly value?: string
  readonly format?: "default" | "json"
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const apiBase = getMaiCodeApiBase()
  const action = input.action.trim().toLowerCase()

  if (action === "enregistrer" || action === "register") {
    const reg = yield* Effect.tryPromise(() =>
      registerLocalDeviceWithServer({
        apiBase,
        cliVersion: MAI_CODE_VERSION,
        token: session.token,
      }),
    )
    if (!reg.ok) {
      return yield* Effect.fail(new Error(reg.message))
    }
    process.stdout.write(
      `${reg.reassociated ? "Appareil synchronisé" : "Appareil enregistré"} : ${reg.device.name} (${reg.device.id}).\n`,
    )
    return
  }

  if (action === "liste" || action === "list" || action === "statut" || action === "status") {
    const localIdentity = getLocalDevicePublicIdentity()
    let { devices, limit } = yield* Effect.tryPromise(() => fetchDevices(apiBase, session.token))
    let current = matchCurrentLocalDevice(devices, localIdentity.fingerprint, getStoredDeviceIdForApi(apiBase))
    if (!current) {
      const reg = yield* Effect.promise(() =>
        registerLocalDeviceWithServer({
          apiBase,
          cliVersion: MAI_CODE_VERSION,
          token: session.token,
        }),
      )
      if (reg.ok) {
        const refreshed = yield* Effect.promise(() => fetchDevices(apiBase, session.token).catch(() => null))
        if (refreshed) {
          devices = refreshed.devices
          limit = refreshed.limit
          current = matchCurrentLocalDevice(devices, localIdentity.fingerprint, reg.device.id)
        }
      }
    }

    if (input.format === "json") {
      process.stdout.write(
        `${JSON.stringify({ currentDeviceId: current?.id ?? null, currentFingerprint: localIdentity.fingerprint, devices, limit }, null, 2)}\n`,
      )
      return
    }

    if (devices.length === 0) {
      process.stdout.write("Aucun appareil enregistré sur votre compte mAI.\n")
      return
    }

    process.stdout.write(`Appareils enregistrés (${devices.length}/${limit}) :\n`)
    for (const d of devices) {
      const isHere = current?.id === d.id ? " (cet appareil)" : ""
      const etat =
        d.status === "online"
          ? "En ligne"
          : d.status === "cli_open_only"
            ? "CLI ouvert seulement"
            : `Hors ligne (vu le ${new Date(d.lastSeenAt).toLocaleString("fr-FR")})`
      const autoLabel = d.autoApproveMode !== "off" ? ` | --${d.autoApproveMode} actif` : ""
      const approvedCount = d.roots.filter((r) => r.status === "approved").length
      const pendingCount = d.roots.filter((r) => r.status === "pending_device_approval").length
      const pendingSuffix = pendingCount > 0 ? ` (${pendingCount} en attente)` : ""
      process.stdout.write(
        `  • ${d.name}${isHere} (${d.id})\n    ${d.platform}/${d.arch} — CLI v${d.cliVersion} — ${etat}${autoLabel}\n    Disponibilité : ${d.availabilityMode === "background_service" ? "Service d'arrière-plan" : "CLI ouvert seulement"} | Racines : ${approvedCount}${pendingSuffix}\n`,
      )
    }
    return
  }

  if (action === "renommer" || action === "rename") {
    // Supporte `mai appareils renommer <nouveau-nom>` (cet appareil) ET `mai appareils renommer <id> <nouveau-nom>`.
    const hasExplicitTarget = Boolean(input.target && input.value)
    const nextName = (hasExplicitTarget ? input.value : input.target)?.trim()
    if (!nextName) {
      return yield* Effect.fail(new Error("Usage : mai appareils renommer [id] <nouveau-nom>"))
    }
    const deviceId = yield* Effect.tryPromise(() =>
      resolveCurrentOrSpecifiedDeviceId({
        apiBase,
        explicitId: hasExplicitTarget ? input.target : undefined,
        token: session.token,
      }),
    )
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}`, {
        body: JSON.stringify({ name: nextName.slice(0, 80) }),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.token}`,
          "Content-Type": "application/json",
        },
        method: "PATCH",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      const err = (yield* Effect.promise(() => res.json().catch(() => ({})))) as { message?: string }
      return yield* Effect.fail(new Error(err.message || `Échec du renommage (HTTP ${res.status}).`))
    }
    const stored = readStoredLocalDeviceState()
    if (stored && stored.deviceId === deviceId) {
      writeStoredLocalDeviceState({ ...stored, name: nextName.slice(0, 80) })
    }
    process.stdout.write(`Appareil renommé en « ${nextName.slice(0, 80)} ».\n`)
    return
  }

  if (action === "disponibilité" || action === "disponibilite") {
    const mode = input.value === "service" || input.target === "service" ? "background_service" : "cli_open_only"
    const deviceId = yield* Effect.tryPromise(() =>
      resolveCurrentOrSpecifiedDeviceId({
        apiBase,
        explicitId: input.value ? input.target : undefined,
        token: session.token,
      }),
    )
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}`, {
        body: JSON.stringify({ availabilityMode: mode }),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.token}`,
          "Content-Type": "application/json",
        },
        method: "PATCH",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      return yield* Effect.fail(new Error(`Impossible de modifier la disponibilité (HTTP ${res.status}).`))
    }
    process.stdout.write(
      `Disponibilité mise à jour : ${mode === "background_service" ? "service d'arrière-plan toujours actif" : "disponible seulement quand le CLI est ouvert"}.\n`,
    )
    return
  }

  if (action === "révoquer" || action === "revoquer" || action === "revoke" || action === "remove") {
    if (!input.target) {
      return yield* Effect.fail(new Error("Usage : mai appareils révoquer <id>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(input.target!)}`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${session.token}` },
        method: "DELETE",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      return yield* Effect.fail(new Error(`Impossible de révoquer cet appareil (HTTP ${res.status}).`))
    }
    process.stdout.write("Appareil révoqué : tunnel et sessions distantes coupés immédiatement.\n")
    return
  }

  return yield* Effect.fail(
    new Error(
      `Sous-commande inconnue « ${input.action} ». Utilisez : liste, statut, enregistrer, renommer, disponibilité ou révoquer.`,
    ),
  )
})

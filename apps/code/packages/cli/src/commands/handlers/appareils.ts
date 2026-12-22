import { getLocalDevicePublicIdentity, getMaiCodeApiBase } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai appareils` (CLI-D5, CLI-D6, CLI-D25, CLI-D26, CLI-D44) :
 * liste | renommer | révoquer | statut | disponibilité
 */

interface ApiDevice {
  readonly id: string
  readonly name: string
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
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as { devices?: ApiDevice[]; limit?: number; message?: string }
  if (!res.ok) {
    throw new Error(data.message || `Impossible de lister les appareils (HTTP ${res.status}).`)
  }
  return { devices: data.devices ?? [], limit: data.limit ?? 5 }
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

  if (action === "liste" || action === "list" || action === "statut" || action === "status") {
    const { devices, limit } = yield* Effect.tryPromise(() => fetchDevices(apiBase, session.token))
    const localIdentity = getLocalDevicePublicIdentity()

    if (input.format === "json") {
      process.stdout.write(
        `${JSON.stringify({ currentFingerprint: localIdentity.fingerprint, devices, limit }, null, 2)}\n`,
      )
      return
    }

    if (devices.length === 0) {
      process.stdout.write("Aucun appareil enregistré sur votre compte mAI.\n")
      return
    }

    process.stdout.write(`Appareils enregistrés (${devices.length}/${limit}) :\n`)
    for (const d of devices) {
      const etat =
        d.status === "online"
          ? "En ligne"
          : d.status === "cli_open_only"
            ? "CLI ouvert seulement"
            : `Hors ligne (vu le ${new Date(d.lastSeenAt).toLocaleString("fr-FR")})`
      const autoLabel = d.autoApproveMode !== "off" ? ` | --${d.autoApproveMode} actif` : ""
      process.stdout.write(
        `  • ${d.name} (${d.id})\n    ${d.platform}/${d.arch} — CLI v${d.cliVersion} — ${etat}${autoLabel}\n    Disponibilité : ${d.availabilityMode === "background_service" ? "Service d'arrière-plan" : "CLI ouvert seulement"} | Racines : ${d.roots.filter((r) => r.status === "approved").length}\n`,
      )
    }
    return
  }

  if (action === "renommer" || action === "rename") {
    if (!input.target || !input.value) {
      return yield* Effect.fail(new Error("Usage : mai appareils renommer <id> <nouveau-nom>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(input.target!)}`, {
        body: JSON.stringify({ name: input.value }),
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        method: "PATCH",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      const err = (yield* Effect.promise(() => res.json().catch(() => ({})))) as { message?: string }
      return yield* Effect.fail(new Error(err.message || `Échec du renommage (HTTP ${res.status}).`))
    }
    process.stdout.write(`Appareil renommé en « ${input.value} ».\n`)
    return
  }

  if (action === "disponibilité" || action === "disponibilite") {
    const mode = input.value === "service" || input.target === "service" ? "background_service" : "cli_open_only"
    const deviceId = input.value ? input.target : undefined
    const { devices } = yield* Effect.tryPromise(() => fetchDevices(apiBase, session.token))
    const resolvedId = deviceId ?? devices[0]?.id
    if (!resolvedId) {
      return yield* Effect.fail(new Error("Aucun appareil enregistré trouvé."))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(resolvedId)}`, {
        body: JSON.stringify({ availabilityMode: mode }),
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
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
        headers: { Authorization: `Bearer ${session.token}` },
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
      `Sous-commande inconnue « ${input.action} ». Utilisez : liste, statut, renommer, disponibilité ou révoquer.`,
    ),
  )
})

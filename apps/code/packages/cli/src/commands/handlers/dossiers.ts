import path from "node:path"
import { getMaiCodeApiBase } from "@mdevs/mai-auth"
import { canonicalizePath, isBlockedSensitiveLocalPath } from "@mdevs/mai-util/security/path-confinement"
import { Effect } from "effect"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai dossiers` (CLI-D8, CLI-D28, CLI-D44) :
 * ajouter <chemin> | liste | retirer <id> | valider <id>
 */

async function resolveCurrentDeviceId(apiBase: string, token: string): Promise<string> {
  const res = await fetch(`${apiBase}/devices`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as { devices?: Array<{ id: string }>; message?: string }
  if (!res.ok || !data.devices?.length) {
    throw new Error(data.message || "Aucun appareil enregistré trouvé. Connectez-vous d'abord avec « mai login ».")
  }
  return data.devices[0]!.id
}

export const handleDossiers = Effect.fn("cli.dossiers")(function* (input: {
  readonly action: string
  readonly target?: string
  readonly format?: "default" | "json"
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const apiBase = getMaiCodeApiBase()
  const deviceId = yield* Effect.tryPromise(() => resolveCurrentDeviceId(apiBase, session.token))
  const action = input.action.trim().toLowerCase()

  if (action === "liste" || action === "list") {
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json())) as {
      roots?: Array<{ id: string; canonicalPath: string; status: string; requestedFrom: string }>
    }
    const roots = data.roots ?? []
    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify({ deviceId, roots }, null, 2)}\n`)
      return
    }
    if (roots.length === 0) {
      process.stdout.write(
        "Aucun dossier autorisé sur cet appareil. Ajoutez-en un avec « mai dossiers ajouter <chemin> ».\n",
      )
      return
    }
    process.stdout.write("Dossiers autorisés sur cet appareil :\n")
    for (const r of roots) {
      const badge = r.status === "approved" ? "Autorisé" : "En attente de validation locale"
      process.stdout.write(`  • ${r.canonicalPath} (${r.id}) — ${badge}\n`)
    }
    return
  }

  if (action === "ajouter" || action === "add") {
    const rawPath = input.target ? path.resolve(input.target) : process.cwd()
    const canonical = canonicalizePath(rawPath)
    if (isBlockedSensitiveLocalPath(canonical)) {
      return yield* Effect.fail(
        new Error(
          "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28) et ne peut jamais être autorisé.",
        ),
      )
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
        body: JSON.stringify({ path: canonical }),
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as { message?: string }
    if (!res.ok) {
      return yield* Effect.fail(new Error(data.message || `Impossible d'autoriser ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write(`Dossier autorisé ajouté : ${canonical}\n`)
    return
  }

  if (action === "valider" || action === "approve") {
    if (!input.target) {
      return yield* Effect.fail(new Error("Usage : mai dossiers valider <id-racine>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
        body: JSON.stringify({ rootId: input.target }),
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        method: "PATCH",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      return yield* Effect.fail(new Error(`Impossible de valider ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write("Demande de dossier autorisé validée localement sur cet appareil.\n")
    return
  }

  if (action === "retirer" || action === "remove") {
    if (!input.target) {
      return yield* Effect.fail(new Error("Usage : mai dossiers retirer <id-racine>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots?rootId=${encodeURIComponent(input.target!)}`, {
        headers: { Authorization: `Bearer ${session.token}` },
        method: "DELETE",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      return yield* Effect.fail(new Error(`Impossible de retirer ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write("Dossier autorisé retiré. Les fichiers sur votre disque restent intacts.\n")
    return
  }

  return yield* Effect.fail(
    new Error(`Sous-commande inconnue « ${input.action} ». Utilisez : liste, ajouter, valider ou retirer.`),
  )
})

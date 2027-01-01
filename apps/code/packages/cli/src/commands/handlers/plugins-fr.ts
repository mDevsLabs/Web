import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { getMaiCodeApiBase } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai plugins` / `mai applications` (Phase 5 — CLI-D3, CLI-D4, CLI-D40, CLI-D44) :
 * liste | statut | connecter | déconnecter
 *
 * Source unique = compte mAI Web. Aucun token OAuth ne transite jamais vers
 * l'appareil ni n'est affiché en sortie.
 */

interface SnapshotPlugin {
  readonly id: string
  readonly name: string
  readonly enabled: boolean
  readonly installed: boolean
  readonly integration: {
    readonly connected: boolean
    readonly accountLabel: string | null
    readonly authMode: string
    readonly scopes?: string[]
    readonly needsReconnect?: boolean
    readonly webUrl: string
  } | null
}

async function fetchPluginsSnapshot(apiBase: string, token: string): Promise<{ catalog: SnapshotPlugin[] }> {
  const res = await fetch(`${apiBase}/plugins`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as { catalog?: SnapshotPlugin[]; message?: string }
  if (!res.ok) {
    throw new Error(data.message || `Impossible de charger vos plugins mAI (HTTP ${res.status}).`)
  }
  return { catalog: data.catalog ?? [] }
}

export const handlePluginsFr = Effect.fn("cli.plugins")(function* (params: {
  readonly action: string
  readonly id?: string
  readonly oui?: boolean
  readonly format?: "default" | "json"
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const apiBase = getMaiCodeApiBase()
  const action = params.action.trim().toLowerCase()

  if (action === "liste" || action === "list") {
    const snapshot = yield* Effect.tryPromise(() => fetchPluginsSnapshot(apiBase, session.token))
    if (params.format === "json") {
      process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`)
      return
    }
    process.stdout.write("Applications et Plugins OAuth de votre compte mAI (exécutés via gateway cloud) :\n")
    for (const p of snapshot.catalog) {
      const conn = p.integration
      const etat = conn
        ? conn.connected
          ? conn.needsReconnect
            ? "Reconnexion requise"
            : `Connecté (${conn.accountLabel ?? "compte lié"})`
          : "Non connecté"
        : p.enabled
          ? "Activé"
          : "Désactivé"
      process.stdout.write(`  • ${p.name} (${p.id}) — ${etat}\n`)
    }
    return
  }

  if (action === "statut" || action === "status") {
    if (!params.id) {
      return yield* Effect.fail(new Error("Usage : mai plugins statut <id>"))
    }
    const snapshot = yield* Effect.tryPromise(() => fetchPluginsSnapshot(apiBase, session.token))
    const found = snapshot.catalog.find((p) => p.id === params.id)
    if (!found) {
      return yield* Effect.fail(new Error(`Plugin « ${params.id} » introuvable dans votre catalogue mAI.`))
    }
    if (params.format === "json") {
      process.stdout.write(`${JSON.stringify(found, null, 2)}\n`)
      return
    }
    output.write(`Plugin : ${found.name} (${found.id})\n`)
    output.write(`Installé : ${found.installed ? "oui" : "non"} | Activé : ${found.enabled ? "oui" : "non"}\n`)
    if (found.integration) {
      output.write(`Connexion OAuth : ${found.integration.connected ? "connecté" : "non connecté"}\n`)
      if (found.integration.accountLabel) output.write(`Compte lié : ${found.integration.accountLabel}\n`)
      if (found.integration.scopes?.length) output.write(`Portées : ${found.integration.scopes.join(", ")}\n`)
      output.write("Permissions : Chat/Plan lecture seule · Agent écriture avec approbation · May selon catégories.\n")
      output.write("Sécurité : les jetons OAuth restent exclusivement dans le coffre serveur mAI.\n")
    }
    return
  }

  if (action === "connecter" || action === "connect") {
    if (!params.id) {
      return yield* Effect.fail(new Error("Usage : mai plugins connecter <id>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/plugins/${encodeURIComponent(params.id!)}/connect-url`, {
        headers: { Authorization: `Bearer ${session.token}` },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as {
      webUrl?: string
      pluginName?: string
      message?: string
    }
    if (!res.ok || !data.webUrl) {
      return yield* Effect.fail(
        new Error(data.message || `Impossible d'ouvrir le flux de connexion (HTTP ${res.status}).`),
      )
    }
    output.write(`Ouvrez cette page mAI Web pour accorder le consentement OAuth de ${data.pluginName ?? params.id} :\n`)
    output.write(`  ${data.webUrl}\n`)
    output.write(
      "Une fois connecté dans votre navigateur, vérifiez l'état avec « mai plugins statut " + params.id + " ».\n",
    )
    return
  }

  if (action === "déconnecter" || action === "deconnecter" || action === "disconnect") {
    if (!params.id) {
      return yield* Effect.fail(new Error("Usage : mai plugins déconnecter <id> [--oui]"))
    }
    if (!params.oui && input.isTTY && output.isTTY) {
      const rl = createInterface({ input, output })
      try {
        const answer = (yield* Effect.promise(() =>
          rl.question(`Confirmer la déconnexion OAuth et la purge de l'index pour « ${params.id} » ? [o/N] : `),
        ))
          .trim()
          .toLowerCase()
        if (answer !== "o" && answer !== "oui") {
          output.write("Déconnexion annulée.\n")
          return
        }
      } finally {
        rl.close()
      }
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/plugins/${encodeURIComponent(params.id!)}/disconnect`, {
        headers: { Authorization: `Bearer ${session.token}` },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as {
      revokedCount?: number
      deletedIndexItems?: number
      message?: string
    }
    if (!res.ok) {
      return yield* Effect.fail(new Error(data.message || `Impossible de déconnecter ce plugin (HTTP ${res.status}).`))
    }
    output.write(
      `Plugin « ${params.id} » déconnecté (${data.revokedCount ?? 0} connexion(s) révoquée(s), ${data.deletedIndexItems ?? 0} entrée(s) d'index purgée(s)).\n`,
    )
    return
  }

  return yield* Effect.fail(
    new Error(`Sous-commande inconnue « ${params.action} ». Utilisez : liste, statut, connecter ou déconnecter.`),
  )
})

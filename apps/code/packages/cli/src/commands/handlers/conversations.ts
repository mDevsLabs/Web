import { getMaiCodeApiBase } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai conversations` (SYN-3, CLI-D7, CLI-D38, CLI-D39, CLI-D44) :
 * liste | créer | historique | supprimer (et alias caché `session`)
 */

export const handleConversations = Effect.fn("cli.conversations")(function* (input: {
  readonly action: string
  readonly id?: string
  readonly mode?: "chat" | "agent" | "plan"
  readonly lieu?: "cloud" | "appareil"
  readonly dossier?: string
  readonly titre?: string
  readonly page?: number
  readonly format?: "default" | "json"
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const apiBase = getMaiCodeApiBase()
  const action = input.action.trim().toLowerCase()

  if (action === "liste" || action === "list") {
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/conversations`, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json())) as {
      conversations?: Array<{
        id: string
        title: string
        mode: string
        executionTarget: string
        executionDeviceName?: string | null
        executionDirectory?: string | null
        lastMessageAt: string
      }>
    }
    const items = data.conversations ?? []
    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`)
      return
    }
    if (items.length === 0) {
      process.stdout.write("Aucune conversation synchronisée.\n")
      return
    }
    process.stdout.write("Conversations synchronisées Web ↔ CLI :\n")
    for (const c of items) {
      const lieu =
        c.executionTarget === "device"
          ? `${c.executionDeviceName ?? "Appareil"} (${c.executionDirectory ?? "dossier"})`
          : "Cloud"
      process.stdout.write(`  • [${c.mode}] ${c.title} (${c.id})\n    Lieu figé : ${lieu}\n`)
    }
    return
  }

  if (action === "créer" || action === "creer" || action === "create") {
    const mode = input.mode ?? "agent"
    const executionTarget = mode === "chat" ? "cloud" : input.lieu === "appareil" ? "device" : "cloud"
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/conversations`, {
        body: JSON.stringify({
          executionDirectory: executionTarget === "device" ? (input.dossier ?? process.cwd()) : null,
          executionTarget,
          mode,
          title: input.titre,
        }),
        headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as {
      conversation?: { id: string; mode: string; executionTarget: string }
      message?: string
    }
    if (!res.ok || !data.conversation) {
      return yield* Effect.fail(new Error(data.message || `Impossible de créer la conversation (HTTP ${res.status}).`))
    }
    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify(data.conversation, null, 2)}\n`)
      return
    }
    process.stdout.write(
      `Conversation créée : ${data.conversation.id} (mode ${data.conversation.mode}, lieu figé : ${data.conversation.executionTarget}).\n`,
    )
    return
  }

  if (action === "historique" || action === "reprendre" || action === "history") {
    if (!input.id) {
      return yield* Effect.fail(new Error("Usage : mai conversations historique <id> [--page N]"))
    }
    const limit = 20
    const offset = Math.max(0, ((input.page ?? 1) - 1) * limit)
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/conversations/${encodeURIComponent(input.id!)}?limit=${limit}&offset=${offset}`, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const data = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as {
      conversation?: { title: string; mode: string; executionTarget: string }
      messages?: Array<{ role: string; parts: Array<{ type?: string; text?: string }>; createdAt: string }>
      artifacts?: Array<{ title: string; diffExpired: boolean; expiredNotice?: string | null }>
      message?: string
    }
    if (!res.ok || !data.conversation) {
      return yield* Effect.fail(new Error(data.message || `Conversation introuvable (HTTP ${res.status}).`))
    }
    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`)
      return
    }
    process.stdout.write(
      `=== ${data.conversation.title} [${data.conversation.mode} · ${data.conversation.executionTarget}] ===\n`,
    )
    for (const m of data.messages ?? []) {
      const text = m.parts
        .filter((p) => typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
      process.stdout.write(`[${m.role}] ${text}\n`)
    }
    for (const a of data.artifacts ?? []) {
      if (a.diffExpired) {
        process.stdout.write(`  [Diff] ${a.title} — ${a.expiredNotice ?? "Diff expiré"}\n`)
      }
    }
    return
  }

  if (action === "supprimer" || action === "delete") {
    if (!input.id) {
      return yield* Effect.fail(new Error("Usage : mai conversations supprimer <id>"))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/conversations/${encodeURIComponent(input.id!)}`, {
        headers: { Authorization: `Bearer ${session.token}` },
        method: "DELETE",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    if (!res.ok) {
      return yield* Effect.fail(new Error(`Impossible de supprimer la conversation (HTTP ${res.status}).`))
    }
    process.stdout.write(
      "Conversation supprimée du Cloud et de la synchronisation. Vos fichiers locaux sont intacts.\n",
    )
    return
  }

  return yield* Effect.fail(
    new Error(
      `Sous-commande inconnue « ${input.action} ». Utilisez : liste, créer, historique, reprendre ou supprimer.`,
    ),
  )
})

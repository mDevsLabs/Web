import fs from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { buildMaiWebAuthHeaders, getMaiCodeApiBase } from "@mdevs/mai-auth"
import { isBlockedSensitiveLocalPath, isLocalSecretEnvFile } from "@mdevs/mai-util/security/path-confinement"
import { Effect } from "effect"
import { promptInteractiveApproval, triggerDailyMayBriefingIfDue } from "../../repl/interactive-repl"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commande `mai may` (Phase 4 — CLI-D2, CLI-D19, CLI-D20, CLI-D21, MAY-1..4).
 *
 * - Parle au MÊME fil singleton cloud que mAI Web (jamais de seconde conversation).
 * - Aucun accès disque local : aucun outil fichier/shell local exposé à May.
 *   Seule exception : pièce jointe explicitement passée via `--fichier` (validée).
 * - Affiche les 20 derniers messages à l'ouverture, pagination à la demande (`/plus`),
 *   recherche (`/recherche`), approbations interactives (`oui/non/détail`).
 */

const MAY_INITIAL_LIMIT = 20

function extractTextParts(parts: unknown): string {
  if (!Array.isArray(parts)) return ""
  return parts
    .map((p) =>
      p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string"
        ? (p as { text: string }).text
        : "",
    )
    .filter(Boolean)
    .join("\n")
}

async function fetchMayMessagesPage(webOrigin: string, token: string, cursor?: string | null) {
  const qs = new URLSearchParams({ direction: "before", limit: String(MAY_INITIAL_LIMIT) })
  if (cursor) qs.set("cursor", cursor)
  const res = await fetch(`${webOrigin}/api/may/messages?${qs.toString()}`, {
    headers: buildMaiWebAuthHeaders(token),
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id: string; role: string; parts: unknown; createdAt: string }>
    nextCursor?: string | null
    hasMore?: boolean
    message?: string
  }
  if (!res.ok) {
    throw new Error(data.message || `May est indisponible (HTTP ${res.status}).`)
  }
  return data
}

async function sendMayMessageStreaming(params: {
  readonly webOrigin: string
  readonly token: string
  readonly text: string
}) {
  const res = await fetch(`${params.webOrigin}/api/may/messages`, {
    body: JSON.stringify({ text: params.text }),
    headers: buildMaiWebAuthHeaders(params.token, {
      "Content-Type": "application/json",
    }),
    method: "POST",
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string }
    throw new Error(err.message || `May n'a pas pu répondre (HTTP ${res.status}).`)
  }
  if (!res.body) return
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  output.write("\nMay : ")
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    output.write(decoder.decode(value, { stream: true }))
  }
  output.write("\n")
}

async function reviewPendingMayApprovals(webOrigin: string, token: string) {
  const res = await fetch(`${webOrigin}/api/may/approvals`, {
    headers: buildMaiWebAuthHeaders(token),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) return
  const data = (await res.json().catch(() => ({}))) as {
    approvals?: Array<{ id: string; status: string; toolName?: string; summary?: string; target?: string }>
  }
  const pending = (data.approvals ?? []).filter((a) => a.status === "pending")
  if (pending.length === 0) {
    output.write("Aucune approbation May en attente.\n")
    return
  }
  for (const req of pending) {
    const decision = await promptInteractiveApproval({
      effect: req.summary || "Action demandée par May",
      nonNegotiable: true,
      target: req.target || "Compte mAI",
      toolName: req.toolName || "Action May",
    })
    const mapped = decision === "deny" ? "denied" : "approved"
    await fetch(`${webOrigin}/api/may/approvals/${encodeURIComponent(req.id)}/decide`, {
      body: JSON.stringify({ decision: mapped }),
      headers: buildMaiWebAuthHeaders(token, { "Content-Type": "application/json" }),
      method: "POST",
      signal: AbortSignal.timeout(15_000),
    })
    output.write(mapped === "approved" ? "✓ Approbation envoyée.\n" : "✗ Action refusée.\n")
  }
}

export const handleMayCli = Effect.fn("cli.may")(function* (params: {
  readonly message?: string
  readonly fichiers?: readonly string[]
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const webOrigin = getMaiCodeApiBase().replace(/\/api\/code\/?$/, "")

  // CLI-D2 : valider toute pièce jointe explicitement jointe par l'utilisateur
  // (refuse .env et dossiers sensibles, jamais d'exploration du disque).
  let attachmentPrefix = ""
  for (const filePath of params.fichiers ?? []) {
    const resolved = path.resolve(filePath)
    if (isBlockedSensitiveLocalPath(resolved) || isLocalSecretEnvFile(resolved)) {
      return yield* Effect.fail(
        new Error(
          `Pièce jointe refusée par sécurité (${path.basename(resolved)}) : les fichiers sensibles et .env ne sont jamais envoyés à May.`,
        ),
      )
    }
    const stat = fs.statSync(resolved)
    if (stat.size > 512 * 1024) {
      return yield* Effect.fail(
        new Error(`Pièce jointe trop volumineuse (${path.basename(resolved)}) : limite 512 Ko.`),
      )
    }
    const content = fs.readFileSync(resolved, "utf8")
    attachmentPrefix += `\n[Pièce jointe explicite : ${path.basename(resolved)}]\n${content}\n`
  }

  // CLI-D20 : première ouverture CLI du jour déclenche le briefing May une seule fois.
  yield* Effect.promise(() => triggerDailyMayBriefingIfDue({ token: session.token }))

  if (params.message?.trim()) {
    yield* Effect.tryPromise(() =>
      sendMayMessageStreaming({
        text: `${params.message!.trim()}${attachmentPrefix}`,
        token: session.token,
        webOrigin,
      }),
    )
    return
  }

  // CLI-D19 : ouvrir le fil unique May en affichant les 20 derniers messages.
  const initialPage = yield* Effect.tryPromise(() => fetchMayMessagesPage(webOrigin, session.token))
  let nextCursor = initialPage.nextCursor ?? null
  output.write("=== May — Fil unique cloud (aucun accès aux fichiers locaux) ===\n")
  const msgs = [...(initialPage.messages ?? [])].reverse()
  for (const m of msgs) {
    output.write(`[${m.role === "assistant" ? "May" : "Vous"}] ${extractTextParts(m.parts)}\n`)
  }
  output.write("\nCommandes : /plus (historique ancien), /recherche <terme>, /approbations, /quitter\n")

  const rl = createInterface({ input, output })
  try {
    while (true) {
      const lineResult = yield* Effect.tryPromise(() => rl.question("\nmay> ")).pipe(Effect.result)
      if (lineResult._tag === "Failure") break
      const trimmed = lineResult.success.trim()
      if (!trimmed) continue
      if (trimmed === "/quitter" || trimmed === "/exit" || trimmed === "/q") break

      if (trimmed === "/plus") {
        if (!nextCursor) {
          output.write("Début de l'historique atteint.\n")
          continue
        }
        const older = yield* Effect.tryPromise(() => fetchMayMessagesPage(webOrigin, session.token, nextCursor))
        nextCursor = older.nextCursor ?? null
        for (const m of [...(older.messages ?? [])].reverse()) {
          output.write(`[${m.role === "assistant" ? "May" : "Vous"}] ${extractTextParts(m.parts)}\n`)
        }
        continue
      }

      if (trimmed.startsWith("/recherche ")) {
        const q = trimmed.slice("/recherche ".length).trim()
        const res = yield* Effect.tryPromise(() =>
          fetch(`${webOrigin}/api/may/messages/search?q=${encodeURIComponent(q)}`, {
            headers: buildMaiWebAuthHeaders(session.token),
            signal: AbortSignal.timeout(15_000),
          }),
        )
        const found = (yield* Effect.tryPromise(() => res.json().catch(() => ({})))) as {
          results?: Array<{ excerpt?: string; createdAt?: string }>
        }
        for (const r of found.results ?? []) {
          output.write(`  • ${r.excerpt ?? ""}\n`)
        }
        continue
      }

      if (trimmed === "/approbations") {
        rl.pause()
        yield* Effect.promise(() => reviewPendingMayApprovals(webOrigin, session.token))
        rl.resume()
        continue
      }

      rl.pause()
      try {
        yield* Effect.tryPromise(() => sendMayMessageStreaming({ text: trimmed, token: session.token, webOrigin }))
      } finally {
        rl.resume()
      }
    }
  } finally {
    rl.close()
  }
})

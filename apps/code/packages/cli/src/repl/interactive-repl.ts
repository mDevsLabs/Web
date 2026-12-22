import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { buildMaiWebAuthHeaders, getMaiCodeApiBase } from "@mdevs/mai-auth"

/**
 * Helpers interactifs en mode ligne utilisés par les sous-commandes CLI
 * dédiées (notamment `mai may`, approbations interactives terminal et
 * déclenchement du briefing quotidien May).
 */

export interface InteractiveApprovalDetails {
  readonly toolName: string
  readonly target: string
  readonly effect: string
  readonly nonNegotiable?: boolean
}

export type InteractiveApprovalDecision = "allow_once" | "allow_session_tool_type" | "deny"

/**
 * Prompt d'approbation interactif dans le terminal (CLI-D21 / CLI-D33) :
 * oui / non / détail (outil, cible, effet avant décision) + option session
 * bornée pour les écritures non destructives uniquement.
 */
export async function promptInteractiveApproval(
  details: InteractiveApprovalDetails,
): Promise<InteractiveApprovalDecision> {
  if (!input.isTTY || !output.isTTY) {
    return "deny"
  }
  const rl = createInterface({ input, output })
  try {
    while (true) {
      const sessionHint = details.nonNegotiable ? "" : " / [s]ession (ce type d'outil ici)"
      const answer = (
        await rl.question(
          `\nApprobation requise pour « ${details.toolName} » (${details.target}) — [o]ui / [n]on / [d]étail${sessionHint} : `,
        )
      )
        .trim()
        .toLowerCase()

      if (answer === "d" || answer === "detail" || answer === "détail") {
        output.write(
          [
            "── Détail de l'action ──",
            `Outil  : ${details.toolName}`,
            `Cible  : ${details.target}`,
            `Effet  : ${details.effect}`,
            ...(details.nonNegotiable
              ? ["Sécurité : action sensible/destructive — approbation explicite obligatoire."]
              : []),
            "────────────────────────",
          ].join("\n") + "\n",
        )
        continue
      }
      if (answer === "o" || answer === "oui" || answer === "y") {
        return "allow_once"
      }
      if (!details.nonNegotiable && (answer === "s" || answer === "session")) {
        return "allow_session_tool_type"
      }
      if (answer === "n" || answer === "non" || answer === "") {
        return "deny"
      }
      output.write("Réponse non reconnue. Saisissez o (oui), n (non) ou d (détail).\n")
    }
  } finally {
    rl.close()
  }
}

/**
 * Déclenche silencieusement le briefing quotidien May à la première ouverture
 * CLI du jour (CLI-D20 : règle de minuit local unique Web + CLI confondus).
 */
export async function triggerDailyMayBriefingIfDue(options: {
  readonly token: string
  readonly env?: Record<string, string | undefined>
  readonly silent?: boolean
}): Promise<void> {
  const apiBase = getMaiCodeApiBase(options.env)
  const webOrigin = apiBase.replace(/\/api\/code\/?$/, "")
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris"
  try {
    const res = await fetch(`${webOrigin}/api/may/open`, {
      body: JSON.stringify({ timezone }),
      headers: buildMaiWebAuthHeaders(options.token, {
        "Content-Type": "application/json",
      }),
      method: "POST",
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok || options.silent) return
    const contentType = res.headers.get("content-type") ?? ""
    if (contentType.includes("application/json")) {
      const data = (await res.json().catch(() => null)) as { alreadyGenerated?: boolean; summary?: string } | null
      if (data && !data.alreadyGenerated && data.summary) {
        output.write(`\n[Briefing May du jour]\n${data.summary}\n\n`)
      }
    }
  } catch {
    // Hors ligne ou compte Free (May réservée Plus/Pro/Max) : ne bloque jamais le CLI.
  }
}

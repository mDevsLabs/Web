import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"

/**
 * Helpers interactifs en mode ligne utilisés par les sous-commandes CLI
 * dédiées (approbations interactives terminal).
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

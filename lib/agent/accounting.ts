import "server-only";

import { readReasoningTokens, resolveBillableTotal } from "@/lib/agent/usage";
import { recordTokenUsage } from "@/lib/db/queries";

// Décompte des tokens : Agent réutilise exactement le quota hebdomadaire du
// Chat (décision de plan). Aucune donnée sensible n'est transmise : uniquement
// les compteurs de tokens et le modèle.

export type AgentUsageTotals = {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
};

export async function recordAgentUsage(params: {
  model: string;
  sessionToken: string;
  usage: Record<string, unknown> | null;
  idempotencyKey?: string;
  userEmail: string;
  userId: string;
  // Conversation porteuse du run (migration 0033). `AgentRun.chatId` est NOT
  // NULL, donc la valeur est toujours connue du runtime ; elle reste
  // facultative dans la signature parce que le sélecteur de modèle et le
  // routeur LLM dédupliquent leur comptage et peuvent être appelés avant que
  // le run ne soit attaché à une conversation.
  chatId?: string | null;
  // Projet effectif du run. Un run Agent est TOUJOURS de mode `agent`, le mode
  // est donc connu sans lecture (migration 0035) ; le projet, lui, vient du
  // contexte d'exécution.
  projectId?: string | null;
  /** Jetons réservés atomiquement avant le run (C-19) à réconcilier. */
  reservedTokens?: number;
  weekStart?: string;
  onReleaseReservation?: () => Promise<void>;
  onReservationSettled?: () => void;
  onReservationUnreconciled?: () => void;
}): Promise<AgentUsageTotals> {
  const usage = params.usage ?? {};
  const inputTokens =
    typeof usage.inputTokens === "number" ? usage.inputTokens : 0;
  const outputTokens =
    typeof usage.outputTokens === "number" ? usage.outputTokens : 0;
  // L'AI SDK sort déjà la réflexion de `outputTokens` (text = completion −
  // reasoning). La règle de total sans double comptage est partagée avec
  // lib/db/queries.ts : une seule implémentation, sinon les deux chemins
  // divergent sur les fournisseurs qui comptent la réflexion dans la sortie.
  const reasoningTokens = readReasoningTokens(usage);
  const totalTokens = resolveBillableTotal({
    inputTokens,
    outputTokens,
    reasoningTokens,
    totalTokens: typeof usage.totalTokens === "number" ? usage.totalTokens : 0,
  });

  if (totalTokens <= 0) {
    if (params.onReleaseReservation) {
      await params.onReleaseReservation().catch(() => undefined);
    }
    return { inputTokens, outputTokens, reasoningTokens, totalTokens };
  }

  let persisted = false;
  let debitFailed = false;
  await recordTokenUsage({
    chatId: params.chatId ?? null,
    // Attribution figée à l'écriture (migration 0035) : un run Agent ne peut
    // être qu'en mode `agent`, et son projet vient du contexte. Les filtres
    // « mode » et « projet » de la page Statistiques lisent ces colonnes, donc
    // ils continuent de fonctionner après la suppression de la conversation.
    chatMode: params.chatId ? "agent" : null,
    chatProjectId: params.projectId ?? null,
    idempotencyKey: params.idempotencyKey,
    inputTokens,
    isGhostMode: false,
    model: params.model,
    outputTokens,
    reasoningTokens,
    reservedTokens: params.reservedTokens,
    totalTokens,
    userEmail: params.userEmail,
    userId: params.userId,
    weekStart: params.weekStart,
  })
    .then((result) => {
      if (result && result.ok === false) {
        debitFailed = true;
        params.onReservationUnreconciled?.();
        console.warn(
          JSON.stringify({
            event: "agent_usage_persist_unreconciled",
            queued: result.queued,
            reason: result.reason,
            userId: params.userId,
          })
        );
        return;
      }
      persisted = true;
    })
    .catch((error: unknown) => {
      debitFailed = true;
      params.onReservationUnreconciled?.();
      console.warn(
        JSON.stringify({
          event: "agent_usage_persist_failed",
          message: error instanceof Error ? error.message : "unknown",
          userId: params.userId,
        })
      );
    });
  if (persisted && !debitFailed) {
    params.onReservationSettled?.();
  }

  return { inputTokens, outputTokens, reasoningTokens, totalTokens };
}

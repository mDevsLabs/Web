import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import {
  buildChatContextSnapshot,
  compactChatContext,
  getChatContextSummary,
  isCompactionSummaryUsable,
} from "@/lib/chat/compaction";
import {
  detachAgentRunMessageId,
  getActiveAgentRunByChatId,
  getAgentRunById,
  getAgentRunByMessageId,
  getAgentStepsByRunId,
  getToolExecutionsByRunId,
} from "@/lib/db/agent-queries";
import { getMessageById } from "@/lib/db/queries";

/**
 * Fonctions serveur extraites de `POST /api/agent` : lecture de la dernière
 * consigne utilisateur, déduplication des rejeux, reprise guidée et compaction
 * du résumé de contexte.
 */
export function lastUserText(messages: unknown[] | undefined): string {
  if (!Array.isArray(messages)) {
    return "";
  }
  for (const message of [...messages].reverse()) {
    const candidate = message as { parts?: unknown; role?: string };
    if (candidate.role !== "user" || !Array.isArray(candidate.parts)) {
      continue;
    }
    const text = candidate.parts
      .map((part) => {
        const value = part as { text?: unknown; type?: unknown };
        return value.type === "text" && typeof value.text === "string"
          ? value.text
          : "";
      })
      .join(" ")
      .trim();
    if (text) {
      return text;
    }
  }
  return "";
}

export async function guardIncomingMessageReplay(params: {
  chatId: string;
  incomingMessageId: string | null;
  truncateAfterMessageId?: string | null;
  userId: string;
}): Promise<Response | null> {
  if (!params.incomingMessageId) {
    return null;
  }
  const active = await getActiveAgentRunByChatId({ chatId: params.chatId });
  if (active && active.userId === params.userId) {
    return Response.json(
      { code: "active_run_conflict", runId: active.id },
      { status: 409 }
    );
  }
  const replay = await getAgentRunByMessageId({
    chatId: params.chatId,
    messageId: params.incomingMessageId,
  });
  if (!replay) {
    return null;
  }
  if (replay.userId !== params.userId) {
    return errorResponse("access_denied");
  }
  const canReRunMessage =
    Boolean(params.truncateAfterMessageId) ||
    replay.status === "failed" ||
    replay.status === "cancelled" ||
    replay.status === "timed_out";
  if (canReRunMessage) {
    await detachAgentRunMessageId({
      chatId: params.chatId,
      messageId: params.incomingMessageId,
    });
    return null;
  }
  return Response.json(
    { code: "existing_run", runId: replay.id, status: replay.status },
    { status: 409 }
  );
}

export async function resolveGuidedResumeContext(params: {
  chatId: string;
  guidedResumeEnabled: boolean;
  isContinuation: boolean;
  resumeFromRunId: string;
  userId: string;
}): Promise<
  | { errorResponse: Response; ok: false }
  | { ok: true; parentRunId: string; resumeSummary: string }
> {
  if (!params.guidedResumeEnabled) {
    return {
      errorResponse: errorResponse("service_unavailable", {
        message: "La reprise guidée n'est pas encore activée.",
      }),
      ok: false,
    };
  }
  if (params.isContinuation) {
    return {
      errorResponse: errorResponse("invalid_request", {
        message: "Une reprise guidée doit envoyer une nouvelle consigne.",
      }),
      ok: false,
    };
  }
  const parent = await getAgentRunById({
    id: params.resumeFromRunId,
    userId: params.userId,
  });
  if (
    !parent ||
    parent.chatId !== params.chatId ||
    parent.status !== "timed_out"
  ) {
    return {
      errorResponse: errorResponse("invalid_request", {
        message:
          "Le run à poursuivre est introuvable ou n'a pas expiré dans cette conversation.",
      }),
      ok: false,
    };
  }
  const [steps, executions] = await Promise.all([
    getAgentStepsByRunId({ runId: parent.id }),
    getToolExecutionsByRunId({ runId: parent.id }),
  ]);
  const completed = executions
    .filter((item) => item.status === "completed")
    .slice(-8);
  const entries = completed.map((item) => {
    const output =
      item.output && typeof item.output === "object"
        ? (item.output as Record<string, unknown>)
        : {};
    const useful = ["title", "url", "documentId", "artifactId", "source"]
      .map((key) => output[key])
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.slice(0, 180));
    return `- ${item.toolId}: ${useful.join(" · ") || "résultat disponible dans l'historique"}`;
  });
  const resumeSummary = [
    `Reprise liée au run ${parent.id}. Le run initial et ses limites restent inchangés.`,
    `Arrêt: ${(parent.stopReason ?? parent.error ?? "délai dépassé").slice(0, 180)}`,
    "Étapes utiles:",
    ...steps
      .filter((step) => step.status === "completed")
      .slice(-10)
      .map((step) => `- ${step.title}: ${(step.summary ?? "").slice(0, 180)}`),
    "Résultats, sources et livrables:",
    ...entries,
  ]
    .join("\n")
    .slice(0, 3500);

  return { ok: true, parentRunId: parent.id, resumeSummary };
}

export function buildPlanExecutionOverride(
  enabledToolIds: readonly string[]
): string {
  const availableActionIds = enabledToolIds.filter((id) =>
    [
      "computerfilewrite",
      "computerfiledelete",
      "computerterminalexec",
      "computerbrowseropen",
      "computerbrowserclick",
      "computerbrowsertype",
      "computerbrowsersubmit",
    ].includes(id)
  );
  const listLabel =
    availableActionIds.length > 0
      ? availableActionIds.map((id) => `\`${id}\``).join(", ")
      : "aucun outil d'action VM actif";
  return `TRANSITION PLAN → AGENT : cette conversation exécute un plan préparé précédemment en mode Plan. Tu N'ES PLUS en mode lecture seule. Outils d'action VM effectivement actifs dans ce tour : ${listLabel}. Ignore toute mention « lecture seule », « aucun droit d'écriture » ou « commande théorique » issue du texte du plan source et appelle directement les outils (la suppression via \`computerfiledelete\` déclenche une demande d'approbation utilisateur).`;
}

export async function resolveCompactedContextSummary(params: {
  chatId: string;
  chatModel: string;
  contextWindow: number | undefined;
  isPlanMode: boolean;
  sessionToken: string | null | undefined;
  truncateAfterMessageId?: string | null;
  userId: string;
}): Promise<string | null> {
  if (!params.chatId) {
    return null;
  }
  const isRegenerating = Boolean(params.truncateAfterMessageId);
  if (!isRegenerating) {
    const ctxSnap = await buildChatContextSnapshot({
      chatId: params.chatId,
      explicitContextWindow: params.contextWindow,
      modelId: params.chatModel,
      userId: params.userId,
    }).catch(() => null);
    if (ctxSnap?.shouldAutoCompact) {
      await compactChatContext({
        chatId: params.chatId,
        mode: params.isPlanMode ? "plan" : "agent",
        modelId: params.chatModel,
        sessionToken: params.sessionToken,
        userId: params.userId,
      }).catch(() => null);
    }
  }
  const existingSummary = await getChatContextSummary({
    chatId: params.chatId,
    userId: params.userId,
  }).catch(() => null);
  if (!isCompactionSummaryUsable(existingSummary) || !existingSummary) {
    return null;
  }
  if (
    isRegenerating &&
    existingSummary.lastMessageAt &&
    params.truncateAfterMessageId
  ) {
    const [targetRow] = await getMessageById({
      id: params.truncateAfterMessageId,
    }).catch(() => []);
    if (
      targetRow &&
      existingSummary.lastMessageAt.getTime() >= targetRow.createdAt.getTime()
    ) {
      return null;
    }
  }
  return `Résumé compacté des échanges précédents (conservés dans l'interface) :\n${existingSummary.summary.trim()}`;
}

import type { AgentStreamState } from "@/components/agent/agent-stream-provider";
import type {
  RemoteLiveStatus,
  RemoteLiveStreamState,
} from "@/hooks/use-remote-run-stream";
import type {
  AgentRunEvent,
  AgentStepEvent,
  AgentToolActivity,
} from "@/lib/agent/types";
import {
  type ModelCapabilities,
  resolveReasoningEffort,
} from "@/lib/ai/registry/capabilities";
import {
  isReasoningLevel,
  normalizeReasoningLevel,
} from "@/lib/ai/registry/reasoning";
import type { ChatMessage } from "@/lib/types";

function mapRemoteStatusToAgentRunStatus(
  status: RemoteLiveStatus,
  hasPendingApprovals: boolean,
  hasPendingForms: boolean
): AgentRunEvent["status"] {
  if (hasPendingApprovals) {
    return "waiting_for_approval";
  }
  if (hasPendingForms) {
    return "waiting_for_user";
  }
  switch (status) {
    case "connecting":
    case "reconnecting":
    case "running":
      return "running";
    case "completed":
      return "completed";
    case "stopped":
      return "cancelled";
    case "failed":
    case "disconnected":
      return "failed";
    default:
      return "queued";
  }
}

/**
 * Adapte l'état SSE d'un run sur appareil CLI vers le contrat `AgentStreamState`
 * utilisé par `AgentRunTimeline` dans le Cloud, garantissant une interface
 * strictement homogène entre exécution locale et exécution Cloud.
 */
export function remoteStreamToAgentState(
  stream: RemoteLiveStreamState,
  options: {
    capabilities?: Pick<
      ModelCapabilities,
      "reasoning" | "reasoningDefault" | "reasoningLevels"
    > | null;
    runId: string | null;
    fallbackModelId: string;
    fallbackReasoningLevel?: string | null;
    isPlanMode: boolean;
  }
): AgentStreamState {
  const hasActivity =
    Boolean(options.runId) ||
    stream.status !== "idle" ||
    stream.tools.length > 0 ||
    stream.shells.length > 0 ||
    Boolean(stream.text) ||
    Boolean(stream.reasoning);

  if (!hasActivity) {
    return {
      artifacts: [],
      plan: null,
      run: null,
      sources: [],
      steps: [],
      tasksEnabled: options.isPlanMode,
      tools: [],
    };
  }

  const effectiveRunId = options.runId ?? stream.currentTurnId ?? "remote-live";
  const steps: AgentStepEvent[] = [];
  const tools: AgentToolActivity[] = [];

  stream.tools.forEach((tool, idx) => {
    const stepId = `remote-tool-${tool.toolCallId}`;
    const stepStatus: AgentStepEvent["status"] =
      tool.status === "completed"
        ? "completed"
        : tool.status === "failed"
          ? "failed"
          : "running";
    steps.push({
      index: idx + 1,
      runId: effectiveRunId,
      status: stepStatus,
      stepId,
      summary: tool.error ?? tool.inputPreview ?? undefined,
      title: tool.inputPreview
        ? `${tool.toolName} — ${tool.inputPreview.slice(0, 90)}`
        : tool.toolName,
      type: "tool_call",
    });
    tools.push({
      attempt: 1,
      category:
        tool.toolName.includes("read") ||
        tool.toolName.includes("write") ||
        tool.toolName.includes("edit")
          ? "files"
          : tool.toolName.includes("web") || tool.toolName.includes("search")
            ? "web"
            : "internal",
      label: tool.toolName,
      runId: effectiveRunId,
      status: stepStatus,
      stepId,
      toolId: tool.toolName,
    });
  });

  stream.shells.forEach((shell, idx) => {
    const stepId = `remote-shell-${shell.id}`;
    const stepStatus: AgentStepEvent["status"] =
      shell.status === "completed"
        ? "completed"
        : shell.status === "failed"
          ? "failed"
          : "running";
    steps.push({
      index: stream.tools.length + idx + 1,
      runId: effectiveRunId,
      status: stepStatus,
      stepId,
      summary:
        shell.exitCode !== null && shell.exitCode !== undefined
          ? `Code de sortie : ${shell.exitCode}`
          : undefined,
      title: `$ ${shell.command.slice(0, 90)}`,
      type: "tool_call",
    });
    tools.push({
      attempt: 1,
      category: "internal",
      label: shell.command.slice(0, 48),
      runId: effectiveRunId,
      status: stepStatus,
      stepId,
      toolId: "shell",
    });
  });

  if (stream.pendingApprovals.length > 0) {
    for (const approval of stream.pendingApprovals) {
      steps.push({
        index: steps.length + 1,
        runId: effectiveRunId,
        status: "running",
        stepId: `remote-approval-${approval.id}`,
        summary: approval.effect,
        title: `Approbation requise : ${approval.toolName}`,
        type: "approval_request",
      });
    }
  }

  if (stream.pendingForms.length > 0) {
    for (const form of stream.pendingForms) {
      steps.push({
        index: steps.length + 1,
        runId: effectiveRunId,
        status: "running",
        stepId: `remote-form-${form.id}`,
        title: form.title,
        type: "user_input_request",
      });
    }
  }

  const runStatus = mapRemoteStatusToAgentRunStatus(
    stream.status,
    stream.pendingApprovals.length > 0,
    stream.pendingForms.length > 0
  );

  const preferredLevel = normalizeReasoningLevel(
    stream.activeReasoningLevel ?? options.fallbackReasoningLevel ?? undefined
  );
  let effectiveReasoningLevel = isReasoningLevel(stream.activeReasoningLevel)
    ? stream.activeReasoningLevel
    : undefined;
  let reasoningMode: AgentRunEvent["reasoningMode"] = "configurable";

  if (options.capabilities) {
    if (!options.capabilities.reasoning) {
      reasoningMode = "unsupported";
      effectiveReasoningLevel = undefined;
    } else if (options.capabilities.reasoningLevels.length === 0) {
      reasoningMode = "automatic";
      effectiveReasoningLevel = undefined;
    } else {
      reasoningMode = "configurable";
      const resolved = resolveReasoningEffort({
        capabilities: options.capabilities,
        preferred:
          stream.activeReasoningLevel ?? options.fallbackReasoningLevel,
      });
      effectiveReasoningLevel = resolved.effort ?? undefined;
    }
  }

  return {
    artifacts: [],
    plan: null,
    run: {
      durationMs: stream.durationMs ?? undefined,
      effectiveReasoningLevel,
      error: stream.error,
      inputTokens: stream.usage?.inputTokens,
      model: stream.activeModelId ?? options.fallbackModelId,
      outputTokens: stream.usage?.outputTokens,
      reasoningLevel: effectiveReasoningLevel ?? preferredLevel,
      reasoningMode,
      reasoningTokens: stream.usage?.reasoningTokens,
      runId: effectiveRunId,
      status: runStatus,
      stepCount: Math.max(stream.stepCount, steps.length),
      tasksEnabled: options.isPlanMode,
      toolCallCount: tools.length,
      totalTokens: stream.usage?.totalTokens,
    },
    sources: [],
    steps,
    tasksEnabled: options.isPlanMode,
    tools,
  };
}

/**
 * Construit le message assistant en direct compatible avec `PreviewMessage`
 * (Markdown Streamdown + bloc `MessageReasoning` dépliable) afin que la réponse
 * d'un appareil local s'affiche exactement comme celle d'un Agent Cloud, sans
 * duplication dès que le message persisté est hydraté depuis `/api/messages`.
 */
export function buildLiveRemoteAssistantMessage(
  stream: RemoteLiveStreamState,
  existingMessages: readonly ChatMessage[]
): ChatMessage | null {
  const hasReasoning = Boolean(stream.reasoning.trim());
  const hasText = Boolean(stream.text.trim());
  if (!hasReasoning && !hasText) {
    return null;
  }

  const turnId = stream.currentTurnId ?? "remote-live-turn";

  // Si le tour est déjà persisté dans les messages hydratés (même ID ou
  // dernier message assistant identique une fois terminé), éviter tout doublon.
  if (existingMessages.some((msg) => msg.id === turnId)) {
    return null;
  }
  if (
    stream.status === "completed" ||
    stream.status === "stopped" ||
    stream.status === "failed"
  ) {
    const lastMsg = existingMessages.at(-1);
    if (lastMsg?.role === "assistant") {
      const persistedText = (lastMsg.parts ?? [])
        .filter(
          (p): p is { type: "text"; text: string } =>
            p.type === "text" && typeof p.text === "string"
        )
        .map((p) => p.text)
        .join("")
        .trim();
      if (persistedText && persistedText === stream.text.trim()) {
        return null;
      }
    }
  }

  const parts: NonNullable<ChatMessage["parts"]> = [];
  if (hasReasoning) {
    parts.push({
      state: stream.status === "running" ? "streaming" : "done",
      text: stream.reasoning,
      type: "reasoning",
    });
  }
  if (hasText) {
    parts.push({
      state: stream.status === "running" ? "streaming" : "done",
      text: stream.text,
      type: "text",
    });
  }

  return {
    id: turnId,
    parts,
    role: "assistant",
  };
}

/**
 * Indique si une connexion SSE doit être rouverte avant d'envoyer un nouveau
 * tour vers l'appareil (corrige le bug historique où l'EventSource restait
 * fermé après un `run_completed` suivi d'une rotation à 52 s).
 */
export function shouldReopenRemoteStream(params: {
  hasRunId: boolean;
  streamAlive: boolean;
}): boolean {
  return params.hasRunId && !params.streamAlive;
}

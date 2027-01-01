import type {
  RemoteLiveApprovalItem,
  RemoteLiveFormItem,
  RemoteLiveShellItem,
  RemoteLiveStatus,
  RemoteLiveStreamState,
  RemoteLiveToolItem,
  RemoteLiveUsage,
  RemoteSyncedArtifact,
} from "./types";

/**
 * Fonctions de parsing et de projection des snapshots SSE distants vers
 * l'état réactif React.
 */
export function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function parseUsage(raw: unknown): RemoteLiveUsage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const usage: RemoteLiveUsage = {
    inputTokens:
      typeof obj.inputTokens === "number" ? obj.inputTokens : undefined,
    outputTokens:
      typeof obj.outputTokens === "number" ? obj.outputTokens : undefined,
    reasoningTokens:
      typeof obj.reasoningTokens === "number" ? obj.reasoningTokens : undefined,
    totalTokens:
      typeof obj.totalTokens === "number" ? obj.totalTokens : undefined,
  };
  return usage.inputTokens !== undefined ||
    usage.outputTokens !== undefined ||
    usage.reasoningTokens !== undefined ||
    usage.totalTokens !== undefined
    ? usage
    : null;
}

export function mapSnapshotToState(
  snapshot: Record<string, unknown>,
  prev: RemoteLiveStreamState,
  artifacts?: RemoteSyncedArtifact[]
): RemoteLiveStreamState {
  const rawStatus =
    typeof snapshot.status === "string" ? snapshot.status : prev.status;
  const status: RemoteLiveStatus =
    rawStatus === "queued" || rawStatus === "running"
      ? "running"
      : rawStatus === "completed" ||
          rawStatus === "stopped" ||
          rawStatus === "failed"
        ? rawStatus
        : prev.status;

  const rawMode = snapshot.mode;
  const activeMode =
    rawMode === "agent" || rawMode === "plan" ? rawMode : prev.activeMode;

  const turnStartedAt =
    typeof snapshot.turnStartedAt === "number" ? snapshot.turnStartedAt : null;
  const updatedAt =
    typeof snapshot.updatedAt === "number" ? snapshot.updatedAt : null;
  const computedDuration =
    turnStartedAt && updatedAt && updatedAt >= turnStartedAt
      ? updatedAt - turnStartedAt
      : prev.durationMs;

  return {
    activeMode,
    activeModelId:
      typeof snapshot.modelId === "string"
        ? snapshot.modelId
        : prev.activeModelId,
    activeReasoningLevel:
      typeof snapshot.reasoningLevel === "string"
        ? snapshot.reasoningLevel
        : snapshot.reasoningLevel === null
          ? null
          : prev.activeReasoningLevel,
    artifacts: artifacts ?? prev.artifacts,
    currentTurnId:
      typeof snapshot.currentTurnId === "string"
        ? snapshot.currentTurnId
        : prev.currentTurnId,
    durationMs: computedDuration,
    error: typeof snapshot.error === "string" ? snapshot.error : null,
    hasCheckpoint:
      typeof snapshot.hasCheckpoint === "boolean"
        ? snapshot.hasCheckpoint
        : prev.hasCheckpoint,
    pendingApprovals: Array.isArray(snapshot.pendingApprovals)
      ? (snapshot.pendingApprovals as RemoteLiveApprovalItem[])
      : prev.pendingApprovals,
    pendingForms: Array.isArray(snapshot.pendingForms)
      ? (snapshot.pendingForms as RemoteLiveFormItem[])
      : prev.pendingForms,
    reasoning:
      typeof snapshot.reasoningText === "string"
        ? snapshot.reasoningText
        : prev.reasoning,
    reconnectAttempt: 0,
    shells: Array.isArray(snapshot.shells)
      ? (snapshot.shells as RemoteLiveShellItem[])
      : prev.shells,
    status,
    stepCount:
      typeof snapshot.stepCount === "number"
        ? snapshot.stepCount
        : prev.stepCount,
    text:
      typeof snapshot.assistantText === "string"
        ? snapshot.assistantText
        : prev.text,
    tools: Array.isArray(snapshot.tools)
      ? (snapshot.tools as RemoteLiveToolItem[])
      : prev.tools,
    usage: parseUsage(snapshot.usage) ?? prev.usage,
  };
}

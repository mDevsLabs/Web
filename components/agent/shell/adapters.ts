import type {
  AgentStepEvent,
  AgentStepRecord,
  AgentToolActivity,
  ToolExecutionRecord,
} from "@/lib/agent/types";

/**
 * Types et adaptateurs purs utilisés par la coquille Agent pour transformer
 * les enregistrements persistés côté serveur en événements de timeline.
 */
export type RemoteRunState = {
  chatId: string;
  parallelSameFolderWarning?: boolean;
  runId: string | null;
  submitting: boolean;
};

export type DeviceSummary = {
  hasTunnel?: boolean;
  id: string;
  name: string;
  status: string;
};

export type ChatRecordMeta = {
  executionDeviceId?: string | null;
  executionDirectory?: string | null;
  executionTarget?: "cloud" | "device";
  projectId: string | null;
};

export function toStepEvent(step: AgentStepRecord): AgentStepEvent {
  return {
    index: step.index,
    runId: step.runId,
    status: step.status,
    stepId: step.id,
    summary: step.summary ?? undefined,
    title: step.title,
    type: step.type,
  };
}

export function toToolActivity(
  execution: ToolExecutionRecord
): AgentToolActivity {
  return {
    attempt: execution.attempt ?? 1,
    category: execution.category,
    durationMs: execution.durationMs ?? undefined,
    errorCategory: execution.errorCategory ?? null,
    label: execution.toolId,
    runId: execution.runId,
    status:
      execution.status === "failed"
        ? "failed"
        : execution.status === "completed"
          ? "completed"
          : "running",
    stepId: execution.stepId ?? execution.id,
    toolId: execution.toolId,
  };
}

import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { mapSnapshotToState, parseJsonObject, parseUsage } from "./mappers";
import type {
  RemoteFormField,
  RemoteLiveShellItem,
  RemoteLiveStreamState,
  RemoteLiveToolItem,
} from "./types";

/**
 * Enregistre l'ensemble des écouteurs SSE du flux d'exécution distant.
 * Isoler ce câblage permet au hook principal de se concentrer sur le cycle
 * de vie réseau (reconnexion, rotation et visibilité d'onglet).
 */
export function bindRemoteRunStreamListeners({
  isClosed,
  onCliUserMessageRef,
  onModeSyncedRef,
  onModelSyncedRef,
  onTurnSettledRef,
  reconnectAttemptRef,
  refreshSnapshot,
  scheduleReconnect,
  setStreamState,
  source,
  streamEpochRef,
  trackId,
}: {
  isClosed: () => boolean;
  onCliUserMessageRef: MutableRefObject<
    ((msg: { id: string; text: string }) => void) | undefined
  >;
  onModeSyncedRef: MutableRefObject<
    ((mode: "agent" | "plan") => void) | undefined
  >;
  onModelSyncedRef: MutableRefObject<
    ((modelId: string, reasoningLevel?: string | null) => void) | undefined
  >;
  onTurnSettledRef: MutableRefObject<(() => void) | undefined>;
  reconnectAttemptRef: MutableRefObject<number>;
  refreshSnapshot: () => Promise<void>;
  scheduleReconnect: (delayMs: number, countAttempt: boolean) => void;
  setStreamState: Dispatch<SetStateAction<RemoteLiveStreamState>>;
  source: EventSource;
  streamEpochRef: MutableRefObject<string | null>;
  trackId: (ev: Event) => void;
}) {
  source.addEventListener("state_snapshot", (ev) => {
    trackId(ev);
    reconnectAttemptRef.current = 0;
    const payload = parseJsonObject((ev as MessageEvent).data);
    if (typeof payload.streamEpoch === "string") {
      streamEpochRef.current = payload.streamEpoch;
    }
    setStreamState((prev) => mapSnapshotToState(payload, prev));
    if (typeof payload.modelId === "string" && payload.modelId) {
      onModelSyncedRef.current?.(
        payload.modelId,
        typeof payload.reasoningLevel === "string"
          ? payload.reasoningLevel
          : null
      );
    }
    if (payload.mode === "agent" || payload.mode === "plan") {
      onModeSyncedRef.current?.(payload.mode);
    }
  });

  source.addEventListener("turn_started", (ev) => {
    trackId(ev);
    reconnectAttemptRef.current = 0;
    const payload = parseJsonObject((ev as MessageEvent).data);
    const nextTurnId =
      typeof payload.turnId === "string" ? payload.turnId : null;
    const origin = payload.origin === "cli" ? "cli" : "web";
    const userText =
      typeof payload.userText === "string" ? payload.userText : "";
    const userMessageId =
      typeof payload.userMessageId === "string"
        ? payload.userMessageId
        : `cli-user-${Date.now()}`;

    setStreamState((prev) => ({
      ...prev,
      activeModelId:
        typeof payload.modelId === "string"
          ? payload.modelId
          : prev.activeModelId,
      activeReasoningLevel: Object.hasOwn(payload, "reasoningLevel")
        ? typeof payload.reasoningLevel === "string"
          ? payload.reasoningLevel
          : null
        : prev.activeReasoningLevel,
      currentTurnId: nextTurnId ?? prev.currentTurnId,
      durationMs: null,
      error: null,
      hasCheckpoint: false,
      reasoning: "",
      reconnectAttempt: 0,
      shells: [],
      status: "running",
      stepCount: 0,
      text: "",
      tools: [],
      usage: null,
    }));

    if (origin === "cli" && userText) {
      onCliUserMessageRef.current?.({ id: userMessageId, text: userText });
    }
  });

  source.addEventListener("run_started", (ev) => {
    trackId(ev);
    reconnectAttemptRef.current = 0;
    const payload = parseJsonObject((ev as MessageEvent).data);
    setStreamState((prev) => ({
      ...prev,
      activeMode:
        payload.mode === "agent" || payload.mode === "plan"
          ? payload.mode
          : prev.activeMode,
      activeModelId:
        typeof payload.modelId === "string"
          ? payload.modelId
          : prev.activeModelId,
      activeReasoningLevel: Object.hasOwn(payload, "reasoningLevel")
        ? typeof payload.reasoningLevel === "string"
          ? payload.reasoningLevel
          : null
        : prev.activeReasoningLevel,
      currentTurnId:
        typeof payload.turnId === "string"
          ? payload.turnId
          : prev.currentTurnId,
      error: null,
      reconnectAttempt: 0,
      status: "running",
    }));
  });

  source.addEventListener("model_changed", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const modelId =
      typeof payload.modelId === "string" ? payload.modelId : null;
    const hasReasoningKey = Object.hasOwn(payload, "reasoningLevel");
    const reasoningLevel =
      typeof payload.reasoningLevel === "string"
        ? payload.reasoningLevel
        : null;
    setStreamState((prev) => ({
      ...prev,
      activeModelId: modelId ?? prev.activeModelId,
      activeReasoningLevel: hasReasoningKey
        ? reasoningLevel
        : prev.activeReasoningLevel,
    }));
    if (modelId) {
      onModelSyncedRef.current?.(modelId, reasoningLevel);
    }
  });

  source.addEventListener("mode_changed", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    if (payload.mode === "agent" || payload.mode === "plan") {
      setStreamState((prev) => ({
        ...prev,
        activeMode: payload.mode as "agent" | "plan",
      }));
      onModeSyncedRef.current?.(payload.mode);
    }
  });

  source.addEventListener("step_update", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const nextUsage = parseUsage(payload.usage);
    setStreamState((prev) => ({
      ...prev,
      activeModelId:
        typeof payload.modelId === "string"
          ? payload.modelId
          : prev.activeModelId,
      activeReasoningLevel: Object.hasOwn(payload, "reasoningLevel")
        ? typeof payload.reasoningLevel === "string"
          ? payload.reasoningLevel
          : null
        : prev.activeReasoningLevel,
      error: typeof payload.error === "string" ? payload.error : prev.error,
      status: payload.status === "failed" ? "failed" : "running",
      stepCount:
        typeof payload.stepCount === "number"
          ? payload.stepCount
          : prev.stepCount,
      usage: nextUsage ?? prev.usage,
    }));
  });

  source.addEventListener("reasoning_delta", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const delta = typeof payload.delta === "string" ? payload.delta : "";
    if (!delta) return;
    setStreamState((prev) => ({
      ...prev,
      reasoning: prev.reasoning + delta,
      status: "running",
    }));
  });

  source.addEventListener("message_delta", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const delta = typeof payload.delta === "string" ? payload.delta : "";
    if (!delta) return;
    setStreamState((prev) => ({
      ...prev,
      status: "running",
      text: prev.text + delta,
    }));
  });

  source.addEventListener("tool_activity", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const toolCallId =
      typeof payload.toolCallId === "string" && payload.toolCallId
        ? payload.toolCallId
        : `${Date.now()}`;
    const nextEntry: RemoteLiveToolItem = {
      error: typeof payload.error === "string" ? payload.error : undefined,
      inputPreview:
        typeof payload.inputPreview === "string"
          ? payload.inputPreview
          : undefined,
      output: typeof payload.output === "string" ? payload.output : undefined,
      status: typeof payload.status === "string" ? payload.status : "running",
      toolCallId,
      toolName:
        typeof payload.toolName === "string" ? payload.toolName : "outil",
    };
    setStreamState((prev) => {
      const existingIdx = prev.tools.findIndex(
        (t) => t.toolCallId === toolCallId
      );
      const tools =
        existingIdx >= 0
          ? prev.tools.map((t, idx) =>
              idx === existingIdx ? { ...t, ...nextEntry } : t
            )
          : [...prev.tools, nextEntry];
      return { ...prev, status: "running", tools };
    });
  });

  source.addEventListener("shell_activity", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const id =
      typeof payload.id === "string" && payload.id
        ? payload.id
        : `${Date.now()}`;
    const nextShell: RemoteLiveShellItem = {
      command:
        typeof payload.command === "string" ? payload.command : "commande",
      exitCode: typeof payload.exitCode === "number" ? payload.exitCode : null,
      id,
      output: typeof payload.output === "string" ? payload.output : undefined,
      status: typeof payload.status === "string" ? payload.status : "running",
    };
    setStreamState((prev) => {
      const existingIdx = prev.shells.findIndex((s) => s.id === id);
      const shells =
        existingIdx >= 0
          ? prev.shells.map((s, idx) =>
              idx === existingIdx ? { ...s, ...nextShell } : s
            )
          : [...prev.shells, nextShell];
      return { ...prev, shells, status: "running" };
    });
  });

  source.addEventListener("approval_required", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!id) return;
    setStreamState((prev) => {
      if (prev.pendingApprovals.some((item) => item.id === id)) {
        return prev;
      }
      return {
        ...prev,
        pendingApprovals: [
          ...prev.pendingApprovals,
          {
            effect:
              typeof payload.effect === "string"
                ? payload.effect
                : "Validation requise",
            id,
            nonNegotiable: payload.nonNegotiable === true,
            target:
              typeof payload.target === "string"
                ? payload.target
                : "appareil local",
            toolName:
              typeof payload.toolName === "string" ? payload.toolName : "outil",
          },
        ],
      };
    });
  });

  source.addEventListener("approval_resolved", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!id) return;
    setStreamState((prev) => ({
      ...prev,
      pendingApprovals: prev.pendingApprovals.filter((item) => item.id !== id),
    }));
  });

  source.addEventListener("form_required", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!id) return;
    const fields = Array.isArray(payload.fields)
      ? (payload.fields as RemoteFormField[])
      : [];
    setStreamState((prev) => {
      if (prev.pendingForms.some((item) => item.id === id)) {
        return prev;
      }
      return {
        ...prev,
        pendingForms: [
          ...prev.pendingForms,
          {
            fields,
            id,
            metadata:
              payload.metadata && typeof payload.metadata === "object"
                ? (payload.metadata as Record<string, unknown>)
                : undefined,
            title:
              typeof payload.title === "string"
                ? payload.title
                : "Question de l'agent",
          },
        ],
      };
    });
  });

  source.addEventListener("form_resolved", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!id) return;
    setStreamState((prev) => ({
      ...prev,
      pendingForms: prev.pendingForms.filter((item) => item.id !== id),
    }));
  });

  source.addEventListener("run_completed", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    const finalText =
      typeof payload.assistantText === "string" ? payload.assistantText : null;
    const finalReasoning =
      typeof payload.reasoningText === "string" ? payload.reasoningText : null;
    const nextUsage = parseUsage(payload.usage);
    setStreamState((prev) => ({
      ...prev,
      currentTurnId:
        typeof payload.turnId === "string"
          ? payload.turnId
          : prev.currentTurnId,
      durationMs:
        typeof payload.durationMs === "number"
          ? payload.durationMs
          : prev.durationMs,
      hasCheckpoint:
        typeof payload.hasCheckpoint === "boolean"
          ? payload.hasCheckpoint
          : prev.hasCheckpoint,
      pendingApprovals: [],
      pendingForms: [],
      reasoning:
        finalReasoning && finalReasoning.length > prev.reasoning.length
          ? finalReasoning
          : prev.reasoning,
      reconnectAttempt: 0,
      status: "completed",
      stepCount:
        typeof payload.stepCount === "number"
          ? payload.stepCount
          : prev.stepCount,
      text:
        finalText && finalText.length > prev.text.length
          ? finalText
          : prev.text,
      usage: nextUsage ?? prev.usage,
    }));
    onTurnSettledRef.current?.();
    void refreshSnapshot();
  });

  source.addEventListener("run_stopped", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    setStreamState((prev) => ({
      ...prev,
      hasCheckpoint:
        typeof payload.hasCheckpoint === "boolean"
          ? payload.hasCheckpoint
          : prev.hasCheckpoint,
      pendingApprovals: [],
      pendingForms: [],
      reconnectAttempt: 0,
      status: "stopped",
    }));
    onTurnSettledRef.current?.();
    void refreshSnapshot();
  });

  source.addEventListener("run_failed", (ev) => {
    trackId(ev);
    const payload = parseJsonObject((ev as MessageEvent).data);
    setStreamState((prev) => ({
      ...prev,
      error:
        typeof payload.message === "string"
          ? payload.message
          : "Exécution interrompue sur l'appareil.",
      hasCheckpoint:
        typeof payload.hasCheckpoint === "boolean"
          ? payload.hasCheckpoint
          : prev.hasCheckpoint,
      pendingApprovals: [],
      pendingForms: [],
      reconnectAttempt: 0,
      status: "failed",
    }));
    onTurnSettledRef.current?.();
    void refreshSnapshot();
  });

  source.addEventListener("stream_rotate", () => {
    scheduleReconnect(250, false);
  });

  source.addEventListener("device_disconnected", () => {
    const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
    scheduleReconnect(delay, true);
  });

  source.onerror = () => {
    if (isClosed()) {
      source.close();
      return;
    }
    const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
    scheduleReconnect(delay, true);
  };
}

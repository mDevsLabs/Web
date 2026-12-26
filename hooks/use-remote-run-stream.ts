"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shouldReopenRemoteStream } from "@/lib/agent/remote-stream-adapter";

export type RemoteLiveToolItem = {
  toolCallId: string;
  toolName: string;
  status: "running" | "completed" | "failed" | string;
  inputPreview?: string;
  output?: string;
  error?: string;
};

export type RemoteLiveShellItem = {
  id: string;
  command: string;
  status: "running" | "completed" | "failed" | string;
  output?: string;
  exitCode?: number | null;
};

export type RemoteLiveApprovalItem = {
  id: string;
  toolName: string;
  target: string;
  effect: string;
  nonNegotiable?: boolean;
};

export type RemoteFormFieldOption = {
  value: string;
  label: string;
  description?: string;
};

export type RemoteFormField = {
  key: string;
  type:
    | "string"
    | "number"
    | "integer"
    | "boolean"
    | "multiselect"
    | "external";
  title?: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
  default?: string | number | boolean | string[];
  options?: RemoteFormFieldOption[];
  url?: string;
};

export type RemoteLiveFormItem = {
  id: string;
  title: string;
  fields: RemoteFormField[];
  metadata?: Record<string, unknown>;
};

export type RemoteLiveStatus =
  | "idle"
  | "connecting"
  | "reconnecting"
  | "running"
  | "completed"
  | "stopped"
  | "failed"
  | "disconnected";

export type RemoteSyncedArtifact = {
  id: string;
  kind: string;
  title: string;
  diffText?: string | null;
  commandOutput?: string | null;
  diffExpired?: boolean;
  expiredNotice?: string | null;
  truncated?: boolean;
};

export type RemoteLiveUsage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
};

export type RemoteLiveStreamState = {
  activeMode: "agent" | "plan" | null;
  activeModelId: string | null;
  activeReasoningLevel: string | null;
  artifacts: RemoteSyncedArtifact[];
  currentTurnId: string | null;
  durationMs: number | null;
  error: string | null;
  pendingApprovals: RemoteLiveApprovalItem[];
  pendingForms: RemoteLiveFormItem[];
  reasoning: string;
  reconnectAttempt: number;
  shells: RemoteLiveShellItem[];
  status: RemoteLiveStatus;
  stepCount: number;
  text: string;
  tools: RemoteLiveToolItem[];
  usage: RemoteLiveUsage | null;
};

const INITIAL_STREAM_STATE: RemoteLiveStreamState = {
  activeMode: null,
  activeModelId: null,
  activeReasoningLevel: null,
  artifacts: [],
  currentTurnId: null,
  durationMs: null,
  error: null,
  pendingApprovals: [],
  pendingForms: [],
  reasoning: "",
  reconnectAttempt: 0,
  shells: [],
  status: "idle",
  stepCount: 0,
  text: "",
  tools: [],
  usage: null,
};

const MAX_RECONNECT_ATTEMPTS = 8;

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseUsage(raw: unknown): RemoteLiveUsage | null {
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

function mapSnapshotToState(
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

/**
 * Gère la connexion SSE résiliente et bidirectionnelle vers un run distant sur
 * appareil CLI :
 * - hydratation automatique du run actif au chargement d'une conversation ;
 * - maintien de la connexion SSE entre deux tours (rotation transparente à 52 s
 *   même en veille entre messages, avec pause propre quand l'onglet est caché) ;
 * - réouverture immédiate si la socket a été fermée avant un message de suivi ;
 * - synchro temps réel des tours lancés côté terminal TUI, du modèle, des 7
 *   niveaux de réflexion et de la bascule Agent ↔ Plan.
 */
export function useRemoteRunStream({
  chatId,
  enabled,
  onCliUserMessage,
  onDiscoveredRunId,
  onModeSynced,
  onModelSynced,
  onTurnSettled,
  runId,
}: {
  chatId: string | null;
  enabled: boolean;
  onCliUserMessage?: (msg: { id: string; text: string }) => void;
  onDiscoveredRunId?: (discoveredRunId: string) => void;
  onModeSynced?: (mode: "agent" | "plan") => void;
  onModelSynced?: (modelId: string, reasoningLevel?: string | null) => void;
  onTurnSettled?: () => void;
  runId: string | null;
}) {
  const [streamState, setStreamState] =
    useState<RemoteLiveStreamState>(INITIAL_STREAM_STATE);
  const [reconnectEpoch, setReconnectEpoch] = useState(0);

  const lastEventIdRef = useRef<number>(0);
  const streamEpochRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const streamAliveRef = useRef<boolean>(false);
  const statusRef = useRef<RemoteLiveStatus>("idle");
  statusRef.current = streamState.status;

  const onCliUserMessageRef = useRef(onCliUserMessage);
  onCliUserMessageRef.current = onCliUserMessage;
  const onDiscoveredRunIdRef = useRef(onDiscoveredRunId);
  onDiscoveredRunIdRef.current = onDiscoveredRunId;
  const onModeSyncedRef = useRef(onModeSynced);
  onModeSyncedRef.current = onModeSynced;
  const onModelSyncedRef = useRef(onModelSynced);
  onModelSyncedRef.current = onModelSynced;
  const onTurnSettledRef = useRef(onTurnSettled);
  onTurnSettledRef.current = onTurnSettled;

  const resetStream = useCallback(() => {
    lastEventIdRef.current = 0;
    streamEpochRef.current = null;
    reconnectAttemptRef.current = 0;
    streamAliveRef.current = false;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setStreamState(INITIAL_STREAM_STATE);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    if (!enabled || !chatId || !runId) return;
    try {
      const res = await fetch(
        `/api/code/remote/runs/${encodeURIComponent(runId)}/state?chatId=${encodeURIComponent(chatId)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        artifacts?: RemoteSyncedArtifact[];
        ok?: boolean;
        run?: Record<string, unknown> | null;
      };
      if (data.run && typeof data.run === "object") {
        if (typeof data.run.lastEventId === "number") {
          lastEventIdRef.current = Math.max(
            lastEventIdRef.current,
            data.run.lastEventId
          );
        }
        if (typeof data.run.streamEpoch === "string") {
          streamEpochRef.current = data.run.streamEpoch;
        }
        setStreamState((prev) =>
          mapSnapshotToState(data.run!, prev, data.artifacts)
        );
      } else if (Array.isArray(data.artifacts)) {
        setStreamState((prev) => ({
          ...prev,
          artifacts: data.artifacts ?? prev.artifacts,
        }));
      }
    } catch {
      // Échec transitoire : la reconnexion SSE reprendra le relais.
    }
  }, [chatId, enabled, runId]);

  // À l'ouverture d'une conversation existante sans `runId` en mémoire,
  // raccrocher le run actif ou récent + artefacts synchronisés.
  useEffect(() => {
    if (!enabled || !chatId || runId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/code/remote/chats/${encodeURIComponent(chatId)}/active`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          artifacts?: RemoteSyncedArtifact[];
          run?: Record<string, unknown> | null;
        };
        if (cancelled) return;
        if (
          data.run &&
          typeof data.run === "object" &&
          typeof data.run.runId === "string"
        ) {
          if (typeof data.run.lastEventId === "number") {
            lastEventIdRef.current = data.run.lastEventId;
          }
          if (typeof data.run.streamEpoch === "string") {
            streamEpochRef.current = data.run.streamEpoch;
          }
          setStreamState((prev) =>
            mapSnapshotToState(data.run!, prev, data.artifacts)
          );
          if (typeof data.run.modelId === "string" && data.run.modelId) {
            onModelSyncedRef.current?.(
              data.run.modelId,
              typeof data.run.reasoningLevel === "string"
                ? data.run.reasoningLevel
                : null
            );
          }
          if (data.run.mode === "agent" || data.run.mode === "plan") {
            onModeSyncedRef.current?.(data.run.mode);
          }
          onDiscoveredRunIdRef.current?.(data.run.runId);
        } else if (Array.isArray(data.artifacts)) {
          setStreamState((prev) => ({
            ...prev,
            artifacts: data.artifacts ?? [],
          }));
        }
      } catch {
        // Ignoré si hors ligne.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatId, enabled, runId]);

  const reconnect = useCallback(() => {
    reconnectAttemptRef.current = 0;
    setReconnectEpoch((n) => n + 1);
  }, []);

  // Reconnexion propre lorsque l'onglet redevient visible après une pause.
  useEffect(() => {
    if (!enabled || !chatId || !runId) return;
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshSnapshot();
        if (!streamAliveRef.current) {
          reconnectAttemptRef.current = 0;
          setReconnectEpoch((n) => n + 1);
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [chatId, enabled, refreshSnapshot, runId]);

  // Abonnement SSE persistant avec rotation transparente à 52 s et backoff.
  useEffect(() => {
    if (!enabled || !chatId || !runId || reconnectEpoch < 0) {
      return;
    }

    let closed = false;
    let activeSource: EventSource | null = null;

    const clearTimer = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const openStream = (isReconnect: boolean) => {
      if (closed) return;
      const wasIdleTerminal =
        statusRef.current === "completed" || statusRef.current === "stopped";
      if (!wasIdleTerminal) {
        setStreamState((prev) => ({
          ...prev,
          error: isReconnect ? prev.error : null,
          reconnectAttempt: reconnectAttemptRef.current,
          status: isReconnect ? "reconnecting" : "connecting",
        }));
      }

      const params = new URLSearchParams({ chatId });
      if (lastEventIdRef.current > 0) {
        params.set("lastEventId", String(lastEventIdRef.current));
      }
      if (streamEpochRef.current) {
        params.set("epoch", streamEpochRef.current);
      }
      const source = new EventSource(
        `/api/code/remote/runs/${encodeURIComponent(runId)}/stream?${params.toString()}`
      );
      activeSource = source;
      streamAliveRef.current = true;

      const trackId = (ev: Event) => {
        const msgEv = ev as MessageEvent;
        const parsedId = Number.parseInt(msgEv.lastEventId || "", 10);
        if (Number.isFinite(parsedId) && parsedId > lastEventIdRef.current) {
          lastEventIdRef.current = parsedId;
        }
      };

      const scheduleReconnect = (delayMs: number, countAttempt: boolean) => {
        if (closed) return;
        source.close();
        streamAliveRef.current = false;

        // Si l'onglet est caché et aucun tour n'est en cours, éviter tout
        // trafic inutile : `visibilitychange` rouvrira le flux au retour.
        if (
          typeof document !== "undefined" &&
          document.visibilityState === "hidden" &&
          statusRef.current !== "running"
        ) {
          return;
        }

        if (countAttempt) {
          reconnectAttemptRef.current += 1;
        }
        if (reconnectAttemptRef.current > MAX_RECONNECT_ATTEMPTS) {
          setStreamState((prev) => ({
            ...prev,
            error:
              prev.error ??
              "Flux en direct interrompu avec l'appareil distant. Cliquez sur Reconnecter pour reprendre.",
            reconnectAttempt: reconnectAttemptRef.current,
            status: "disconnected",
          }));
          void refreshSnapshot();
          return;
        }
        if (
          statusRef.current !== "completed" &&
          statusRef.current !== "stopped"
        ) {
          setStreamState((prev) => ({
            ...prev,
            reconnectAttempt: reconnectAttemptRef.current,
            status: "reconnecting",
          }));
        }
        clearTimer();
        reconnectTimerRef.current = setTimeout(() => {
          if (!closed) {
            openStream(true);
          }
        }, delayMs);
      };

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
          activeReasoningLevel:
            typeof payload.reasoningLevel === "string"
              ? payload.reasoningLevel
              : prev.activeReasoningLevel,
          currentTurnId: nextTurnId ?? prev.currentTurnId,
          durationMs: null,
          error: null,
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
          activeReasoningLevel:
            typeof payload.reasoningLevel === "string"
              ? payload.reasoningLevel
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
          activeReasoningLevel:
            typeof payload.reasoningLevel === "string"
              ? payload.reasoningLevel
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
          output:
            typeof payload.output === "string" ? payload.output : undefined,
          status:
            typeof payload.status === "string" ? payload.status : "running",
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
          exitCode:
            typeof payload.exitCode === "number" ? payload.exitCode : null,
          id,
          output:
            typeof payload.output === "string" ? payload.output : undefined,
          status:
            typeof payload.status === "string" ? payload.status : "running",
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
                  typeof payload.toolName === "string"
                    ? payload.toolName
                    : "outil",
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
          pendingApprovals: prev.pendingApprovals.filter(
            (item) => item.id !== id
          ),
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
          typeof payload.assistantText === "string"
            ? payload.assistantText
            : null;
        const finalReasoning =
          typeof payload.reasoningText === "string"
            ? payload.reasoningText
            : null;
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
        setStreamState((prev) => ({
          ...prev,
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
          pendingApprovals: [],
          pendingForms: [],
          reconnectAttempt: 0,
          status: "failed",
        }));
        onTurnSettledRef.current?.();
        void refreshSnapshot();
      });

      source.addEventListener("stream_rotate", () => {
        // Reconnexion immédiate et transparente avant la limite de durée SSE,
        // y compris entre deux tours pour recevoir les événements TUI et suivis.
        scheduleReconnect(250, false);
      });

      source.addEventListener("device_disconnected", () => {
        const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
        scheduleReconnect(delay, true);
      });

      source.onerror = () => {
        if (closed) {
          source.close();
          streamAliveRef.current = false;
          return;
        }
        const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
        scheduleReconnect(delay, true);
      };
    };

    openStream(false);

    return () => {
      closed = true;
      streamAliveRef.current = false;
      clearTimer();
      activeSource?.close();
    };
  }, [chatId, enabled, reconnectEpoch, refreshSnapshot, runId]);

  const prepareNewTurn = useCallback(
    (nextTurnId?: string | null) => {
      setStreamState((prev) => ({
        ...prev,
        currentTurnId: nextTurnId ?? `pending-turn-${Date.now()}`,
        durationMs: null,
        error: null,
        reasoning: "",
        shells: [],
        status: "running",
        stepCount: 0,
        text: "",
        tools: [],
        usage: null,
      }));
      if (
        shouldReopenRemoteStream({
          hasRunId: Boolean(runId),
          streamAlive: streamAliveRef.current,
        })
      ) {
        reconnectAttemptRef.current = 0;
        setReconnectEpoch((n) => n + 1);
      }
    },
    [runId]
  );

  /**
   * Synchronise immédiatement la configuration locale (modèle, réflexion, mode)
   * dès la réponse HTTP d'une mutation `switch_model` / `switch_mode` sans
   * attendre le round-trip SSE.
   */
  const applySyncedConfig = useCallback(
    (patch: {
      mode?: "agent" | "plan" | null;
      modelId?: string | null;
      reasoningLevel?: string | null;
      turnId?: string | null;
    }) => {
      setStreamState((prev) => ({
        ...prev,
        activeMode: patch.mode === undefined ? prev.activeMode : patch.mode,
        activeModelId:
          patch.modelId === undefined ? prev.activeModelId : patch.modelId,
        activeReasoningLevel:
          patch.reasoningLevel === undefined
            ? prev.activeReasoningLevel
            : patch.reasoningLevel,
        currentTurnId:
          patch.turnId === undefined ? prev.currentTurnId : patch.turnId,
      }));
    },
    []
  );

  return {
    applySyncedConfig,
    prepareNewTurn,
    reconnect,
    refreshSnapshot,
    resetStream,
    streamState,
  };
}

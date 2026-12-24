"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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

export type RemoteLiveStreamState = {
  activeModelId: string | null;
  activeReasoningLevel: string | null;
  artifacts: RemoteSyncedArtifact[];
  error: string | null;
  pendingApprovals: RemoteLiveApprovalItem[];
  pendingForms: RemoteLiveFormItem[];
  reasoning: string;
  reconnectAttempt: number;
  shells: RemoteLiveShellItem[];
  status: RemoteLiveStatus;
  text: string;
  tools: RemoteLiveToolItem[];
};

const INITIAL_STREAM_STATE: RemoteLiveStreamState = {
  activeModelId: null,
  activeReasoningLevel: null,
  artifacts: [],
  error: null,
  pendingApprovals: [],
  pendingForms: [],
  reasoning: "",
  reconnectAttempt: 0,
  shells: [],
  status: "idle",
  text: "",
  tools: [],
};

const MAX_RECONNECT_ATTEMPTS = 5;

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

  return {
    activeModelId:
      typeof snapshot.modelId === "string"
        ? snapshot.modelId
        : prev.activeModelId,
    activeReasoningLevel:
      typeof snapshot.reasoningLevel === "string"
        ? snapshot.reasoningLevel
        : prev.activeReasoningLevel,
    artifacts: artifacts ?? prev.artifacts,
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
    text:
      typeof snapshot.assistantText === "string"
        ? snapshot.assistantText
        : prev.text,
    tools: Array.isArray(snapshot.tools)
      ? (snapshot.tools as RemoteLiveToolItem[])
      : prev.tools,
  };
}

/**
 * Gère la connexion SSE résiliente vers un run distant sur appareil CLI :
 * - hydratation automatique du run actif au chargement d'une conversation ;
 * - réception en direct du raisonnement, des outils/sorties, des commandes
 *   shell, des approbations, des formulaires interactifs et de la réponse ;
 * - rotation transparente avant expiration de fenêtre et reconnexion
 *   automatique avec backoff exponentiel + `Last-Event-ID`.
 */
export function useRemoteRunStream({
  chatId,
  enabled,
  onDiscoveredRunId,
  onModelSynced,
  onTurnSettled,
  runId,
}: {
  chatId: string | null;
  enabled: boolean;
  onDiscoveredRunId?: (discoveredRunId: string) => void;
  onModelSynced?: (modelId: string, reasoningLevel?: string | null) => void;
  onTurnSettled?: () => void;
  runId: string | null;
}) {
  const [streamState, setStreamState] =
    useState<RemoteLiveStreamState>(INITIAL_STREAM_STATE);
  const [reconnectEpoch, setReconnectEpoch] = useState(0);
  const lastEventIdRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const settledRef = useRef<boolean>(false);

  const onDiscoveredRunIdRef = useRef(onDiscoveredRunId);
  onDiscoveredRunIdRef.current = onDiscoveredRunId;
  const onModelSyncedRef = useRef(onModelSynced);
  onModelSyncedRef.current = onModelSynced;
  const onTurnSettledRef = useRef(onTurnSettled);
  onTurnSettledRef.current = onTurnSettled;

  const resetStream = useCallback(() => {
    lastEventIdRef.current = 0;
    reconnectAttemptRef.current = 0;
    settledRef.current = false;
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
      // Échec transitoire : le flux SSE ou une nouvelle tentative prendra le relais.
    }
  }, [chatId, enabled, runId]);

  // À l'ouverture d'une conversation existante sans `runId` en mémoire,
  // interroger l'appareil pour raccrocher le run actif ou récent + artefacts.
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
          setStreamState((prev) =>
            mapSnapshotToState(data.run!, prev, data.artifacts)
          );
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
    settledRef.current = false;
    setReconnectEpoch((n) => n + 1);
  }, []);

  // Abonnement SSE avec rotation transparente et reconnexion backoff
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
      settledRef.current = false;
      setStreamState((prev) => ({
        ...prev,
        error: isReconnect ? prev.error : null,
        reconnectAttempt: reconnectAttemptRef.current,
        status: isReconnect ? "reconnecting" : "connecting",
      }));

      const params = new URLSearchParams({ chatId });
      if (lastEventIdRef.current > 0) {
        params.set("lastEventId", String(lastEventIdRef.current));
      }
      const source = new EventSource(
        `/api/code/remote/runs/${encodeURIComponent(runId)}/stream?${params.toString()}`
      );
      activeSource = source;

      const trackId = (ev: Event) => {
        const msgEv = ev as MessageEvent;
        const parsedId = Number.parseInt(msgEv.lastEventId || "", 10);
        if (Number.isFinite(parsedId) && parsedId > lastEventIdRef.current) {
          lastEventIdRef.current = parsedId;
        }
      };

      const scheduleReconnect = (delayMs: number, countAttempt: boolean) => {
        if (closed || settledRef.current) return;
        source.close();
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
        setStreamState((prev) => ({
          ...prev,
          reconnectAttempt: reconnectAttemptRef.current,
          status: "reconnecting",
        }));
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
        setStreamState((prev) => mapSnapshotToState(payload, prev));
        if (typeof payload.modelId === "string" && payload.modelId) {
          onModelSyncedRef.current?.(
            payload.modelId,
            typeof payload.reasoningLevel === "string"
              ? payload.reasoningLevel
              : null
          );
        }
      });

      source.addEventListener("run_started", (ev) => {
        trackId(ev);
        reconnectAttemptRef.current = 0;
        settledRef.current = false;
        const payload = parseJsonObject((ev as MessageEvent).data);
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
        const reasoningLevel =
          typeof payload.reasoningLevel === "string"
            ? payload.reasoningLevel
            : null;
        setStreamState((prev) => ({
          ...prev,
          activeModelId: modelId ?? prev.activeModelId,
          activeReasoningLevel: reasoningLevel ?? prev.activeReasoningLevel,
        }));
        if (modelId) {
          onModelSyncedRef.current?.(modelId, reasoningLevel);
        }
      });

      source.addEventListener("step_update", (ev) => {
        trackId(ev);
        const payload = parseJsonObject((ev as MessageEvent).data);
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
        settledRef.current = true;
        setStreamState((prev) => ({
          ...prev,
          pendingApprovals: [],
          pendingForms: [],
          reconnectAttempt: 0,
          status: "completed",
        }));
        onTurnSettledRef.current?.();
        void refreshSnapshot();
      });

      source.addEventListener("run_stopped", (ev) => {
        trackId(ev);
        settledRef.current = true;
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
        settledRef.current = true;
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
        // Reconnexion immédiate et transparente avant la limite de durée SSE.
        scheduleReconnect(250, false);
      });

      source.addEventListener("device_disconnected", () => {
        const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
        scheduleReconnect(delay, true);
      });

      source.onerror = () => {
        if (settledRef.current || closed) {
          source.close();
          return;
        }
        const delay = Math.min(16_000, 1000 * 2 ** reconnectAttemptRef.current);
        scheduleReconnect(delay, true);
      };
    };

    openStream(false);

    return () => {
      closed = true;
      clearTimer();
      activeSource?.close();
    };
  }, [chatId, enabled, reconnectEpoch, refreshSnapshot, runId]);

  const prepareNewTurn = useCallback(() => {
    settledRef.current = false;
    setStreamState((prev) => ({
      ...prev,
      error: null,
      reasoning: "",
      status: "running",
      text: "",
    }));
  }, []);

  return {
    prepareNewTurn,
    reconnect,
    refreshSnapshot,
    resetStream,
    streamState,
  };
}

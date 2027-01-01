"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shouldReopenRemoteStream } from "@/lib/agent/remote-stream-adapter";
import { bindRemoteRunStreamListeners } from "./remote-run-stream/bind-events";
import { mapSnapshotToState } from "./remote-run-stream/mappers";
import {
  INITIAL_STREAM_STATE,
  MAX_RECONNECT_ATTEMPTS,
  type RemoteLiveStatus,
  type RemoteLiveStreamState,
  type RemoteSyncedArtifact,
} from "./remote-run-stream/types";

export type {
  RemoteFormField,
  RemoteFormFieldOption,
  RemoteLiveApprovalItem,
  RemoteLiveFormItem,
  RemoteLiveShellItem,
  RemoteLiveStatus,
  RemoteLiveStreamState,
  RemoteLiveToolItem,
  RemoteLiveUsage,
  RemoteSyncedArtifact,
} from "./remote-run-stream/types";

/**
 * Gère la connexion SSE résiliente et bidirectionnelle vers un run distant sur
 * appareil CLI : hydratation initiale, rotation transparente à 52 s, pause
 * quand l'onglet est caché et synchronisation modèle / réflexion / mode.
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
  const prevStreamIdentityRef = useRef<{
    chatId: string | null;
    runId: string | null;
  }>({ chatId: null, runId: null });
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

  useEffect(() => {
    const prevIdentity = prevStreamIdentityRef.current;
    const chatChanged =
      prevIdentity.chatId !== null && prevIdentity.chatId !== chatId;
    const runChanged =
      prevIdentity.runId !== null && prevIdentity.runId !== runId;
    if (chatChanged || runChanged) {
      lastEventIdRef.current = 0;
      streamEpochRef.current = null;
      reconnectAttemptRef.current = 0;
    }
    prevStreamIdentityRef.current = { chatId, runId };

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

      bindRemoteRunStreamListeners({
        isClosed: () => {
          if (closed) {
            streamAliveRef.current = false;
          }
          return closed;
        },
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
      });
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
        hasCheckpoint: false,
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

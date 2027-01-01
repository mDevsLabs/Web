"use client";

import { useRouter } from "next/navigation";
import { type MutableRefObject, useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import type { AgentRequestOptions } from "@/hooks/use-agent-chat";
import { useRemoteRunStream } from "@/hooks/use-remote-run-stream";
import {
  isReasoningLevel,
  type ReasoningLevel,
} from "@/lib/ai/registry/reasoning";
import {
  deriveInitialChatTitle,
  upsertChatInHistoryCache,
} from "@/lib/chat/optimistic-history";
import { apiEndpoints, pagePath } from "@/lib/client/api-endpoints";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import type { RemoteRunState } from "./adapters";

/**
 * Regroupe la synchronisation du flux distant, l'envoi de commandes/tours vers
 * un appareil local et les changements de modèle/mode sur un run distant.
 */
export function useRemoteSessionActions({
  chatId,
  currentModelId,
  defaultReasoningLevel,
  executionTarget,
  isNewChat,
  mode,
  optionsReasoningLevel,
  resolveEffortForModel,
  setCurrentModelId,
  setMessagesRef,
  setMode,
  setOptionsRef,
}: {
  chatId: string;
  currentModelId: string;
  defaultReasoningLevel: ReasoningLevel;
  executionTarget: SelectedExecutionTarget;
  isNewChat: boolean;
  mode: "agent" | "plan";
  optionsReasoningLevel: ReasoningLevel | null | undefined;
  resolveEffortForModel: (
    targetModelId: string,
    preferred?: ReasoningLevel | string | null
  ) => ReasoningLevel | null;
  setCurrentModelId: (modelId: string) => void;
  setMessagesRef: MutableRefObject<
    ((updater: (prev: ChatMessage[]) => ChatMessage[]) => void) | null
  >;
  setMode: (nextMode: "agent" | "plan") => void;
  setOptionsRef: MutableRefObject<
    | ((updater: (prev: AgentRequestOptions) => AgentRequestOptions) => void)
    | null
  >;
}) {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const [remoteRunState, setRemoteRunState] = useState<RemoteRunState | null>(
    null
  );
  const pendingCreatedRemoteChatIdRef = useRef<string | null>(null);

  const effectiveRemoteChatId =
    remoteRunState?.chatId || (isNewChat ? null : chatId);

  const refreshRemoteMessagesFromDb = useCallback(async () => {
    if (!effectiveRemoteChatId) return;
    try {
      const res = await fetch(
        apiEndpoints.messagesForChat(effectiveRemoteChatId),
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const payload = (await res.json()) as { messages?: ChatMessage[] };
      if (Array.isArray(payload.messages) && payload.messages.length > 0) {
        setMessagesRef.current?.(() => payload.messages ?? []);
      }
      void globalMutate(["agent/messages", effectiveRemoteChatId]);
      void globalMutate(unstable_serialize(getChatHistoryPaginationKey));
    } catch {
      // Ignorer erreur transitoire de rafraîchissement.
    }
  }, [effectiveRemoteChatId, globalMutate, setMessagesRef]);

  const {
    applySyncedConfig: applyRemoteSyncedConfig,
    prepareNewTurn: prepareRemoteNewTurn,
    reconnect: reconnectRemoteStream,
    resetStream: resetRemoteStream,
    streamState: remoteLiveStream,
  } = useRemoteRunStream({
    chatId: effectiveRemoteChatId,
    enabled:
      executionTarget.kind === "device" && Boolean(effectiveRemoteChatId),
    onCliUserMessage: ({ id, text }) => {
      setMessagesRef.current?.((prev) => {
        if (prev.some((m) => m.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            parts: [{ text, type: "text" }],
            role: "user",
          },
        ];
      });
    },
    onDiscoveredRunId: (discoveredRunId) => {
      setRemoteRunState((prev) =>
        prev?.runId === discoveredRunId
          ? prev
          : {
              chatId: effectiveRemoteChatId ?? chatId,
              parallelSameFolderWarning: prev?.parallelSameFolderWarning,
              runId: discoveredRunId,
              submitting: false,
            }
      );
    },
    onModeSynced: (syncedMode) => {
      if (syncedMode !== mode) {
        setMode(syncedMode);
      }
    },
    onModelSynced: (syncedModelId, syncedReasoningLevel) => {
      if (syncedModelId && syncedModelId !== currentModelId) {
        setCurrentModelId(syncedModelId);
      }
      if (syncedReasoningLevel !== undefined) {
        const nextLevel =
          syncedReasoningLevel && isReasoningLevel(syncedReasoningLevel)
            ? syncedReasoningLevel
            : null;
        setOptionsRef.current?.((current) =>
          current.reasoningLevel === nextLevel
            ? current
            : { ...current, reasoningLevel: nextLevel }
        );
      }
    },
    onTurnSettled: () => {
      void refreshRemoteMessagesFromDb();
      setTimeout(() => {
        void refreshRemoteMessagesFromDb();
      }, 900);
    },
    runId: remoteRunState?.runId ?? null,
  });

  const syncRemoteModelAndEffort = useCallback(
    async (nextModelId: string, nextReasoningLevel?: ReasoningLevel | null) => {
      const resolvedEffort = resolveEffortForModel(
        nextModelId,
        nextReasoningLevel ?? optionsReasoningLevel ?? defaultReasoningLevel
      );
      applyRemoteSyncedConfig({
        modelId: nextModelId,
        reasoningLevel: resolvedEffort,
      });
      if (
        executionTarget.kind !== "device" ||
        !remoteRunState?.runId ||
        !effectiveRemoteChatId
      ) {
        return;
      }
      try {
        const res = await fetch(
          `/api/code/remote/runs/${encodeURIComponent(remoteRunState.runId)}/action`,
          {
            body: JSON.stringify({
              action: {
                modelId: nextModelId,
                reasoningLevel: resolvedEffort,
                type: "switch_model",
              },
              chatId: effectiveRemoteChatId,
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const payload = (await res.json().catch(() => ({}))) as {
          data?: { modelId?: string | null; reasoningLevel?: string | null };
          message?: string;
        };
        if (!res.ok) {
          toast.error(
            payload.message ?? "Impossible de synchroniser le modèle."
          );
          return;
        }
        applyRemoteSyncedConfig({
          modelId: payload.data?.modelId ?? nextModelId,
          reasoningLevel:
            payload.data?.reasoningLevel === undefined
              ? resolvedEffort
              : payload.data.reasoningLevel,
        });
      } catch {
        // Repli silencieux : le prochain envoi transmettra la configuration choisie.
      }
    },
    [
      applyRemoteSyncedConfig,
      defaultReasoningLevel,
      effectiveRemoteChatId,
      executionTarget.kind,
      optionsReasoningLevel,
      remoteRunState?.runId,
      resolveEffortForModel,
    ]
  );

  const handleSwitchRemoteMode = useCallback(
    async (nextMode: "agent" | "plan") => {
      setMode(nextMode);
      if (executionTarget.kind !== "device" || !effectiveRemoteChatId) {
        return;
      }
      applyRemoteSyncedConfig({ mode: nextMode });
      // Hors run actif (conversation rechargée ou au repos), persister
      // directement `Chat.mode` en base pour que le choix survive au refresh.
      if (!remoteRunState?.runId) {
        try {
          const res = await fetch(
            apiEndpoints.chatById(effectiveRemoteChatId),
            {
              body: JSON.stringify({ mode: nextMode }),
              headers: { "Content-Type": "application/json" },
              method: "PATCH",
            }
          );
          if (!res.ok) {
            const payload = (await res.json().catch(() => ({}))) as {
              message?: string;
            };
            toast.error(
              payload.message ??
                "Impossible d'enregistrer le changement de mode."
            );
            return;
          }
          toast.success(
            nextMode === "plan"
              ? "Mode Plan (lecture seule) activé pour la session appareil."
              : "Mode Agent activé pour la session appareil."
          );
        } catch {
          toast.error("Erreur réseau lors de l'enregistrement du mode.");
        }
        return;
      }
      try {
        const res = await fetch(
          `/api/code/remote/runs/${encodeURIComponent(remoteRunState.runId)}/action`,
          {
            body: JSON.stringify({
              action: { mode: nextMode, type: "switch_mode" },
              chatId: effectiveRemoteChatId,
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const payload = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        if (!res.ok) {
          toast.error(
            payload.message ?? "Impossible de changer de mode sur l'appareil."
          );
          return;
        }
        toast.success(
          payload.message ??
            (nextMode === "plan"
              ? "Mode Plan (lecture seule) activé sur l'appareil."
              : "Mode Agent activé sur l'appareil.")
        );
      } catch {
        toast.error("Erreur réseau lors du changement de mode sur l'appareil.");
      }
    },
    [
      applyRemoteSyncedConfig,
      effectiveRemoteChatId,
      executionTarget.kind,
      remoteRunState?.runId,
      setMode,
    ]
  );

  const sendRemoteCommandOrPrompt = useCallback(
    async (params: {
      command?: { name: string; text: string };
      prompt: string;
      reasoningLevel?: string | null;
      skipPersistUserMessage?: boolean;
    }) => {
      if (executionTarget.kind !== "device") return;
      const allowedEffort = resolveEffortForModel(
        currentModelId,
        params.reasoningLevel ?? optionsReasoningLevel ?? defaultReasoningLevel
      );

      const displayPrompt =
        params.prompt.trim() ||
        (params.command
          ? `/${params.command.name}${params.command.text ? ` ${params.command.text}` : ""}`
          : "");
      const optimisticMsgId = generateUUID();

      setRemoteRunState((prev) => ({
        chatId: prev?.chatId || (isNewChat ? "" : chatId),
        parallelSameFolderWarning: prev?.parallelSameFolderWarning,
        runId: prev?.runId ?? null,
        submitting: true,
      }));

      let createdNewConversation = false;
      let createdTitle = "";

      try {
        let targetChatId = remoteRunState?.chatId || (isNewChat ? "" : chatId);
        if (!targetChatId) {
          const initialTitle = deriveInitialChatTitle(
            displayPrompt,
            "Session appareil"
          );
          const createRes = await fetch("/api/code/conversations", {
            body: JSON.stringify({
              executionDeviceId: executionTarget.deviceId,
              executionDirectory: executionTarget.directory,
              executionRootId: executionTarget.rootId ?? null,
              executionTarget: "device",
              mode,
              title: initialTitle,
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          });
          const created = (await createRes.json().catch(() => ({}))) as {
            conversation?: { id?: string; title?: string };
            message?: string;
          };
          if (!createRes.ok || !created.conversation?.id) {
            toast.error(
              created.message ??
                "Impossible de créer la conversation sur cet appareil."
            );
            setRemoteRunState(null);
            return;
          }
          targetChatId = created.conversation.id;
          createdNewConversation = true;
          createdTitle = created.conversation.title ?? initialTitle;
        }

        if (displayPrompt && !params.skipPersistUserMessage) {
          setMessagesRef.current?.((prev) => [
            ...prev,
            {
              id: optimisticMsgId,
              parts: [{ text: displayPrompt, type: "text" }],
              role: "user",
            },
          ]);
        }

        const existingRunId = remoteRunState?.runId;
        if (existingRunId && !createdNewConversation) {
          prepareRemoteNewTurn();
          const followUpRes = await fetch(
            `/api/code/remote/runs/${encodeURIComponent(existingRunId)}/action`,
            {
              body: JSON.stringify({
                action: params.command
                  ? {
                      modelId: currentModelId,
                      name: params.command.name,
                      reasoningLevel: allowedEffort,
                      text: params.command.text,
                      type: "command",
                    }
                  : {
                      modelId: currentModelId,
                      reasoningLevel: allowedEffort,
                      text: params.prompt.trim(),
                      type: "message",
                    },
                chatId: targetChatId,
                ...(params.skipPersistUserMessage
                  ? { skipPersistUserMessage: true }
                  : {}),
              }),
              headers: { "Content-Type": "application/json" },
              method: "POST",
            }
          );
          if (followUpRes.ok) {
            const followUpData = (await followUpRes
              .json()
              .catch(() => ({}))) as {
              data?: {
                modelId?: string | null;
                reasoningLevel?: string | null;
                turnId?: string | null;
              };
              userMessage?: { id?: string };
            };
            if (
              followUpData.userMessage?.id &&
              !params.skipPersistUserMessage
            ) {
              const persistedId = followUpData.userMessage.id;
              setMessagesRef.current?.((prev) =>
                prev.map((m) =>
                  m.id === optimisticMsgId ? { ...m, id: persistedId } : m
                )
              );
            }
            applyRemoteSyncedConfig({
              modelId: followUpData.data?.modelId ?? currentModelId,
              reasoningLevel:
                followUpData.data?.reasoningLevel === undefined
                  ? allowedEffort
                  : followUpData.data.reasoningLevel,
              turnId: followUpData.data?.turnId ?? undefined,
            });
            setRemoteRunState((prev) =>
              prev ? { ...prev, submitting: false } : null
            );
            return;
          }
          // Si le run précédent a expiré côté appareil, on relance un run propre sur la même session.
        }

        const runRes = await fetch("/api/code/remote/runs", {
          body: JSON.stringify({
            chatId: targetChatId,
            ...(params.command ? { command: params.command } : {}),
            modelId: currentModelId,
            prompt: params.prompt.trim(),
            reasoningLevel: allowedEffort,
            ...(params.skipPersistUserMessage
              ? { skipPersistUserMessage: true }
              : {}),
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const runData = (await runRes.json().catch(() => ({}))) as {
          message?: string;
          modelId?: string | null;
          parallelSameFolderWarning?: boolean;
          reasoningLevel?: string | null;
          runId?: string;
          userMessage?: { id?: string };
        };
        if (!runRes.ok) {
          if (!params.skipPersistUserMessage) {
            setMessagesRef.current?.((prev) =>
              prev.filter((m) => m.id !== optimisticMsgId)
            );
          }
          if (createdNewConversation && targetChatId) {
            // Évite de laisser une conversation vide orpheline dans l'historique
            // lorsque le démarrage du run distant échoue (ex. tunnel indisponible).
            void fetch(apiEndpoints.chatById(targetChatId), {
              method: "DELETE",
            })
              .then(() => {
                void globalMutate(
                  unstable_serialize(getChatHistoryPaginationKey)
                );
              })
              .catch(() => undefined);
          }
          toast.error(
            runData.message ??
              "Impossible de démarrer l'exécution sur cet appareil."
          );
          setRemoteRunState(
            createdNewConversation
              ? null
              : {
                  chatId: targetChatId,
                  runId: null,
                  submitting: false,
                }
          );
          return;
        }
        if (runData.userMessage?.id && !params.skipPersistUserMessage) {
          const persistedId = runData.userMessage.id;
          setMessagesRef.current?.((prev) =>
            prev.map((m) =>
              m.id === optimisticMsgId ? { ...m, id: persistedId } : m
            )
          );
        }
        applyRemoteSyncedConfig({
          modelId: runData.modelId ?? currentModelId,
          reasoningLevel:
            runData.reasoningLevel === undefined
              ? allowedEffort
              : runData.reasoningLevel,
        });
        setRemoteRunState({
          chatId: targetChatId,
          parallelSameFolderWarning: Boolean(runData.parallelSameFolderWarning),
          runId: runData.runId ?? null,
          submitting: false,
        });

        // Navigation APRÈS persistance confirmée du message utilisateur et du
        // run distant : évite que l'hydratation SWR `/api/messages` n'écrase
        // le premier message avec un tableau vide pendant le changement d'URL.
        if (createdNewConversation) {
          pendingCreatedRemoteChatIdRef.current = targetChatId;
          upsertChatInHistoryCache(globalMutate, {
            executionDeviceId: executionTarget.deviceId,
            executionDirectory: executionTarget.directory,
            executionTarget: "device",
            id: targetChatId,
            mode,
            title: createdTitle,
          });
          void globalMutate(unstable_serialize(getChatHistoryPaginationKey));
          router.push(pagePath(`/chat/${targetChatId}`));
        }
      } catch {
        if (!params.skipPersistUserMessage) {
          setMessagesRef.current?.((prev) =>
            prev.filter((m) => m.id !== optimisticMsgId)
          );
        }
        toast.error("Erreur réseau lors de l'envoi vers l'appareil.");
        setRemoteRunState((prev) =>
          prev ? { ...prev, submitting: false } : null
        );
      }
    },
    [
      applyRemoteSyncedConfig,
      chatId,
      currentModelId,
      defaultReasoningLevel,
      executionTarget,
      globalMutate,
      isNewChat,
      mode,
      optionsReasoningLevel,
      prepareRemoteNewTurn,
      remoteRunState?.chatId,
      remoteRunState?.runId,
      resolveEffortForModel,
      router,
      setMessagesRef,
    ]
  );

  const isRemoteRunning =
    executionTarget.kind === "device" &&
    (Boolean(remoteRunState?.submitting) ||
      remoteLiveStream.status === "running" ||
      remoteLiveStream.status === "connecting");

  return {
    effectiveRemoteChatId,
    handleSwitchRemoteMode,
    isRemoteRunning,
    pendingCreatedRemoteChatIdRef,
    reconnectRemoteStream,
    remoteLiveStream,
    remoteRunState,
    resetRemoteStream,
    sendRemoteCommandOrPrompt,
    setRemoteRunState,
    syncRemoteModelAndEffort,
  };
}

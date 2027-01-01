"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { usePathname } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useDataStream } from "@/components/chat/data-stream-provider";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { useAutoResume } from "@/hooks/use-auto-resume";
import { useSharedDraft } from "@/hooks/use-shared-draft";
import { formatUserFacingAiError } from "@/lib/ai/server-error-message";
import { getChatHistoryPaginationKey } from "@/lib/chat/history-pagination";
import {
  clearInFlightChat,
  markInFlightChat,
  useIsInFlightChat,
} from "@/lib/chat/in-flight";
import {
  deriveInitialChatTitle,
  upsertChatInHistoryCache,
} from "@/lib/chat/optimistic-history";
import { isGhostExcludedChatTool } from "@/lib/chat/tool-policy";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import type { Vote } from "@/lib/db/schema";
import type { ChatMessage } from "@/lib/types";
import { fetcher, fetchWithErrorHandlers, generateUUID } from "@/lib/utils";
import {
  shouldAutoContinueChat,
  stripEmptyTrailingAssistant,
} from "./active-chat/transport-helpers";
import { useActiveChatPrefs } from "./active-chat/use-active-chat-prefs";
import {
  type ActiveChatContextValue,
  extractChatId,
} from "./use-active-chat-types";

export type {
  ActiveChatContextValue,
  PendingProject,
} from "./use-active-chat-types";

const ActiveChatContext = createContext<ActiveChatContextValue | null>(null);

export function ActiveChatProvider({
  children,
  initialModelId,
  initialAgentId,
}: {
  children: ReactNode;
  initialModelId?: string;
  initialAgentId?: string;
}) {
  const pathname = usePathname();
  const { setDataStream, setWaitingStatus } = useDataStream();
  const { mutate } = useSWRConfig();

  const getAiErrorMessage = useCallback(
    (error: unknown) => formatUserFacingAiError(error),
    []
  );

  const [input, setInput] = useState("");
  const [showCreditCardAlert, setShowCreditCardAlert] = useState(false);
  const [chatError, setChatError] = useState<{
    code?: string;
    isQuotaOrLimit: boolean;
    message: string;
  } | null>(null);
  const clearChatError = useCallback(() => setChatError(null), []);
  const { consumePreserveRequest } = useSharedDraft();

  const prefs = useActiveChatPrefs({
    initialAgentId,
    initialModelId,
    setInput,
  });

  const chatIdFromUrl = extractChatId(pathname);
  const isNewChat = !chatIdFromUrl;
  const newChatIdRef = useRef(generateUUID());
  const prevPathnameRef = useRef(pathname);

  if (isNewChat && prevPathnameRef.current !== pathname) {
    newChatIdRef.current = generateUUID();
  }
  prevPathnameRef.current = pathname;

  const chatId = chatIdFromUrl ?? newChatIdRef.current;
  const isInFlight = useIsInFlightChat(chatId);

  const {
    data: chatData,
    isLoading,
    mutate: mutateChat,
  } = useSWR(
    isNewChat || isInFlight ? null : apiEndpoints.messagesForChat(chatId),
    fetcher,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) =>
        (error as { status?: number } | undefined)?.status !== 404,
    }
  );

  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  const awaitingResetChatIdRef = useRef<string | null>(null);
  const pendingTruncationRef = useRef<{
    chatId: string;
    removed: ChatMessage[];
    targetMessageId: string;
  } | null>(null);

  const initialMessages: ChatMessage[] = isNewChat
    ? []
    : (chatData?.messages ?? []);
  const visibility: VisibilityType = isNewChat
    ? prefs.defaultVisibility
    : (chatData?.visibility ?? prefs.defaultVisibility);

  const {
    messages,
    setMessages,
    sendMessage: rawSendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
    addToolApprovalResponse,
    addToolOutput,
  } = useChat<ChatMessage>({
    generateId: generateUUID,
    id: chatId,
    messages: initialMessages,
    onData: (dataPart) => {
      if (dataPart.type === "data-waiting-status") {
        setWaitingStatus(dataPart.data);
        return;
      }
      setDataStream((ds) => (ds ? [...ds, dataPart] : []));
    },
    onError: (error) => {
      const awaitedId = awaitingResetChatIdRef.current;
      if (awaitedId !== null && chatId !== awaitedId) {
        return;
      }
      const pendingTruncation = pendingTruncationRef.current;
      if (pendingTruncation) {
        pendingTruncationRef.current = null;
        if (
          pendingTruncation.chatId === chatIdRef.current &&
          pendingTruncation.removed.length > 0
        ) {
          setMessages((current) => {
            const known = new Set(current.map((entry) => entry.id));
            const restored = pendingTruncation.removed.filter(
              (entry) => !known.has(entry.id)
            );
            return restored.length > 0 ? [...current, ...restored] : current;
          });
        }
      }
      setMessages(stripEmptyTrailingAssistant);
      if (error.message?.includes("AI Gateway requires a valid credit card")) {
        setShowCreditCardAlert(true);
      } else {
        const message = getAiErrorMessage(error);
        const errorRecord = error as unknown as {
          apiCode?: unknown;
          type?: unknown;
        };
        const rawCode =
          typeof errorRecord?.apiCode === "string"
            ? errorRecord.apiCode
            : typeof errorRecord?.type === "string"
              ? errorRecord.type
              : undefined;
        const isQuotaOrLimit =
          rawCode === "quota_exceeded" ||
          rawCode === "rate_limited" ||
          rawCode === "rate_limit" ||
          /quota|limite|trop de requêtes/i.test(message);
        setChatError({
          code: rawCode,
          isQuotaOrLimit,
          message,
        });
        toast.error(message);
      }
    },
    onFinish: () => {
      pendingTruncationRef.current = null;
      if (!prefs.isGhostModeRef.current) {
        mutate(unstable_serialize(getChatHistoryPaginationKey));
      }
    },
    sendAutomaticallyWhen: shouldAutoContinueChat,
    transport: new DefaultChatTransport({
      api: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chat`,
      fetch: fetchWithErrorHandlers,
      prepareSendMessagesRequest(request) {
        const lastMessage = request.messages.at(-1);
        const isToolApprovalContinuation =
          lastMessage?.role !== "user" ||
          request.messages.some((msg) =>
            msg.parts?.some((part) => {
              const { state } = part as { state?: string };
              return (
                state === "approval-responded" ||
                state === "output-denied" ||
                state === "output-available"
              );
            })
          );

        const projectIdToSend = isToolApprovalContinuation
          ? null
          : prefs.pendingProjectIdRef.current;

        const toolsToSend = isToolApprovalContinuation
          ? []
          : prefs.isGhostModeRef.current
            ? prefs.pendingToolsRef.current.filter(
                (tool) => !isGhostExcludedChatTool(tool)
              )
            : [...prefs.pendingToolsRef.current];
        if (
          !isToolApprovalContinuation &&
          prefs.pendingToolsRef.current.length > 0
        ) {
          setTimeout(() => prefs.clearPendingTools(), 0);
        }

        const skillParamsToSend = isToolApprovalContinuation
          ? null
          : prefs.skillParamValuesRef.current;
        if (!isToolApprovalContinuation && skillParamsToSend) {
          setTimeout(() => prefs.clearSkillParamValues(), 0);
        }

        const pendingPromptToSend = isToolApprovalContinuation
          ? null
          : prefs.pendingCommandRef.current;
        if (!isToolApprovalContinuation && pendingPromptToSend) {
          setTimeout(() => prefs.clearPendingCommand(), 0);
        }

        let clientTimezone: string | undefined;
        try {
          clientTimezone =
            Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
        } catch {
          clientTimezone = undefined;
        }

        markInFlightChat(request.id);
        return {
          body: {
            id: request.id,
            ...(clientTimezone ? { clientTimezone } : {}),
            ...(isToolApprovalContinuation
              ? { messages: request.messages }
              : {
                  message: lastMessage,
                  ...(projectIdToSend ? { projectId: projectIdToSend } : {}),
                }),
            agentId: prefs.activeAgentIdRef.current,
            enabledTools: toolsToSend,
            ...(prefs.isGhostModeRef.current
              ? { ghostHistory: request.messages }
              : {}),
            isGhostMode: prefs.isGhostModeRef.current,
            pendingPrompt: pendingPromptToSend,
            selectedChatMode: prefs.currentModeIdRef.current,
            selectedChatModel: prefs.currentModelIdRef.current,
            selectedVisibilityType: visibility,
            skillId: prefs.activeSkillIdRef.current,
            skillParams: skillParamsToSend,
            ...(projectIdToSend && isToolApprovalContinuation
              ? { projectId: projectIdToSend }
              : {}),
            ...request.body,
          },
        };
      },
    }),
  });

  useEffect(() => {
    if (status === "submitted") {
      setChatError(null);
    }
    if (status === "submitted" || status === "ready" || status === "error") {
      setWaitingStatus(undefined);
    }
    if (status === "ready" || status === "error") {
      clearInFlightChat(chatId);
    }
  }, [chatId, status, setWaitingStatus]);

  const lastLoadedChatIdRef = useRef<string | null>(null);
  const [resetEpoch, setResetEpoch] = useState(0);

  const statusRef = useRef(status);
  statusRef.current = status;

  const stopGeneration = useCallback(async () => {
    const activeChatId = chatIdRef.current;
    const stopPromise = stop();
    const pendingTruncation = pendingTruncationRef.current;
    if (pendingTruncation && pendingTruncation.chatId === activeChatId) {
      pendingTruncationRef.current = null;
      if (pendingTruncation.removed.length > 0) {
        setMessages((current) => {
          const targetIdx = current.findIndex(
            (entry) => entry.id === pendingTruncation.targetMessageId
          );
          const base =
            targetIdx >= 0 ? current.slice(0, targetIdx + 1) : current;
          const known = new Set(base.map((entry) => entry.id));
          const restored = pendingTruncation.removed.filter(
            (entry) => !known.has(entry.id)
          );
          return restored.length > 0 ? [...base, ...restored] : base;
        });
      }
    }
    void fetch(apiEndpoints.chatStop(activeChatId), {
      method: "POST",
    }).catch(() => {});
    await stopPromise;
  }, [setMessages, stop]);

  const resetChat = useCallback(() => {
    const previousChatId = chatIdRef.current;
    const wasActive =
      statusRef.current === "submitted" || statusRef.current === "streaming";
    const newId = generateUUID();
    newChatIdRef.current = newId;
    lastLoadedChatIdRef.current = newId;
    pendingTruncationRef.current = null;
    setMessages([]);
    setInput("");
    prefs.setActiveSkill(null);
    prefs.setSkillParamValues(null);
    setWaitingStatus(undefined);
    setDataStream([]);
    awaitingResetChatIdRef.current = newId;
    stop();
    if (wasActive && previousChatId) {
      void fetch(apiEndpoints.chatStop(previousChatId), {
        method: "POST",
      }).catch(() => {});
    }
    setResetEpoch((epoch) => epoch + 1);
  }, [
    prefs.setActiveSkill,
    prefs.setSkillParamValues,
    setDataStream,
    setMessages,
    setWaitingStatus,
    stop,
  ]);

  useEffect(() => {
    if (chatId !== awaitingResetChatIdRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      awaitingResetChatIdRef.current = null;
    }, 200);
    return () => clearTimeout(timer);
  }, [chatId]);

  useEffect(() => {
    if (isNewChat) {
      if (lastLoadedChatIdRef.current !== chatId) {
        lastLoadedChatIdRef.current = chatId;
        setMessages([]);
        setInput("");
      }
      return;
    }
    if (
      chatData?.messages &&
      (chatData.chatId === chatId || !chatData.chatId) &&
      lastLoadedChatIdRef.current !== chatId
    ) {
      lastLoadedChatIdRef.current = chatId;
      setMessages(chatData.messages);
    }
  }, [chatId, isNewChat, chatData, setMessages]);

  const prevDraftChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevDraftChatIdRef.current === chatId) {
      return;
    }
    const previousChatId = prevDraftChatIdRef.current;
    prevDraftChatIdRef.current = chatId;
    if (previousChatId === null) {
      return;
    }
    if (consumePreserveRequest()) {
      return;
    }
    const timer = setTimeout(() => {
      setInput("");
    }, 0);
    return () => clearTimeout(timer);
  }, [chatId, consumePreserveRequest]);

  useEffect(() => {
    if (chatData && !isNewChat) {
      const cookieModel = document.cookie
        .split("; ")
        .find((row) => row.startsWith("chat-model="))
        ?.split("=")[1];
      if (cookieModel) {
        const decoded = decodeURIComponent(cookieModel);
        // BUG-29 : toujours mettre à jour l'état ET la ref lue par le transport.
        prefs.setCurrentModelId(decoded);
        prefs.currentModelIdRef.current = decoded;
      }
    }
  }, [chatData, isNewChat, prefs.currentModelIdRef, prefs.setCurrentModelId]);

  const sendMessage = useCallback<typeof rawSendMessage>(
    (messageArg, optionsArg) => {
      if (!prefs.isGhostModeRef.current && isNewChat && messageArg) {
        const parts =
          "parts" in messageArg && Array.isArray(messageArg.parts)
            ? messageArg.parts
            : [];
        const firstText = parts
          .filter(
            (p): p is { text: string; type: "text" } =>
              Boolean(p) &&
              typeof p === "object" &&
              (p as { type?: unknown }).type === "text" &&
              typeof (p as { text?: unknown }).text === "string"
          )
          .map((p) => p.text)
          .join(" ")
          .trim();
        const fallbackText =
          "text" in messageArg && typeof messageArg.text === "string"
            ? messageArg.text
            : "";
        upsertChatInHistoryCache(mutate, {
          id: chatIdRef.current,
          mode: "chat",
          projectId: prefs.pendingProjectRef.current?.id ?? null,
          title: deriveInitialChatTitle(firstText || fallbackText),
          visibility,
        });
      }
      return rawSendMessage(messageArg, optionsArg);
    },
    [
      isNewChat,
      mutate,
      prefs.isGhostModeRef,
      prefs.pendingProjectRef,
      rawSendMessage,
      visibility,
    ]
  );

  const hasAppendedQueryRef = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const query = params.get("query");
    if (query && !hasAppendedQueryRef.current) {
      hasAppendedQueryRef.current = true;
      markInFlightChat(chatId);
      window.history.replaceState(
        {},
        "",
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/chat/${chatId}`
      );
      sendMessage({
        parts: [{ text: query, type: "text" }],
        role: "user" as const,
      });
    }
  }, [sendMessage, chatId]);

  useAutoResume({
    autoResume: !isNewChat && !!chatData && !chatData.locked,
    initialMessages,
    resumeStream,
    setMessages,
  });

  const isReadonly = isNewChat ? false : (chatData?.isReadonly ?? false);
  const isLocked = !isNewChat && Boolean(chatData?.locked);
  const isSecure = !isNewChat && Boolean(chatData?.isSecure);
  const isOwner = isNewChat ? true : Boolean(chatData?.isOwner);
  const refreshChat = useCallback(() => {
    void mutateChat();
  }, [mutateChat]);

  const regenerateTruncated = useCallback(
    ({
      removedMessages,
      targetMessageId,
      variant,
    }: {
      removedMessages: ChatMessage[];
      targetMessageId: string;
      variant?: "default" | "shorter" | "longer";
    }) => {
      pendingTruncationRef.current = {
        chatId,
        removed: removedMessages,
        targetMessageId,
      };
      regenerate({
        body: {
          ...(variant && variant !== "default"
            ? { regenerateVariant: variant }
            : {}),
          truncateAfterMessageId: targetMessageId,
        },
      });
    },
    [chatId, regenerate]
  );

  const { data: votes } = useSWR<Vote[]>(
    !isReadonly && messages.length >= 2
      ? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/vote?chatId=${chatId}`
      : null,
    fetcher,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) =>
        (error as { status?: number } | undefined)?.status !== 404,
    }
  );

  const value = useMemo<ActiveChatContextValue>(
    () => ({
      activeAgent: prefs.activeAgent,
      activeSkill: prefs.activeSkill,
      addToolApprovalResponse,
      addToolOutput,
      chatError,
      chatId,
      clearActiveAgent: prefs.clearActiveAgent,
      clearActiveSkill: prefs.clearActiveSkill,
      clearChatError,
      clearPendingCommand: prefs.clearPendingCommand,
      clearPendingProject: prefs.clearPendingProject,
      clearPendingTools: prefs.clearPendingTools,
      clearSkillParamValues: prefs.clearSkillParamValues,
      currentModeId: prefs.currentModeId,
      currentModelId: prefs.currentModelId,
      input,
      isGhostMode: prefs.isGhostMode,
      isLoading: !isNewChat && isLoading,
      isLocked,
      isOwner,
      isReadonly,
      isSecure,
      messages,
      pendingCommand: prefs.pendingCommand,
      pendingProject: prefs.pendingProject,
      pendingTools: prefs.pendingTools,
      refreshChat,
      regenerate,
      regenerateTruncated,
      resetChat,
      resetEpoch,
      sendMessage,
      setActiveAgent: prefs.setActiveAgent,
      setActiveSkill: prefs.setActiveSkill,
      setCurrentModeId: prefs.handleModeChange,
      setCurrentModelId: prefs.handleModelChange,
      setInput,
      setIsGhostMode: prefs.setIsGhostMode,
      setMessages,
      setPendingCommand: prefs.setPendingCommand,
      setPendingProject: prefs.setPendingProject,
      setPendingTools: prefs.setPendingTools,
      setShowCreditCardAlert,
      setSkillParamValues: prefs.setSkillParamValues,
      showCreditCardAlert,
      skillParamValues: prefs.skillParamValues,
      status,
      stop: stopGeneration,
      toggleGhostMode: prefs.toggleGhostMode,
      togglePendingTool: prefs.togglePendingTool,
      visibilityType: visibility,
      votes,
    }),
    [
      addToolApprovalResponse,
      addToolOutput,
      chatError,
      chatId,
      clearChatError,
      input,
      isLoading,
      isLocked,
      isNewChat,
      isOwner,
      isReadonly,
      isSecure,
      messages,
      prefs,
      refreshChat,
      regenerate,
      regenerateTruncated,
      resetChat,
      resetEpoch,
      sendMessage,
      setMessages,
      showCreditCardAlert,
      status,
      stopGeneration,
      visibility,
      votes,
    ]
  );

  return (
    <ActiveChatContext.Provider value={value}>
      {children}
    </ActiveChatContext.Provider>
  );
}

export function useOptionalActiveChat() {
  return useContext(ActiveChatContext);
}

export function useActiveChat() {
  const context = useContext(ActiveChatContext);
  if (!context) {
    throw new Error("useActiveChat must be used within ActiveChatProvider");
  }
  return context;
}

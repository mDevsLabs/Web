"use client";

import { ArrowRightIcon, Loader2Icon } from "@mdevs/icons";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import type { AgentComposerSubmit } from "@/components/agent/agent-composer";
import { AgentRunErrorBoundary } from "@/components/agent/agent-run-error-boundary";
import { AgentRunTimeline } from "@/components/agent/agent-run-timeline";
import {
  AgentStreamProvider,
  useAgentStream,
} from "@/components/agent/agent-stream-provider";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { useModelCapabilities } from "@/components/chat/input/use-model-capabilities";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { useActiveChat } from "@/hooks/use-active-chat";
import type { AgentRunHistoryPayload } from "@/hooks/use-agent-chat";
import { type AgentRequestOptions, useAgentChat } from "@/hooks/use-agent-chat";
import { useAgentFlags } from "@/hooks/use-agent-flags";
import { useAgentMessageQueue } from "@/hooks/use-agent-message-queue";
import { extractChatIdFromPath, useAgentMode } from "@/hooks/use-agent-mode";
import { useAgentModels } from "@/hooks/use-agent-models";
import { useAgentSettings } from "@/hooks/use-agent-settings";
import { useComputerLive } from "@/hooks/use-computer-live";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import { type ProjectLite, useProjects } from "@/hooks/use-projects";
import { useSharedDraft } from "@/hooks/use-shared-draft";
import { useTier } from "@/hooks/use-tier";
import {
  AGENT_COMPOSER_ARIA_LABEL,
  PLAN_COMPOSER_ARIA_LABEL,
} from "@/lib/agent/channel";
import {
  buildLiveRemoteAssistantMessage,
  remoteStreamToAgentState,
} from "@/lib/agent/remote-stream-adapter";
import { shouldShowAgentHome } from "@/lib/agent/timeline-visibility";
import { ACTIVE_AGENT_RUN_STATUSES } from "@/lib/agent/types";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import {
  isReasoningLevel,
  normalizeReasoningLevel,
  type ReasoningLevel,
} from "@/lib/ai/registry/reasoning";
import { downloadChatAsMarkdown } from "@/lib/chat/export-markdown";
import { useIsInFlightChat } from "@/lib/chat/in-flight";
import { apiEndpoints, pagePath } from "@/lib/client/api-endpoints";
import type { MayComputerLiveStateDTO } from "@/lib/may/computer/constants";
import { normalizeTierKey } from "@/lib/plans/tier-limits";
import type { ChatMessage } from "@/lib/types";
import { fetcher } from "@/lib/utils";
import type { ChatRecordMeta, DeviceSummary } from "./shell/adapters";
import { AgentComposerSlot } from "./shell/agent-composer-slot";
import { AgentConversationMessages } from "./shell/agent-conversation-view";
import { AgentHomeSlot } from "./shell/agent-home-slot";
import { AgentShellHeader } from "./shell/agent-shell-header";
import { AgentSidePanels } from "./shell/agent-side-panels";
import {
  useAgentShellHydration,
  useAgentShellNavigationAndAutoRun,
} from "./shell/use-agent-shell-effects";
import { useRemoteSessionActions } from "./shell/use-remote-session-actions";

// Enveloppe de l'expérience Agent : le provider d'état de flux est monté ici,
// une seule fois, pour que le hook de conversation et la timeline partagent le
// même état.
export function AgentShell({
  mode = "agent",
  onBlockedAgentSelect,
}: {
  mode?: "agent" | "plan";
  onBlockedAgentSelect?: () => void;
} = {}) {
  return (
    <AgentStreamProvider>
      <AgentShellInner
        mode={mode}
        onBlockedAgentSelect={onBlockedAgentSelect}
      />
    </AgentStreamProvider>
  );
}

function AgentShellInner({
  mode,
  onBlockedAgentSelect,
}: {
  mode: "agent" | "plan";
  onBlockedAgentSelect?: () => void;
}) {
  const isPlanMode = mode === "plan";
  const pathname = usePathname();
  const router = useRouter();
  const isNewChat = !extractChatIdFromPath(pathname);
  const { setMode } = useAgentMode();
  const { isDesktop } = useIsDesktopApp();
  const { isFree: isSettingsFree, loaded: isSettingsTierLoaded } = useTier();
  const { requestPreserveDraft } = useSharedDraft();
  const [executingPlan, setExecutingPlan] = useState(false);
  const [vmPanelOpen, setVmPanelOpen] = useState(false);
  const [remoteDrawerOpen, setRemoteDrawerOpen] = useState(false);
  const vmPanelDismissedRef = useRef(false);
  const [vmLiveFromPanel, setVmLiveFromPanel] =
    useState<MayComputerLiveStateDTO | null>(null);
  const [executionTarget, setExecutionTarget] =
    useState<SelectedExecutionTarget>({ kind: "cloud" });
  const [project, setProject] = useState<ProjectLite | null>(null);
  const [resumeFromRunId, setResumeFromRunId] = useState<string | null>(null);
  const setMessagesRef = useRef<
    ((updater: (prev: ChatMessage[]) => ChatMessage[]) => void) | null
  >(null);
  const setOptionsRef = useRef<
    | ((updater: (prev: AgentRequestOptions) => AgentRequestOptions) => void)
    | null
  >(null);
  const hydratedRunIdRef = useRef<string | null>(null);
  const pauseQueueRef = useRef<(() => void) | null>(null);
  const clearQueueRef = useRef<(() => void) | null>(null);

  const {
    activeAgent,
    chatId,
    currentModelId,
    resetChat,
    resetEpoch,
    setCurrentModelId,
    visibilityType,
  } = useActiveChat();

  const [options, setOptions] = useState<AgentRequestOptions>({
    assistantId: activeAgent?.id ?? null,
    audioEnabled: false,
    enabledCategories: null,
    forceWeb: false,
    imageEnabled: false,
    mcpServerIds: [],
    memoryEnabled: false,
    projectId: null,
    reasoningLevel: null,
    skillId: null,
    skillParams: null,
    tasksEnabled: isPlanMode,
    toolMode: "auto",
  });

  const { flags, channelInfo, tier: flagsTier } = useAgentFlags();
  const { toggleSidebar } = useSidebar();
  const {
    capabilities: modelsCapabilities,
    catalogModelIds,
    isLoading: isLoadingModels,
    models,
  } = useAgentModels();
  const { currentCapabilities, currentEntry } =
    useModelCapabilities(currentModelId);
  const { reset, state } = useAgentStream();
  const { data: agentSettings } = useAgentSettings();
  const { data: userPrefs } = useSWR<{ reasoningLevel?: string | null }>(
    "/api/user/preferences",
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const defaultReasoningLevel = normalizeReasoningLevel(
    agentSettings?.settings.reasoningLevel ?? userPrefs?.reasoningLevel
  );

  const resolveEffortForModel = useCallback(
    (
      targetModelId: string,
      preferred?: ReasoningLevel | string | null
    ): ReasoningLevel | null => {
      const targetCaps =
        modelsCapabilities[targetModelId] ??
        (targetModelId === currentModelId ? currentCapabilities : undefined);
      const preferredLevel = isReasoningLevel(preferred)
        ? preferred
        : defaultReasoningLevel;
      if (!targetCaps) {
        return preferredLevel;
      }
      return resolveReasoningEffort({
        capabilities: targetCaps,
        preferred: preferredLevel,
      }).effort;
    },
    [
      currentCapabilities,
      currentModelId,
      defaultReasoningLevel,
      modelsCapabilities,
    ]
  );

  const remote = useRemoteSessionActions({
    chatId,
    currentModelId,
    defaultReasoningLevel,
    executionTarget,
    isNewChat,
    mode,
    optionsReasoningLevel: options.reasoningLevel,
    resolveEffortForModel,
    setCurrentModelId,
    setMessagesRef,
    setMode,
    setOptionsRef,
  });

  const { live: vmLiveHeader } = useComputerLive({
    apiBase: "/api/computer",
    chatId: isNewChat ? undefined : chatId,
    enabled: !isSettingsFree && isSettingsTierLoaded && !vmPanelOpen,
    panelOpen: false,
  });
  const vmLive = vmPanelOpen ? (vmLiveFromPanel ?? vmLiveHeader) : vmLiveHeader;

  const hasRunningComputerTool = useMemo(
    () =>
      state.tools.some(
        (tool) =>
          tool.status === "running" && tool.toolId.startsWith("computer")
      ),
    [state.tools]
  );

  useEffect(() => {
    if (
      hasRunningComputerTool &&
      !vmPanelDismissedRef.current &&
      !vmPanelOpen
    ) {
      setVmPanelOpen(true);
    }
  }, [hasRunningComputerTool, vmPanelOpen]);

  const openVmPanel = () => {
    vmPanelDismissedRef.current = false;
    setVmPanelOpen(true);
  };

  const closeVmPanel = () => {
    vmPanelDismissedRef.current = true;
    setVmPanelOpen(false);
  };

  const currentModelIsAgentCompatible = Boolean(
    currentEntry?.capabilities.tools &&
      currentEntry.agentCompatibility?.toolDefinitions &&
      currentEntry.agentCompatibility?.structuredToolCalls &&
      currentEntry.agentCompatibility?.continuationAfterToolResult
  );

  useEffect(() => {
    if (
      !isLoadingModels &&
      catalogModelIds.size > 0 &&
      !catalogModelIds.has(currentModelId) &&
      models.length > 0
    ) {
      setCurrentModelId(models[0].id);
    }
  }, [
    catalogModelIds,
    currentModelId,
    isLoadingModels,
    models,
    setCurrentModelId,
  ]);

  const isInFlight = useIsInFlightChat(chatId);

  const { data: chatRecord } = useSWR<ChatRecordMeta>(
    isNewChat || isInFlight ? null : apiEndpoints.chatById(chatId),
    fetcher,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) =>
        (error as { status?: number } | undefined)?.status !== 404,
    }
  );
  const { data: devicesListData } = useSWR<{ devices: DeviceSummary[] }>(
    executionTarget.kind === "device" ||
      chatRecord?.executionTarget === "device"
      ? "/api/code/devices"
      : null,
    fetcher,
    { dedupingInterval: 15_000, revalidateOnFocus: false }
  );
  const { projects: allProjects } = useProjects();

  const {
    addToolApprovalResponse,
    clearErrorMessage,
    errorMessage,
    isLoading,
    messages,
    regenerate,
    regenerateTruncated,
    sendTask,
    setMessages,
    status,
    stopRun,
    submitUserInputAnswer,
  } = useAgentChat({
    chatId,
    isNewChat,
    mode,
    modelId: currentModelId,
    onModelResolved: setCurrentModelId,
    visibility: visibilityType,
  });
  setMessagesRef.current = setMessages;
  setOptionsRef.current = setOptions;

  const runsHistoryKey = apiEndpoints.agentRunsForChat(chatId);
  const { data: history } = useSWR<AgentRunHistoryPayload>(
    isNewChat || isInFlight ? null : runsHistoryKey,
    fetcher,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) =>
        (error as { status?: number } | undefined)?.status !== 404,
    }
  );
  const suggestedActions = useMemo(() => {
    if (!history?.suggestedActions) {
      return [] as {
        id: string;
        label: string;
        payload: Record<string, unknown>;
      }[];
    }
    const runs = (history.runs ?? []) as { id: string }[];
    const lastRun = runs.at(-1);
    if (!lastRun) {
      return [];
    }
    return (
      history.suggestedActions[lastRun.id] ??
      ([] as { id: string; label: string; payload: Record<string, unknown> }[])
    );
  }, [history]);

  const isRunning = status === "streaming" || status === "submitted";
  const isHydrating = isLoading && !isRunning;

  useAgentShellHydration({
    activeAgentId: activeAgent?.id ?? null,
    allProjects,
    chatId,
    chatRecord,
    devices: devicesListData?.devices,
    history,
    hydratedRunIdRef,
    isNewChat,
    isPlanMode,
    isRunning,
    notifyBrowser: agentSettings?.settings.preferences.notifyBrowser,
    reset,
    setExecutionTarget,
    setOptions,
    setProject,
    showPlanPref: agentSettings?.settings.preferences.showPlan,
    state,
  });

  useAgentShellNavigationAndAutoRun({
    chatId,
    chatRecord,
    clearErrorMessage,
    clearQueueRef,
    currentModelId,
    defaultReasoningLevel,
    executionTargetKind: executionTarget.kind,
    hydratedRunIdRef,
    isHydrating,
    isNewChat,
    isPlanMode,
    isRunning,
    messages,
    optionsReasoningLevel: options.reasoningLevel,
    pendingCreatedRemoteChatIdRef: remote.pendingCreatedRemoteChatIdRef,
    regenerate,
    reset,
    resetEpoch,
    resetRemoteStream: remote.resetRemoteStream,
    sendRemoteCommandOrPrompt: remote.sendRemoteCommandOrPrompt,
    setExecutionTarget,
    setOptions,
    setRemoteRunState: remote.setRemoteRunState,
    setResumeFromRunId,
    stopRun,
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = `${messages.length}:${state.steps.length}`;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    if (scrollKey.length > 0) {
      element.scrollTop = element.scrollHeight;
    }
  }, [scrollKey]);

  const capabilities = useMemo(
    () => modelsCapabilities[currentModelId] ?? currentCapabilities,
    [currentCapabilities, currentModelId, modelsCapabilities]
  );

  const handleStopActiveRun = useCallback(async () => {
    pauseQueueRef.current?.();
    if (
      executionTarget.kind === "device" &&
      remote.remoteRunState?.runId &&
      remote.effectiveRemoteChatId
    ) {
      try {
        await fetch(
          `/api/code/remote/runs/${encodeURIComponent(remote.remoteRunState.runId)}/action`,
          {
            body: JSON.stringify({
              action: { type: "stop" },
              chatId: remote.effectiveRemoteChatId,
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
      } catch {
        // Ignoré si déjà terminé.
      }
      return;
    }
    await stopRun();
  }, [
    executionTarget.kind,
    remote.effectiveRemoteChatId,
    remote.remoteRunState?.runId,
    stopRun,
  ]);

  const handleOptionsChange = (patch: Partial<AgentRequestOptions>) => {
    setOptions((current) => ({
      ...current,
      ...patch,
      ...(isPlanMode
        ? {
            audioEnabled: false,
            imageEnabled: false,
            memoryEnabled: false,
            tasksEnabled: true,
          }
        : {}),
    }));
    if (
      executionTarget.kind === "device" &&
      patch.reasoningLevel !== undefined
    ) {
      void remote.syncRemoteModelAndEffort(
        currentModelId,
        patch.reasoningLevel ?? defaultReasoningLevel
      );
    }
  };

  const dispatchSubmitPayload = useCallback(
    (payload: AgentComposerSubmit) => {
      if (executionTarget.kind === "device") {
        if (payload.attachments.length > 0) {
          toast.info(
            "Les pièces jointes Web ne sont pas encore transférées sur l'appareil local : le texte est envoyé directement au dossier local."
          );
        }
        const trimmed = payload.text.trim();
        const slashMatch = /^\/([a-zA-Z0-9._-]+)(?:\s+([\s\S]*))?$/.exec(
          trimmed
        );
        void remote.sendRemoteCommandOrPrompt({
          ...(slashMatch
            ? {
                command: {
                  name: slashMatch[1],
                  text: (slashMatch[2] ?? "").trim(),
                },
              }
            : {}),
          prompt: trimmed,
          reasoningLevel: payload.options.reasoningLevel,
        });
        return;
      }

      const nextOptions: AgentRequestOptions = isPlanMode
        ? {
            ...payload.options,
            audioEnabled: false,
            imageEnabled: false,
            memoryEnabled: false,
            tasksEnabled: true,
          }
        : payload.options;
      setOptions(nextOptions);
      sendTask({
        attachments: payload.attachments,
        options: nextOptions,
        resumeFromRunId: resumeFromRunId ?? undefined,
        text: payload.text,
      });
      setResumeFromRunId(null);
    },
    [
      executionTarget.kind,
      isPlanMode,
      remote.sendRemoteCommandOrPrompt,
      resumeFromRunId,
      sendTask,
    ]
  );

  const isBusy = isRunning || remote.isRemoteRunning;
  const activeCloudRunId =
    executionTarget.kind === "cloud" &&
    state.run &&
    ACTIVE_AGENT_RUN_STATUSES.includes(state.run.status)
      ? state.run.runId
      : null;

  const messageQueue = useAgentMessageQueue({
    activeCloudRunId,
    hasError: Boolean(errorMessage || state.run?.status === "failed"),
    isBusy,
    mode,
    onDispatch: dispatchSubmitPayload,
  });
  pauseQueueRef.current = messageQueue.pause;
  clearQueueRef.current = messageQueue.clear;

  const handleSubmit = (payload: AgentComposerSubmit) => {
    if (isBusy) {
      messageQueue.enqueue(payload);
      return;
    }
    dispatchSubmitPayload(payload);
  };

  const handleExecutePlanInAgent = async () => {
    if (!isPlanMode || isNewChat || isRunning || executingPlan) {
      return;
    }
    setExecutingPlan(true);
    try {
      const res = await fetch(`/api/chats/${chatId}/execute-plan`, {
        body: JSON.stringify({
          runtime: isDesktop ? "local" : "cloud",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        if (payload?.code === "plan_required" && onBlockedAgentSelect) {
          onBlockedAgentSelect();
          return;
        }
        throw new Error(
          payload?.message ?? "Impossible de lancer l'exécution dans Agent."
        );
      }
      const data = (await res.json()) as { agentChatId: string };
      try {
        sessionStorage.setItem("mai.autoExecutePlanChatId", data.agentChatId);
      } catch {
        // Repli par query param si sessionStorage est indisponible.
      }
      setMode("agent");
      hydratedRunIdRef.current = null;
      reset();
      clearQueueRef.current?.();
      clearErrorMessage();
      setResumeFromRunId(null);
      toast.success("Exécution du plan lancée dans Agent.");
      router.push(pagePath(`/chat/${data.agentChatId}?autoRun=1`));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Impossible de basculer ce plan vers Agent."
      );
    } finally {
      setExecutingPlan(false);
    }
  };

  const handleRetryLastTurn = () => {
    if (executionTarget.kind === "device") {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === "user") {
          const text = (messages[i].parts ?? [])
            .filter(
              (p): p is { text: string; type: "text" } =>
                p.type === "text" && typeof p.text === "string"
            )
            .map((p) => p.text)
            .join("\n")
            .trim();
          if (text) {
            const slashMatch = /^\/([a-zA-Z0-9._-]+)(?:\s+([\s\S]*))?$/.exec(
              text
            );
            void remote.sendRemoteCommandOrPrompt({
              ...(slashMatch
                ? {
                    command: {
                      name: slashMatch[1],
                      text: (slashMatch[2] ?? "").trim(),
                    },
                  }
                : {}),
              prompt: text,
              skipPersistUserMessage: true,
            });
            return;
          }
        }
      }
      toast.error("Aucun message utilisateur à relancer.");
      return;
    }

    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "user") {
        const targetUserId = messages[i].id;
        const removedMessages = messages.slice(i + 1);
        setMessages((prev) => prev.slice(0, i + 1));
        regenerateTruncated({
          removedMessages,
          targetMessageId: targetUserId,
        });
        return;
      }
    }
    regenerate();
  };

  const hasRemoteSession =
    executionTarget.kind === "device" &&
    (!isNewChat || Boolean(remote.remoteRunState));
  const showHome = shouldShowAgentHome({
    hasRemoteSession,
    isHydrating,
    messageCount: messages.length,
    stepCount: state.steps.length,
  });

  const canShowExecutePlanButton =
    isPlanMode &&
    !isNewChat &&
    !isRunning &&
    messages.some((message) => message.role === "assistant");

  const executePlanButton = canShowExecutePlanButton ? (
    <div className="flex justify-end">
      <Button
        disabled={executingPlan}
        onClick={handleExecutePlanInAgent}
        size="sm"
        type="button"
      >
        {executingPlan ? (
          <>
            <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
            Lancement dans Agent…
          </>
        ) : (
          <>
            Exécuter ce plan dans Agent
            <ArrowRightIcon className="ml-1.5 size-3.5" />
          </>
        )}
      </Button>
    </div>
  ) : null;

  const showModelCompatibilityWarning = Boolean(
    currentEntry && !currentModelIsAgentCompatible
  );

  const slashSideEffects = useMemo(
    () => ({
      exportMarkdown: () => {
        if (isNewChat) {
          toast.info("Rien à exporter : la conversation est vide.");
          return;
        }
        downloadChatAsMarkdown(chatId);
      },
      resetConversation: () => {
        setMode("chat");
        resetChat();
        router.push(pagePath("/"));
      },
    }),
    [chatId, isNewChat, resetChat, router, setMode]
  );

  const effectiveTimelineState = useMemo(() => {
    if (executionTarget.kind === "device" && remote.effectiveRemoteChatId) {
      const activeModelId =
        remote.remoteLiveStream.activeModelId ?? currentModelId;
      const activeCaps =
        modelsCapabilities[activeModelId] ??
        (activeModelId === currentModelId ? currentCapabilities : undefined);
      return remoteStreamToAgentState(remote.remoteLiveStream, {
        capabilities: activeCaps,
        fallbackModelId: currentModelId,
        fallbackReasoningLevel: resolveEffortForModel(
          activeModelId,
          options.reasoningLevel ?? defaultReasoningLevel
        ),
        isPlanMode,
        runId: remote.remoteRunState?.runId ?? null,
      });
    }
    return state;
  }, [
    currentCapabilities,
    currentModelId,
    defaultReasoningLevel,
    executionTarget.kind,
    isPlanMode,
    modelsCapabilities,
    options.reasoningLevel,
    remote.effectiveRemoteChatId,
    remote.remoteLiveStream,
    remote.remoteRunState?.runId,
    resolveEffortForModel,
    state,
  ]);

  const liveRemoteAssistantMessage = useMemo(() => {
    if (executionTarget.kind !== "device" || !remote.effectiveRemoteChatId) {
      return null;
    }
    return buildLiveRemoteAssistantMessage(remote.remoteLiveStream, messages);
  }, [
    executionTarget.kind,
    messages,
    remote.effectiveRemoteChatId,
    remote.remoteLiveStream,
  ]);

  const handleModelChange = (nextModelId: string) => {
    setCurrentModelId(nextModelId);
    if (executionTarget.kind === "device") {
      void remote.syncRemoteModelAndEffort(
        nextModelId,
        resolveEffortForModel(
          nextModelId,
          options.reasoningLevel ?? defaultReasoningLevel
        )
      );
    }
  };

  const deviceOnline =
    executionTarget.kind === "device" &&
    (devicesListData?.devices.find((d) => d.id === executionTarget.deviceId)
      ?.status ?? "online") !== "offline";

  return (
    <div
      className="flex h-dvh max-h-dvh w-full shrink-0 flex-col overflow-clip bg-background"
      data-chat-app-shell="true"
    >
      <AgentShellHeader
        channel={channelInfo.channel}
        devices={devicesListData?.devices}
        executionTarget={executionTarget}
        isNewChat={isNewChat}
        isPlanMode={isPlanMode}
        isSettingsFree={isSettingsFree}
        onSwitchRemoteMode={(nextMode) =>
          void remote.handleSwitchRemoteMode(nextMode)
        }
        onToggleRemoteDrawer={() => setRemoteDrawerOpen((v) => !v)}
        onToggleSidebar={toggleSidebar}
        onToggleVmPanel={() => (vmPanelOpen ? closeVmPanel() : openVmPanel())}
        remoteDrawerOpen={remoteDrawerOpen}
        vmLive={vmLive}
        vmPanelOpen={vmPanelOpen}
      />

      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
          {showHome ? null : (
            <div className="z-20 shrink-0 px-3 pt-3 md:px-4">
              <div className="mx-auto w-full max-w-3xl">
                <AgentRunErrorBoundary
                  runId={effectiveTimelineState.run?.runId ?? null}
                >
                  <AgentRunTimeline
                    onOpenVmPanel={
                      executionTarget.kind === "device"
                        ? () => setRemoteDrawerOpen(true)
                        : openVmPanel
                    }
                    pinned
                    state={effectiveTimelineState}
                  />
                </AgentRunErrorBoundary>
              </div>
            </div>
          )}
          <div
            aria-busy={isRunning}
            aria-label={
              isPlanMode ? PLAN_COMPOSER_ARIA_LABEL : AGENT_COMPOSER_ARIA_LABEL
            }
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            ref={scrollRef}
          >
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-5 md:px-4">
              {showHome ? null : (
                <AgentConversationMessages
                  activityFlagEnabled={Boolean(flags["agent.activity"])}
                  addToolApprovalResponse={addToolApprovalResponse}
                  chatId={remote.effectiveRemoteChatId || chatId}
                  deviceOnline={deviceOnline}
                  errorMessage={errorMessage}
                  executePlanButton={executePlanButton}
                  executionTarget={executionTarget}
                  guidedResumeFlagEnabled={Boolean(flags["agent.guidedResume"])}
                  history={history}
                  isHydrating={isHydrating}
                  isRemoteRunning={remote.isRemoteRunning}
                  isRunning={isRunning}
                  isSettingsFree={isSettingsFree}
                  liveRemoteAssistantMessage={liveRemoteAssistantMessage}
                  messages={messages}
                  onForkedToCloud={(newChatId) => {
                    setExecutionTarget({ kind: "cloud" });
                    remote.setRemoteRunState(null);
                    setRemoteDrawerOpen(false);
                    remote.resetRemoteStream();
                    router.push(pagePath(`/chat/${newChatId}`));
                  }}
                  onOpenWorkspaceDrawer={() => setRemoteDrawerOpen(true)}
                  onReconnectRemote={remote.reconnectRemoteStream}
                  onRegenerate={regenerate}
                  onRegenerateTruncated={regenerateTruncated}
                  onRetryLastTurn={handleRetryLastTurn}
                  onSetResumeFromRunId={setResumeFromRunId}
                  remoteEffectiveChatId={remote.effectiveRemoteChatId}
                  remoteLiveStream={remote.remoteLiveStream}
                  remoteParallelSameFolderWarning={
                    remote.remoteRunState?.parallelSameFolderWarning
                  }
                  remoteRunId={remote.remoteRunState?.runId ?? null}
                  resumeFromRunId={resumeFromRunId}
                  setMessages={setMessages}
                  state={state}
                  status={status}
                  submitUserInputAnswer={submitUserInputAnswer}
                  suggestedActions={suggestedActions}
                />
              )}
            </div>

            {showHome ? (
              <AgentHomeSlot
                flagsTier={flagsTier ? normalizeTierKey(flagsTier) : null}
                homeProps={{
                  capabilities,
                  defaultReasoningLevel,
                  executionTarget,
                  flags,
                  isRunning: isBusy,
                  mode,
                  modelCompatibilityKnown: Boolean(currentEntry),
                  modelId: currentModelId,
                  modelIsCompatible: currentModelIsAgentCompatible,
                  models,
                  modelsCapabilities,
                  onExecutionTargetChange: setExecutionTarget,
                  onModelChange: handleModelChange,
                  onOptionsChange: handleOptionsChange,
                  onProjectChange: (next) => {
                    setProject(next);
                    handleOptionsChange({ projectId: next?.id ?? null });
                  },
                  onSlashSideEffect: slashSideEffects,
                  onStop: handleStopActiveRun,
                  onSubmit: handleSubmit,
                  options,
                  project,
                }}
                isDesktop={isDesktop}
                isNewChat={isNewChat}
                isSettingsFree={isSettingsFree}
                isSettingsTierLoaded={isSettingsTierLoaded}
                onBlockedAgentSelect={onBlockedAgentSelect}
                onNavigateHome={() => router.push("/")}
                onRequestPreserveDraft={requestPreserveDraft}
                onSetMode={setMode}
              />
            ) : null}
          </div>

          {showHome ? null : (
            <AgentComposerSlot
              activeCloudRunId={activeCloudRunId}
              chatId={chatId}
              composerProps={{
                capabilities,
                defaultReasoningLevel,
                executionTarget,
                executionTargetLocked: !isNewChat || messages.length > 0,
                flags,
                isRunning: isBusy,
                mode,
                modelId: currentModelId,
                modelIsCompatible:
                  currentModelIsAgentCompatible || !currentEntry,
                models,
                modelsCapabilities,
                onExecutionTargetChange: setExecutionTarget,
                onModelChange: handleModelChange,
                onOptionsChange: handleOptionsChange,
                onSlashSideEffect: slashSideEffects,
                onStop: handleStopActiveRun,
                onSubmit: handleSubmit,
                options,
                project,
              }}
              isNewChat={isNewChat}
              isPlanMode={isPlanMode}
              onProjectChange={(next) => {
                setProject(next);
                handleOptionsChange({ projectId: next?.id ?? null });
              }}
              queue={{
                injectingId: messageQueue.injectingId,
                items: messageQueue.items,
                onClear: messageQueue.clear,
                onInjectNow: (id) => void messageQueue.injectNow(id),
                onMoveDown: messageQueue.moveDown,
                onMoveUp: messageQueue.moveUp,
                onRemove: messageQueue.remove,
                onResume: messageQueue.resume,
                onUpdateText: messageQueue.updateText,
                paused: messageQueue.paused,
              }}
              showHome={showHome}
              showModelCompatibilityWarning={showModelCompatibilityWarning}
            />
          )}
        </div>

        <AgentSidePanels
          chatId={chatId}
          devices={devicesListData?.devices}
          executionTarget={executionTarget}
          isNewChat={isNewChat}
          isPlanMode={isPlanMode}
          isSettingsFree={isSettingsFree}
          onCloseRemoteDrawer={() => setRemoteDrawerOpen(false)}
          onCloseVmPanel={closeVmPanel}
          onRunRemoteCommand={(name, args) =>
            remote.sendRemoteCommandOrPrompt({
              command: { name, text: args },
              prompt: `/${name}${args ? ` ${args}` : ""}`,
            })
          }
          onVmLiveChange={setVmLiveFromPanel}
          remoteDrawerOpen={remoteDrawerOpen}
          remoteLiveStream={remote.remoteLiveStream}
          vmPanelOpen={vmPanelOpen}
        />
      </div>
    </div>
  );
}

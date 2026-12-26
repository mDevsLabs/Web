"use client";

import {
  AlertTriangleIcon,
  ArrowRightIcon,
  EyeIcon,
  LaptopIcon,
  Loader2Icon,
  PanelLeftIcon,
  RefreshCwIcon,
  TerminalIcon,
  XIcon,
} from "@mdevs/icons";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import type { AgentComposerSubmit } from "@/components/agent/agent-composer";
import { AgentComposer } from "@/components/agent/agent-composer";
import { AgentHome } from "@/components/agent/agent-home";
import { AgentRunErrorBoundary } from "@/components/agent/agent-run-error-boundary";
import { AgentRunFeedback } from "@/components/agent/agent-run-feedback";
import { AgentRunTimeline } from "@/components/agent/agent-run-timeline";
import {
  AgentStreamProvider,
  useAgentStream,
} from "@/components/agent/agent-stream-provider";
import { AgentSuggestedActions } from "@/components/agent/agent-suggested-actions";
import { AgentChannelBadge } from "@/components/agent/alpha-badge";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { RemoteRunPanel } from "@/components/agent/remote-run-panel";
import { RemoteWorkspaceDrawer } from "@/components/agent/remote-workspace-drawer";
import { HomeModeSwitcher } from "@/components/chat/home-mode-switcher";
import { useModelCapabilities } from "@/components/chat/input/use-model-capabilities";
import { PreviewMessage, ThinkingMessage } from "@/components/chat/message";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { ComputerStatusBadge } from "@/components/computer/computer-status-badge";
import { ComputerWorkspacePanel } from "@/components/computer/computer-workspace-panel";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { useActiveChat } from "@/hooks/use-active-chat";
import type { AgentRunHistoryPayload } from "@/hooks/use-agent-chat";
import { type AgentRequestOptions, useAgentChat } from "@/hooks/use-agent-chat";
import { useAgentFlags } from "@/hooks/use-agent-flags";
import { extractChatIdFromPath, useAgentMode } from "@/hooks/use-agent-mode";
import { useAgentModels } from "@/hooks/use-agent-models";
import { useAgentSettings } from "@/hooks/use-agent-settings";
import { useComputerLive } from "@/hooks/use-computer-live";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import { type ProjectLite, useProjects } from "@/hooks/use-projects";
import { useRemoteRunStream } from "@/hooks/use-remote-run-stream";
import { useSharedDraft } from "@/hooks/use-shared-draft";
import { useTier } from "@/hooks/use-tier";
import {
  AGENT_COMPOSER_ARIA_LABEL,
  PLAN_COMPOSER_ARIA_LABEL,
  PLAN_HOME_PLACEHOLDER,
} from "@/lib/agent/channel";
import { resolveChatExperience } from "@/lib/agent/mode-gate";
import {
  buildLiveRemoteAssistantMessage,
  remoteStreamToAgentState,
} from "@/lib/agent/remote-stream-adapter";
import { shouldShowAgentHome } from "@/lib/agent/timeline-visibility";
import type {
  AgentRunRecord,
  AgentRunUsage,
  AgentStepEvent,
  AgentStepRecord,
  AgentToolActivity,
  ToolExecutionRecord,
} from "@/lib/agent/types";
import {
  isReasoningLevel,
  normalizeReasoningLevel,
  type ReasoningLevel,
} from "@/lib/ai/registry/reasoning";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import { downloadChatAsMarkdown } from "@/lib/chat/export-markdown";
import {
  deriveInitialChatTitle,
  upsertChatInHistoryCache,
} from "@/lib/chat/optimistic-history";
import { apiEndpoints, pagePath } from "@/lib/client/api-endpoints";
import type { MayComputerLiveStateDTO } from "@/lib/may/computer/constants";
import type { ChatMessage } from "@/lib/types";
import { fetcher, generateUUID } from "@/lib/utils";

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

function toStepEvent(step: AgentStepRecord): AgentStepEvent {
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

function toToolActivity(execution: ToolExecutionRecord): AgentToolActivity {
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
  const autoRunTriggeredForChatRef = useRef<string | null>(null);
  const [vmPanelOpen, setVmPanelOpen] = useState(false);
  const [remoteDrawerOpen, setRemoteDrawerOpen] = useState(false);
  const vmPanelDismissedRef = useRef(false);
  const { mutate: globalMutate } = useSWRConfig();
  const [vmLiveFromPanel, setVmLiveFromPanel] =
    useState<MayComputerLiveStateDTO | null>(null);
  const [executionTarget, setExecutionTarget] =
    useState<SelectedExecutionTarget>({ kind: "cloud" });
  const [remoteRunState, setRemoteRunState] = useState<{
    chatId: string;
    parallelSameFolderWarning?: boolean;
    runId: string | null;
    submitting: boolean;
  } | null>(null);
  const pendingCreatedRemoteChatIdRef = useRef<string | null>(null);
  const setMessagesRef = useRef<
    ((updater: (prev: ChatMessage[]) => ChatMessage[]) => void) | null
  >(null);
  const setOptionsRef = useRef<
    | ((updater: (prev: AgentRequestOptions) => AgentRequestOptions) => void)
    | null
  >(null);

  const {
    activeAgent,
    chatId,
    currentModelId,
    resetChat,
    resetEpoch,
    setCurrentModelId,
    visibilityType,
  } = useActiveChat();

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
  }, [effectiveRemoteChatId, globalMutate]);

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
      if (syncedReasoningLevel && isReasoningLevel(syncedReasoningLevel)) {
        setOptionsRef.current?.((current) =>
          current.reasoningLevel === syncedReasoningLevel
            ? current
            : { ...current, reasoningLevel: syncedReasoningLevel }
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
  const { flags, channelInfo, tier: flagsTier } = useAgentFlags();
  // Le mode Agent remplace tout le contenu de ChatShell, en-tête compris : il
  // porte donc son propre accès à la navigation. Le bouton unique est assez
  // grand pour le doigt sur mobile et compact sur desktop.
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
  // Polling très espacé uniquement lorsque le panneau est fermé (zéro double requête).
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

  // Ouverture automatique non intrusive dès qu'un outil VM démarre,
  // sauf si l'utilisateur a explicitement refermé le panneau.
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

  // Le cookie peut contenir un modèle qui n'existe plus. Une fois le catalogue
  // chargé, on synchronise seulement les IDs invalides ; un modèle Chat
  // incompatible reste visible et l'utilisateur peut le changer lui-même.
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

  const [project, setProject] = useState<ProjectLite | null>(null);
  const [options, setOptions] = useState<AgentRequestOptions>({
    // La persona suit la sélection globale partagée avec le Chat : un seul et
    // même « assistant actif » dans les deux modes, une seule source de vérité.
    assistantId: activeAgent?.id ?? null,
    audioEnabled: false,
    enabledCategories: null,
    forceWeb: false,
    imageEnabled: false,
    mcpServerIds: [],
    memoryEnabled: false,
    projectId: null,
    // Aucun choix tant que l'utilisateur n'a pas bougé le sélecteur : le niveau
    // par défaut est celui du compte, appliqué par le serveur.
    reasoningLevel: null,
    skillId: null,
    skillParams: null,
    // En mode Plan, Tâches est activé de base et non désactivable.
    tasksEnabled: isPlanMode,
    toolMode: "auto",
  });

  // Réflexion : le niveau du compte sert de référence d'affichage tant que
  // l'utilisateur n'a pas choisi dans le composer. Il ne remplace jamais le
  // choix de session — il évite seulement que le sélecteur annonce une valeur
  // que le serveur n'appliquera pas. Tant que le payload n'est pas arrivé,
  // `normalizeReasoningLevel` retombe sur la même valeur que le serveur
  // (colonne NOT NULL à « medium »), donc aucun clignotement trompeur.
  const { data: agentSettings } = useAgentSettings();
  const defaultReasoningLevel = normalizeReasoningLevel(
    agentSettings?.settings.reasoningLevel
  );

  // Préférence « afficher le plan dès l'ouverture » : appliquée une seule
  // fois, à l'arrivée des réglages — un choix explicite dans le composer
  // ensuite n'est jamais écrasé.
  const prefsImportees = useRef(false);
  useEffect(() => {
    if (prefsImportees.current) return;
    const prefs = agentSettings?.settings.preferences;
    if (!prefs) return;
    prefsImportees.current = true;
    if (prefs.showPlan) {
      setOptions((current) =>
        current.tasksEnabled ? current : { ...current, tasksEnabled: true }
      );
    }
  }, [agentSettings]);

  // Alerte navigateur en fin de run quand l'onglet est en arrière-plan
  // (préférence compte `notifyBrowser`). Le serveur écrit déjà la cloche
  // mAI : ceci ne remplace que l'appel hors onglet.
  const statutPrecedent = useRef<string | null>(null);
  useEffect(() => {
    const statut = state.run?.status;
    const precedent = statutPrecedent.current;
    statutPrecedent.current = statut ?? null;
    if (
      precedent === "running" &&
      (statut === "completed" || statut === "failed") &&
      document.hidden &&
      agentSettings?.settings.preferences.notifyBrowser &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      const _notification = new Notification("mAI Agent", {
        body:
          statut === "completed"
            ? "Votre run Agent est terminé."
            : "Votre run Agent a échoué.",
      });
    }
  }, [state.run?.status, agentSettings?.settings.preferences.notifyBrowser]);

  // `handleSubmit` remplace l'objet d'options en entier : sans cette
  // synchronisation, la persona choisie au composer disparaîtrait dès le
  // premier envoi. L'écriture est conditionnée pour ne pas créer de boucle
  // quand la sélection n'a pas bougé.
  const activeAgentId = activeAgent?.id ?? null;
  useEffect(() => {
    setOptions((current) =>
      current.assistantId === activeAgentId
        ? current
        : { ...current, assistantId: activeAgentId }
    );
  }, [activeAgentId]);

  // Hydratation du projet depuis la conversation persistée : la vérité est en
  // base (chat.projectId), jamais dans un état React initialisé à null. Le
  // premier envoi transmet projectId ; les suivants ne perdent jamais une
  // association déjà enregistrée ni un changement explicite de l'utilisateur.
  const { data: chatRecord } = useSWR<{
    executionDeviceId?: string | null;
    executionDirectory?: string | null;
    executionTarget?: "cloud" | "device";
    projectId: string | null;
  }>(isNewChat ? null : apiEndpoints.chatById(chatId), fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: (error) =>
      (error as { status?: number } | undefined)?.status !== 404,
  });
  const { data: devicesListData } = useSWR<{
    devices: Array<{ id: string; name: string; status: string }>;
  }>(
    executionTarget.kind === "device" ||
      chatRecord?.executionTarget === "device"
      ? "/api/code/devices"
      : null,
    fetcher,
    { dedupingInterval: 15_000, revalidateOnFocus: false }
  );
  useEffect(() => {
    if (isNewChat) {
      return;
    }
    if (!chatRecord) {
      return;
    }
    if (
      chatRecord.executionTarget === "device" &&
      chatRecord.executionDeviceId &&
      chatRecord.executionDirectory
    ) {
      const matched = devicesListData?.devices.find(
        (d) => d.id === chatRecord.executionDeviceId
      );
      setExecutionTarget({
        deviceId: chatRecord.executionDeviceId,
        deviceName: matched?.name ?? "Appareil",
        directory: chatRecord.executionDirectory,
        kind: "device",
      });
    } else {
      setExecutionTarget({ kind: "cloud" });
    }
  }, [chatRecord, devicesListData?.devices, isNewChat]);
  const hydratedProjectIdRef = useRef<string | null | undefined>(undefined);
  const { projects: allProjects } = useProjects();
  useEffect(() => {
    if (!chatRecord || hydratedProjectIdRef.current !== undefined) {
      return;
    }
    const storedProjectId = chatRecord.projectId ?? null;
    hydratedProjectIdRef.current = storedProjectId;
    if (!storedProjectId) {
      return;
    }
    // Ne pas conserver silencieusement un projet supprimé ou inaccessible :
    // si la liste ne le connaît pas, l'association est retirée côté serveur.
    const known = allProjects.find((p) => p.id === storedProjectId);
    if (known) {
      setProject(known);
      setOptions((current) => ({ ...current, projectId: known.id }));
    } else if (allProjects.length > 0) {
      fetch(apiEndpoints.chatById(chatId), {
        body: JSON.stringify({ projectId: null }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }).catch(() => {});
    }
  }, [allProjects, chatRecord, chatId]);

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
  const [resumeFromRunId, setResumeFromRunId] = useState<string | null>(null);

  // Reprise après refresh : la vérité est côté serveur (AgentRun / AgentStep /
  // ToolExecution). On hydrate la timeline depuis l'API, jamais depuis le flux.
  // La clé SWR est aussi revalidée en fin de run : les actions suggérées
  // persistées côté serveur apparaissent après la fin du flux.
  const runsHistoryKey = apiEndpoints.agentRunsForChat(chatId);
  const { data: history } = useSWR<AgentRunHistoryPayload>(
    isNewChat ? null : runsHistoryKey,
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

  const hydratedRunIdRef = useRef<string | null>(null);
  useEffect(() => {
    const canReplaceStaleRunning =
      Boolean(state.run) && !isRunning && state.run?.status === "running";
    if (!history || (state.run && !canReplaceStaleRunning)) {
      return;
    }
    const runs = (history.runs ?? []) as AgentRunRecord[];
    const lastRun = runs.at(-1);
    if (
      !lastRun ||
      (!canReplaceStaleRunning && hydratedRunIdRef.current === lastRun.id) ||
      (canReplaceStaleRunning && lastRun.status === "running")
    ) {
      return;
    }
    hydratedRunIdRef.current = lastRun.id;
    const runUsage = (lastRun as { usage?: AgentRunUsage }).usage ?? {};
    // Après un refresh, l'option « Tâches » est relue depuis AgentRun : en mode
    // Plan, elle reste toujours active.
    const tasksEnabled = isPlanMode || lastRun.tasksEnabled === true;
    reset({
      artifacts: [],
      plan: tasksEnabled ? (lastRun.plan ?? null) : null,
      run: {
        durationMs:
          runUsage.durationMs ??
          (lastRun.startedAt && lastRun.completedAt
            ? new Date(lastRun.completedAt).getTime() -
              new Date(lastRun.startedAt).getTime()
            : undefined),
        error: lastRun.error,
        inputTokens: runUsage.inputTokens,
        model: lastRun.model,
        outputTokens: runUsage.outputTokens,
        reasoningLevel: lastRun.reasoningLevel,
        reasoningTokens: runUsage.reasoningTokens,
        runId: lastRun.id,
        status: lastRun.status,
        stepCount: lastRun.stepCount,
        tasksEnabled,
        toolCallCount: lastRun.toolCallCount,
        totalTokens: runUsage.totalTokens,
      },
      sources: [],
      steps: (history.steps ?? [])
        .filter((step) => step.runId === lastRun.id)
        .map(toStepEvent),
      tasksEnabled,
      tools: (history.executions ?? [])
        .filter((execution) => execution.runId === lastRun.id)
        .map(toToolActivity),
    });
  }, [history, isPlanMode, isRunning, reset, state.run]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = `${messages.length}:${state.steps.length}`;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    // `scrollKey` est le signal de défilement : nouveaux messages ou nouvelles
    // étapes. On suit le contenu, jamais l'inverse.
    const shouldFollow = scrollKey.length > 0;
    if (shouldFollow) {
      element.scrollTop = element.scrollHeight;
    }
  }, [scrollKey]);

  const capabilities = useMemo(
    () => modelsCapabilities[currentModelId] ?? currentCapabilities,
    [currentCapabilities, currentModelId, modelsCapabilities]
  );

  const syncRemoteModelAndEffort = useCallback(
    async (nextModelId: string, nextReasoningLevel?: ReasoningLevel | null) => {
      const resolvedEffort =
        nextReasoningLevel ?? options.reasoningLevel ?? defaultReasoningLevel;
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
          reasoningLevel: payload.data?.reasoningLevel ?? resolvedEffort,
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
      options.reasoningLevel,
      remoteRunState?.runId,
    ]
  );

  const handleSwitchRemoteMode = useCallback(
    async (nextMode: "agent" | "plan") => {
      setMode(nextMode);
      if (
        executionTarget.kind !== "device" ||
        !remoteRunState?.runId ||
        !effectiveRemoteChatId
      ) {
        return;
      }
      applyRemoteSyncedConfig({ mode: nextMode });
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

  const handleStopActiveRun = useCallback(async () => {
    if (
      executionTarget.kind === "device" &&
      remoteRunState?.runId &&
      effectiveRemoteChatId
    ) {
      try {
        await fetch(
          `/api/code/remote/runs/${encodeURIComponent(remoteRunState.runId)}/action`,
          {
            body: JSON.stringify({
              action: { type: "stop" },
              chatId: effectiveRemoteChatId,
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
    effectiveRemoteChatId,
    executionTarget.kind,
    remoteRunState?.runId,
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
      void syncRemoteModelAndEffort(
        currentModelId,
        patch.reasoningLevel ?? defaultReasoningLevel
      );
    }
  };

  const sendRemoteCommandOrPrompt = async (params: {
    command?: { name: string; text: string };
    prompt: string;
    reasoningLevel?: string | null;
  }) => {
    if (executionTarget.kind !== "device") return;
    const rawEffort =
      params.reasoningLevel ?? options.reasoningLevel ?? defaultReasoningLevel;
    const allowedEffort = isReasoningLevel(rawEffort)
      ? rawEffort
      : defaultReasoningLevel;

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
        pendingCreatedRemoteChatIdRef.current = targetChatId;
        upsertChatInHistoryCache(globalMutate, {
          executionDeviceId: executionTarget.deviceId,
          executionDirectory: executionTarget.directory,
          executionTarget: "device",
          id: targetChatId,
          mode,
          title: created.conversation.title ?? initialTitle,
        });
        void globalMutate(unstable_serialize(getChatHistoryPaginationKey));
        router.push(pagePath(`/chat/${targetChatId}`));
      }

      if (displayPrompt) {
        setMessages((prev) => [
          ...prev,
          {
            id: optimisticMsgId,
            parts: [{ text: displayPrompt, type: "text" }],
            role: "user",
          },
        ]);
      }

      const existingRunId = remoteRunState?.runId;
      if (existingRunId) {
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
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        if (followUpRes.ok) {
          const followUpData = (await followUpRes.json().catch(() => ({}))) as {
            data?: {
              modelId?: string | null;
              reasoningLevel?: string | null;
              turnId?: string | null;
            };
            userMessage?: { id?: string };
          };
          if (followUpData.userMessage?.id) {
            const persistedId = followUpData.userMessage.id;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === optimisticMsgId ? { ...m, id: persistedId } : m
              )
            );
          }
          applyRemoteSyncedConfig({
            modelId: followUpData.data?.modelId ?? currentModelId,
            reasoningLevel: followUpData.data?.reasoningLevel ?? allowedEffort,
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
        setMessages((prev) => prev.filter((m) => m.id !== optimisticMsgId));
        toast.error(
          runData.message ??
            "Impossible de démarrer l'exécution sur cet appareil."
        );
        setRemoteRunState({
          chatId: targetChatId,
          runId: null,
          submitting: false,
        });
        return;
      }
      if (runData.userMessage?.id) {
        const persistedId = runData.userMessage.id;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === optimisticMsgId ? { ...m, id: persistedId } : m
          )
        );
      }
      applyRemoteSyncedConfig({
        modelId: runData.modelId ?? currentModelId,
        reasoningLevel: runData.reasoningLevel ?? allowedEffort,
      });
      setRemoteRunState({
        chatId: targetChatId,
        parallelSameFolderWarning: Boolean(runData.parallelSameFolderWarning),
        runId: runData.runId ?? null,
        submitting: false,
      });
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticMsgId));
      toast.error("Erreur réseau lors de l'envoi vers l'appareil.");
      setRemoteRunState((prev) =>
        prev ? { ...prev, submitting: false } : null
      );
    }
  };

  const handleSubmit = (payload: AgentComposerSubmit) => {
    if (executionTarget.kind === "device") {
      const trimmed = payload.text.trim();
      const slashMatch = /^\/([a-zA-Z0-9._-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
      void sendRemoteCommandOrPrompt({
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

  // « Nouvelle discussion » (barre latérale) ne réinitialise que l'état Chat :
  // l'AgentStreamProvider est monté plus bas que le sidebar, il n'était donc
  // jamais vidé. Sans ce reset, `state.steps` restait peuplé après le retour à
  // `/`, `showHome` restait faux et l'accueil Agent ne s'affichait jamais.
  //
  // Le run en cours est arrêté en même temps : sans cela le flux continuait
  // d'alimenter `state.steps` et l'écran restait bloqué sur la timeline.
  //
  // L'hydratation depuis l'historique (effet suivant) ne peut pas ressusciter
  // l'ancienne conversation : `hydratedRunIdRef` retient déjà l'ID du dernier
  // run hydraté, et la clé SWR passe à null dès que le pathname redevient `/`.
  const lastHandledResetEpochRef = useRef(resetEpoch);
  useEffect(() => {
    if (lastHandledResetEpochRef.current === resetEpoch) {
      return;
    }
    lastHandledResetEpochRef.current = resetEpoch;
    if (isRunning) {
      void stopRun();
    }
    reset();
    clearErrorMessage();
    setResumeFromRunId(null);
    setExecutionTarget({ kind: "cloud" });
    setRemoteRunState(null);
    resetRemoteStream();
  }, [
    clearErrorMessage,
    isRunning,
    reset,
    resetEpoch,
    resetRemoteStream,
    stopRun,
  ]);

  // Si l'utilisateur revient sur `/` ou bascule directement vers une autre
  // conversation (ex. Plan -> Agent), vider immédiatement l'état résiduel
  // d'`AgentStreamProvider` — sans jamais effacer un run qui vient de
  // démarrer sur `/` avant la mise à jour de `usePathname()`.
  const prevIsNewChatRef = useRef(isNewChat);
  const prevChatIdRef = useRef(chatId);
  useEffect(() => {
    const prevWasNewChat = prevIsNewChatRef.current;
    const prevChatId = prevChatIdRef.current;
    prevIsNewChatRef.current = isNewChat;
    prevChatIdRef.current = chatId;
    const enteredNewChat = isNewChat && !prevWasNewChat;
    const switchedExistingChat =
      !isNewChat && !prevWasNewChat && prevChatId !== chatId;
    if (enteredNewChat || switchedExistingChat) {
      const isJustCreatedRemoteChat =
        !enteredNewChat &&
        pendingCreatedRemoteChatIdRef.current !== null &&
        pendingCreatedRemoteChatIdRef.current === chatId;
      if (isJustCreatedRemoteChat) {
        pendingCreatedRemoteChatIdRef.current = null;
        return;
      }
      if (isRunning) {
        void stopRun();
      }
      hydratedRunIdRef.current = null;
      reset();
      clearErrorMessage();
      setResumeFromRunId(null);
      if (enteredNewChat) {
        setExecutionTarget({ kind: "cloud" });
      }
      setRemoteRunState(null);
      resetRemoteStream();
    }
  }, [
    chatId,
    clearErrorMessage,
    isNewChat,
    isRunning,
    reset,
    resetRemoteStream,
    stopRun,
  ]);

  // Hydratation de la conversation : le fetch /api/messages est-il encore en
  // cours ET l'agent est-il inerte ? Un run actif prime toujours.
  const isHydrating = isLoading && !isRunning;
  const hasRemoteSession =
    executionTarget.kind === "device" &&
    (!isNewChat || Boolean(remoteRunState));
  const showHome = shouldShowAgentHome({
    hasRemoteSession,
    isHydrating,
    messageCount: messages.length,
    stepCount: state.steps.length,
  });

  // Lancement automatique d'un plan importé depuis le mode Plan vers Agent :
  // évite que l'utilisateur ait à cliquer une seconde fois sur « Envoyer ».
  useEffect(() => {
    if (
      isPlanMode ||
      isNewChat ||
      isHydrating ||
      isRunning ||
      messages.length !== 1 ||
      messages[0]?.role !== "user" ||
      autoRunTriggeredForChatRef.current === chatId
    ) {
      return;
    }
    if (typeof window === "undefined") {
      return;
    }
    const url = new URL(window.location.href);
    const hasAutoRunParam = url.searchParams.get("autoRun") === "1";
    let hasSessionFlag = false;
    try {
      hasSessionFlag =
        sessionStorage.getItem("mai.autoExecutePlanChatId") === chatId;
    } catch {
      hasSessionFlag = false;
    }
    if (!hasAutoRunParam && !hasSessionFlag) {
      return;
    }
    autoRunTriggeredForChatRef.current = chatId;
    try {
      sessionStorage.removeItem("mai.autoExecutePlanChatId");
    } catch {
      // Ignorer erreur de stockage navigateur.
    }
    if (hasAutoRunParam) {
      url.searchParams.delete("autoRun");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
    setOptions((current) => ({
      ...current,
      enabledCategories: null,
      tasksEnabled: true,
      toolMode: "auto",
    }));
    // Afficher immédiatement « EN COURS » sans attendre le premier événement
    // `data-agent-run` du flux (évite d'afficher un ancien « TERMINÉ »).
    hydratedRunIdRef.current = null;
    reset({
      artifacts: [],
      plan: null,
      run: {
        model: currentModelId,
        reasoningLevel: options.reasoningLevel ?? defaultReasoningLevel,
        runId: `pending-autorun-${chatId}`,
        status: "running",
        stepCount: 0,
        tasksEnabled: true,
        toolCallCount: 0,
      },
      sources: [],
      steps: [],
      tasksEnabled: true,
      tools: [],
    });
    regenerate({
      body: {
        enabledCategories: null,
        mode: "agent",
        tasksEnabled: true,
        toolMode: "auto",
      },
    });
  }, [
    chatId,
    currentModelId,
    defaultReasoningLevel,
    isHydrating,
    isNewChat,
    isPlanMode,
    isRunning,
    messages,
    options.reasoningLevel,
    regenerate,
    reset,
  ]);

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

  const modelCompatibilityWarning =
    currentEntry && !currentModelIsAgentCompatible ? (
      <div
        className="mb-2 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-5 text-warning"
        role="status"
      >
        <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Ce modèle ne peut pas exécuter la boucle d&apos;outils Agent.
          Choisissez un modèle compatible pour envoyer une nouvelle tâche.
        </span>
      </div>
    ) : null;

  // Effets de bord que le composer ne peut pas faire lui-même : il ne connaît
  // ni l'export de conversation ni le reset global. Le reset est celui de
  // « Nouvelle discussion » — le même qui vide la timeline via resetEpoch, donc
  // pas de second chemin à maintenir.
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

  const isRemoteRunning =
    executionTarget.kind === "device" &&
    (Boolean(remoteRunState?.submitting) ||
      remoteLiveStream.status === "running" ||
      remoteLiveStream.status === "connecting");

  const effectiveTimelineState = useMemo(() => {
    if (executionTarget.kind === "device" && effectiveRemoteChatId) {
      return remoteStreamToAgentState(remoteLiveStream, {
        fallbackModelId: currentModelId,
        fallbackReasoningLevel: options.reasoningLevel ?? defaultReasoningLevel,
        isPlanMode,
        runId: remoteRunState?.runId ?? null,
      });
    }
    return state;
  }, [
    currentModelId,
    defaultReasoningLevel,
    effectiveRemoteChatId,
    executionTarget.kind,
    isPlanMode,
    options.reasoningLevel,
    remoteLiveStream,
    remoteRunState?.runId,
    state,
  ]);

  const liveRemoteAssistantMessage = useMemo(() => {
    if (executionTarget.kind !== "device" || !effectiveRemoteChatId) {
      return null;
    }
    return buildLiveRemoteAssistantMessage(remoteLiveStream, messages);
  }, [effectiveRemoteChatId, executionTarget.kind, messages, remoteLiveStream]);

  const composer = (
    <>
      {modelCompatibilityWarning}
      <AgentComposer
        capabilities={capabilities}
        chatId={isNewChat ? null : chatId}
        defaultReasoningLevel={defaultReasoningLevel}
        executionTarget={executionTarget}
        executionTargetLocked={!isNewChat || messages.length > 0}
        flags={flags}
        isRunning={isRunning || isRemoteRunning}
        mode={mode}
        modelId={currentModelId}
        modelIsCompatible={currentModelIsAgentCompatible || !currentEntry}
        models={models}
        onExecutionTargetChange={setExecutionTarget}
        onModelChange={(nextModelId) => {
          setCurrentModelId(nextModelId);
          if (executionTarget.kind === "device") {
            void syncRemoteModelAndEffort(
              nextModelId,
              options.reasoningLevel ?? defaultReasoningLevel
            );
          }
        }}
        onOptionsChange={handleOptionsChange}
        onProjectChange={(next) => {
          setProject(next);
          handleOptionsChange({ projectId: next?.id ?? null });
          // Changement explicite : persisté immédiatement sur une conversation
          // existante, pour survivre à un envoi raté, un refresh ou un retour.
          if (!isNewChat) {
            fetch(apiEndpoints.chatById(chatId), {
              body: JSON.stringify({ projectId: next?.id ?? null }),
              headers: { "Content-Type": "application/json" },
              method: "PATCH",
            })
              .then((response) => {
                if (!response.ok) {
                  throw new Error(String(response.status));
                }
              })
              .catch(() => {
                // L'association reste appliquée localement ; le prochain envoi
                // retransmettra projectId et rattrapera l'état serveur.
              });
          }
        }}
        onSlashSideEffect={slashSideEffects}
        onStop={handleStopActiveRun}
        onSubmit={handleSubmit}
        options={options}
        placeholder={
          showHome
            ? isPlanMode
              ? PLAN_HOME_PLACEHOLDER
              : undefined
            : "Précisez, ajustez ou poursuivez la tâche"
        }
        project={project}
      />
    </>
  );

  return (
    <div
      className="flex h-dvh max-h-dvh w-full shrink-0 flex-col overflow-clip bg-background"
      data-chat-app-shell="true"
    >
      {/* Le sélecteur Chat | Agent n'est plus dans l'en-tête Agent : il vit
          désormais dans la pile d'accueil (HomeModeSwitcher), au même endroit
          exactement que sur l'accueil Chat. L'en-tête ne porte que
          l'identité de canal et l'accès à la navigation.

          Le déclencheur du tiroir est reproduit ici parce que `ChatShell`
          remplace son contenu en mode Agent : sans lui, `ChatHeader` n'est jamais
          rendu et la barre latérale devient inatteignable — sur mobile, on n'avait
          plus ni historique, ni nouveau chat, ni réglages. Un seul bouton
          responsive, identique à `chat-header.tsx`. */}
      <header className="flex h-[calc(env(safe-area-inset-top)+2.75rem)] shrink-0 items-center justify-between gap-2 border-b border-border/40 px-3 pt-[env(safe-area-inset-top)] md:px-5">
        <Button
          aria-label="Afficher ou masquer la navigation"
          className="-ml-1 h-11 w-11 min-h-[44px] min-w-[44px] md:h-8 md:min-h-8 md:min-w-8 md:w-8"
          data-testid="agent-nav-toggle"
          onClick={toggleSidebar}
          size="icon-sm"
          variant="ghost"
        >
          <PanelLeftIcon className="size-5 md:size-4" />
        </Button>

        <div className="flex items-center gap-2">
          {executionTarget.kind === "device" ? (
            <>
              <button
                aria-label="Afficher ou masquer l'espace appareil"
                aria-pressed={remoteDrawerOpen}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/60 bg-card/70 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                onClick={() => setRemoteDrawerOpen((v) => !v)}
                title="Ouvrir Fichiers, Diffs Git et Commandes CLI"
                type="button"
              >
                <LaptopIcon className="size-3.5 text-muted-foreground" />
                <span className="max-w-32 truncate">
                  {executionTarget.deviceName}
                </span>
                <span
                  className={
                    (devicesListData?.devices.find(
                      (d) => d.id === executionTarget.deviceId
                    )?.status ?? "online") === "offline"
                      ? "size-1.5 rounded-full bg-warning"
                      : "size-1.5 rounded-full bg-success"
                  }
                />
              </button>
              {!isNewChat && !isSettingsFree ? (
                <button
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border/60 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() =>
                    void handleSwitchRemoteMode(isPlanMode ? "agent" : "plan")
                  }
                  title="Basculer entre Agent et Plan (lecture seule) sur l'appareil"
                  type="button"
                >
                  {isPlanMode ? "Passer en Agent" : "Passer en Plan"}
                </button>
              ) : null}
            </>
          ) : (
            <button
              aria-label="Afficher ou masquer la machine virtuelle"
              aria-pressed={vmPanelOpen}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2"
              data-testid="agent-vm-toggle"
              onClick={() => (vmPanelOpen ? closeVmPanel() : openVmPanel())}
              title="Ouvrir le panneau Machine virtuelle"
              type="button"
            >
              <ComputerStatusBadge
                compact
                isFree={isSettingsFree}
                live={vmLive}
              />
            </button>
          )}
          {isPlanMode ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info/10 px-2.5 py-0.5 text-xs font-medium text-info">
              <EyeIcon className="size-3.5" />
              Plan · Lecture seule
            </span>
          ) : null}
          <AgentChannelBadge channel={channelInfo.channel} />
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
          {showHome ? null : (
            <div className="z-20 shrink-0 px-3 pt-3 md:px-4">
              <div className="mx-auto w-full max-w-3xl">
                {/* Timeline épinglée au-dessus du défilement : identique pour le
                    Cloud et pour les appareils locaux. */}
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
                <>
                  {flags["agent.activity"] &&
                  state.run &&
                  ["completed", "failed", "cancelled", "timed_out"].includes(
                    state.run.status
                  ) ? (
                    <AgentRunFeedback
                      goalReached={
                        (
                          (history?.runs ?? []).find(
                            (run) => run.id === state.run?.runId
                          ) as { goalReached?: boolean | null } | undefined
                        )?.goalReached ?? null
                      }
                      key={state.run.runId}
                      runId={state.run.runId}
                      useful={
                        (
                          (history?.runs ?? []).find(
                            (run) => run.id === state.run?.runId
                          ) as { useful?: boolean | null } | undefined
                        )?.useful ?? null
                      }
                    />
                  ) : null}
                  {flags["agent.guidedResume"] &&
                  !isRunning &&
                  state.run?.status === "timed_out" ? (
                    <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
                      <p>
                        Le délai est dépassé. Vous pouvez poursuivre dans un
                        nouveau run lié à celui-ci.
                      </p>
                      <button
                        className="mt-2 rounded-md bg-primary px-3 py-1.5 text-primary-foreground"
                        onClick={() =>
                          setResumeFromRunId(state.run?.runId ?? null)
                        }
                        type="button"
                      >
                        Poursuivre
                      </button>
                      {resumeFromRunId ? (
                        <p className="mt-2 text-xs">
                          Ajoutez votre consigne dans la zone de saisie, puis
                          envoyez-la.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {!isRunning && suggestedActions.length > 0 ? (
                    <AgentSuggestedActions
                      actions={suggestedActions}
                      runId={state.run?.runId ?? ""}
                    />
                  ) : null}
                  {executionTarget.kind === "device" &&
                  effectiveRemoteChatId ? (
                    <RemoteRunPanel
                      canControlRemote={!isSettingsFree}
                      chatId={effectiveRemoteChatId}
                      deviceName={executionTarget.deviceName}
                      deviceOnline={
                        (devicesListData?.devices.find(
                          (d) => d.id === executionTarget.deviceId
                        )?.status ?? "online") !== "offline"
                      }
                      directory={executionTarget.directory}
                      liveError={remoteLiveStream.error}
                      liveStatus={remoteLiveStream.status}
                      onForkedToCloud={(newChatId) => {
                        setExecutionTarget({ kind: "cloud" });
                        setRemoteRunState(null);
                        setRemoteDrawerOpen(false);
                        resetRemoteStream();
                        router.push(pagePath(`/chat/${newChatId}`));
                      }}
                      onOpenWorkspaceDrawer={() => setRemoteDrawerOpen(true)}
                      onReconnect={reconnectRemoteStream}
                      parallelSameFolderWarning={
                        remoteRunState?.parallelSameFolderWarning
                      }
                      pendingApprovals={remoteLiveStream.pendingApprovals}
                      pendingForms={remoteLiveStream.pendingForms}
                      reconnectAttempt={remoteLiveStream.reconnectAttempt}
                      runId={remoteRunState?.runId ?? null}
                    />
                  ) : null}
                  {executePlanButton}
                  {messages.map((message, index) => (
                    <PreviewMessage
                      addToolApprovalResponse={addToolApprovalResponse}
                      allMessages={messages}
                      chatId={chatId}
                      isLoading={
                        status === "streaming" && index === messages.length - 1
                      }
                      isReadonly={false}
                      key={message.id}
                      message={message}
                      onRegenerateTruncated={regenerateTruncated}
                      regenerate={regenerate}
                      requiresScrollPadding={false}
                      setMessages={setMessages}
                      submitUserInputAnswer={submitUserInputAnswer}
                      vote={undefined}
                    />
                  ))}
                  {liveRemoteAssistantMessage ? (
                    <PreviewMessage
                      addToolApprovalResponse={addToolApprovalResponse}
                      allMessages={[...messages, liveRemoteAssistantMessage]}
                      chatId={effectiveRemoteChatId ?? chatId}
                      isLoading={remoteLiveStream.status === "running"}
                      isReadonly={false}
                      key={liveRemoteAssistantMessage.id}
                      message={liveRemoteAssistantMessage}
                      onRegenerateTruncated={regenerateTruncated}
                      regenerate={regenerate}
                      requiresScrollPadding={false}
                      setMessages={setMessages}
                      submitUserInputAnswer={submitUserInputAnswer}
                      vote={undefined}
                    />
                  ) : null}
                  {(status === "submitted" &&
                    messages.at(-1)?.role !== "assistant") ||
                  (isRemoteRunning && !liveRemoteAssistantMessage) ? (
                    <ThinkingMessage />
                  ) : null}
                  {!isRunning &&
                  (errorMessage || state.run?.status === "failed") &&
                  !(messages.at(-1)?.parts ?? []).some(
                    (part) => (part as { type?: string }).type === "error"
                  ) ? (
                    <div
                      className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
                      data-testid="agent-error-banner"
                      role="alert"
                    >
                      <span className="min-w-0 break-words">
                        {errorMessage ??
                          state.run?.error ??
                          MAI_SERVER_DIFFICULTIES_MESSAGE}
                      </span>
                      <button
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-destructive/30 bg-background/60 px-2.5 py-1 font-medium text-xs text-destructive transition-colors hover:bg-destructive/15"
                        onClick={handleRetryLastTurn}
                        type="button"
                      >
                        <RefreshCwIcon className="size-3.5" />
                        Régénérer
                      </button>
                    </div>
                  ) : null}
                  {isHydrating && messages.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Chargement de la conversation…
                    </p>
                  ) : null}
                  {executePlanButton}
                </>
              )}
            </div>

            {showHome ? (
              <div className="flex min-h-full flex-col">
                <AgentHome
                  capabilities={capabilities}
                  executionTarget={executionTarget}
                  executionTargetLocked={false}
                  flags={flags}
                  isRunning={isRunning || Boolean(remoteRunState?.submitting)}
                  mode={mode}
                  modelCompatibilityKnown={Boolean(currentEntry)}
                  modelId={currentModelId}
                  modelIsCompatible={currentModelIsAgentCompatible}
                  models={models}
                  modeSwitcher={
                    <HomeModeSwitcher
                      mode={mode}
                      onBlockedAgentSelect={onBlockedAgentSelect}
                      onModeChange={(next) => {
                        const knownTier =
                          flagsTier ??
                          (isSettingsTierLoaded
                            ? isSettingsFree
                              ? "free"
                              : "paid"
                            : null);
                        const probe = resolveChatExperience({
                          agentEnabled: flags["agent.enabled"],
                          isDesktop,
                          mode: next,
                          tier: knownTier,
                        });
                        if (probe.status === "blocked") {
                          onBlockedAgentSelect?.();
                          return;
                        }
                        // Le `router.push("/")` ci-dessous change de `chatId`,
                        // ce qui déclencherait les deux effets de purge du
                        // brouillon. On le déclare à l'avance : ce changement de
                        // `chatId` est une bascule de mode, pas un changement de
                        // conversation, et le prompt saisi doit survivre au
                        // retour en mode Chat. Voir hooks/use-shared-draft.tsx.
                        if (!isNewChat && next !== mode) {
                          requestPreserveDraft();
                        }
                        setMode(next);
                        if (!isNewChat && next !== mode) {
                          router.push("/");
                        }
                      }}
                    />
                  }
                  onExecutionTargetChange={setExecutionTarget}
                  onModelChange={(nextModelId) => {
                    setCurrentModelId(nextModelId);
                    if (executionTarget.kind === "device") {
                      void syncRemoteModelAndEffort(
                        nextModelId,
                        options.reasoningLevel ?? defaultReasoningLevel
                      );
                    }
                  }}
                  onOptionsChange={handleOptionsChange}
                  onProjectChange={(next) => {
                    setProject(next);
                    handleOptionsChange({ projectId: next?.id ?? null });
                  }}
                  onSlashSideEffect={slashSideEffects}
                  onStop={stopRun}
                  onSubmit={handleSubmit}
                  options={options}
                  project={project}
                />
              </div>
            ) : null}
          </div>

          {showHome ? null : (
            <div className="relative z-30 shrink-0 border-t border-border/10 bg-background px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:px-4">
              <div className="mx-auto w-full max-w-3xl">{composer}</div>
            </div>
          )}
        </div>

        {/* Panneau latéral droit Appareil local (desktop) */}
        {executionTarget.kind === "device" && remoteDrawerOpen ? (
          <aside
            aria-label="Espace de travail appareil local"
            className="hidden h-full w-[420px] shrink-0 flex-col border-l border-border/50 bg-card/40 lg:flex xl:w-[460px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-2.5">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                <LaptopIcon className="size-4 text-muted-foreground" />
                {executionTarget.deviceName} · Espace local
              </span>
              <Button
                aria-label="Fermer le panneau appareil"
                onClick={() => setRemoteDrawerOpen(false)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden p-4">
              <RemoteWorkspaceDrawer
                artifacts={remoteLiveStream.artifacts}
                canControlRemote={!isSettingsFree}
                deviceId={executionTarget.deviceId}
                deviceName={executionTarget.deviceName}
                deviceOnline={
                  (devicesListData?.devices.find(
                    (d) => d.id === executionTarget.deviceId
                  )?.status ?? "online") !== "offline"
                }
                directory={executionTarget.directory}
                liveShells={remoteLiveStream.shells}
                liveTools={remoteLiveStream.tools}
                onRunCommand={(name, args) =>
                  sendRemoteCommandOrPrompt({
                    command: { name, text: args },
                    prompt: `/${name}${args ? ` ${args}` : ""}`,
                  })
                }
              />
            </div>
          </aside>
        ) : null}

        {/* Tiroir Appareil local superposé (mobile / tablette) */}
        {executionTarget.kind === "device" && remoteDrawerOpen ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-background/60 backdrop-blur-xs lg:hidden">
            <aside
              aria-label="Espace de travail appareil local"
              className="flex h-full w-full max-w-md flex-col border-l border-border/60 bg-background shadow-xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                  <LaptopIcon className="size-4 text-muted-foreground" />
                  {executionTarget.deviceName} · Espace local
                </span>
                <Button
                  aria-label="Fermer le panneau appareil"
                  onClick={() => setRemoteDrawerOpen(false)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon className="size-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
                <RemoteWorkspaceDrawer
                  artifacts={remoteLiveStream.artifacts}
                  canControlRemote={!isSettingsFree}
                  deviceId={executionTarget.deviceId}
                  deviceName={executionTarget.deviceName}
                  deviceOnline={
                    (devicesListData?.devices.find(
                      (d) => d.id === executionTarget.deviceId
                    )?.status ?? "online") !== "offline"
                  }
                  directory={executionTarget.directory}
                  liveShells={remoteLiveStream.shells}
                  liveTools={remoteLiveStream.tools}
                  onRunCommand={(name, args) =>
                    sendRemoteCommandOrPrompt({
                      command: { name, text: args },
                      prompt: `/${name}${args ? ` ${args}` : ""}`,
                    })
                  }
                />
              </div>
            </aside>
          </div>
        ) : null}

        {/* Panneau latéral droit VM (desktop) */}
        {vmPanelOpen ? (
          <aside
            aria-label="Machine virtuelle cloud"
            className="hidden h-full w-[420px] shrink-0 flex-col border-l border-border/50 bg-card/40 lg:flex xl:w-[460px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-2.5">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                <TerminalIcon className="size-4 text-muted-foreground" />
                Terminal VM
              </span>
              <Button
                aria-label="Fermer le panneau Machine virtuelle"
                onClick={closeVmPanel}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden p-4">
              <ComputerWorkspacePanel
                apiBase="/api/computer"
                chatId={isNewChat ? undefined : chatId}
                isFree={isSettingsFree}
                onLiveChange={setVmLiveFromPanel}
                readOnly={isPlanMode}
                variant="sidebar"
              />
            </div>
          </aside>
        ) : null}

        {/* Tiroir VM superposé (mobile / tablette) */}
        {vmPanelOpen ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-background/60 backdrop-blur-xs lg:hidden">
            <aside
              aria-label="Machine virtuelle cloud"
              className="flex h-full w-full max-w-md flex-col border-l border-border/60 bg-background shadow-xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                  <TerminalIcon className="size-4 text-muted-foreground" />
                  Terminal VM
                </span>
                <Button
                  aria-label="Fermer le panneau Machine virtuelle"
                  onClick={closeVmPanel}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon className="size-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
                <ComputerWorkspacePanel
                  apiBase="/api/computer"
                  chatId={isNewChat ? undefined : chatId}
                  isFree={isSettingsFree}
                  onLiveChange={setVmLiveFromPanel}
                  readOnly={isPlanMode}
                  variant="sidebar"
                />
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from "react";
import type { AgentStreamState } from "@/components/agent/agent-stream-provider";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import type {
  AgentRequestOptions,
  AgentRunHistoryPayload,
} from "@/hooks/use-agent-chat";
import type { ProjectLite } from "@/hooks/use-projects";
import type { AgentRunRecord, AgentRunUsage } from "@/lib/agent/types";
import type { ReasoningLevel } from "@/lib/ai/registry/reasoning";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import type { ChatMessage } from "@/lib/types";
import {
  type ChatRecordMeta,
  type DeviceSummary,
  type RemoteRunState,
  toStepEvent,
  toToolActivity,
} from "./adapters";

/**
 * Effets de synchronisation de la coquille Agent : hydratation du projet,
 * de la cible d'exécution et du dernier run, purge à la navigation et
 * lancement automatique d'un plan basculé vers Agent.
 */
export function useAgentShellHydration({
  activeAgentId,
  allProjects,
  chatId,
  chatRecord,
  devices,
  history,
  hydratedRunIdRef,
  isNewChat,
  isPlanMode,
  isRunning,
  notifyBrowser,
  reset,
  setExecutionTarget,
  setOptions,
  setProject,
  showPlanPref,
  state,
}: {
  activeAgentId: string | null;
  allProjects: ProjectLite[];
  chatId: string;
  chatRecord?: ChatRecordMeta;
  devices?: DeviceSummary[];
  history?: AgentRunHistoryPayload;
  hydratedRunIdRef: MutableRefObject<string | null>;
  isNewChat: boolean;
  isPlanMode: boolean;
  isRunning: boolean;
  notifyBrowser?: boolean;
  reset: (next?: AgentStreamState) => void;
  setExecutionTarget: Dispatch<SetStateAction<SelectedExecutionTarget>>;
  setOptions: Dispatch<SetStateAction<AgentRequestOptions>>;
  setProject: Dispatch<SetStateAction<ProjectLite | null>>;
  showPlanPref?: boolean;
  state: AgentStreamState;
}) {
  // Préférence « afficher le plan dès l'ouverture » appliquée une seule fois.
  const prefsImportees = useRef(false);
  useEffect(() => {
    if (prefsImportees.current || showPlanPref === undefined) return;
    prefsImportees.current = true;
    if (showPlanPref) {
      setOptions((current) =>
        current.tasksEnabled ? current : { ...current, tasksEnabled: true }
      );
    }
  }, [setOptions, showPlanPref]);

  // Alerte navigateur en fin de run quand l'onglet est masqué.
  const statutPrecedent = useRef<string | null>(null);
  useEffect(() => {
    const statut = state.run?.status;
    const precedent = statutPrecedent.current;
    statutPrecedent.current = statut ?? null;
    if (
      precedent === "running" &&
      (statut === "completed" || statut === "failed") &&
      document.hidden &&
      notifyBrowser &&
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
  }, [notifyBrowser, state.run?.status]);

  // Synchronise la persona partagée avec le Chat sans écraser au premier envoi.
  useEffect(() => {
    setOptions((current) =>
      current.assistantId === activeAgentId
        ? current
        : { ...current, assistantId: activeAgentId }
    );
  }, [activeAgentId, setOptions]);

  // Hydratation de la cible d'exécution depuis la conversation persistée.
  useEffect(() => {
    if (isNewChat || !chatRecord) {
      return;
    }
    if (
      chatRecord.executionTarget === "device" &&
      chatRecord.executionDeviceId &&
      chatRecord.executionDirectory
    ) {
      const matched = devices?.find(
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
  }, [chatRecord, devices, isNewChat, setExecutionTarget]);

  // Hydratation du projet depuis la conversation persistée.
  const hydratedProjectIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!chatRecord || hydratedProjectIdRef.current !== undefined) {
      return;
    }
    const storedProjectId = chatRecord.projectId ?? null;
    hydratedProjectIdRef.current = storedProjectId;
    if (!storedProjectId) {
      return;
    }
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
  }, [allProjects, chatId, chatRecord, setOptions, setProject]);

  // Reprise de la timeline après refresh depuis l'historique serveur.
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
  }, [history, hydratedRunIdRef, isPlanMode, isRunning, reset, state.run]);
}

export function useAgentShellNavigationAndAutoRun({
  chatId,
  chatRecord,
  clearErrorMessage,
  clearQueueRef,
  currentModelId,
  defaultReasoningLevel,
  executionTargetKind,
  hydratedRunIdRef,
  isHydrating,
  isNewChat,
  isPlanMode,
  isRunning,
  messages,
  optionsReasoningLevel,
  pendingCreatedRemoteChatIdRef,
  regenerate,
  reset,
  resetEpoch,
  resetRemoteStream,
  sendRemoteCommandOrPrompt,
  setExecutionTarget,
  setOptions,
  setRemoteRunState,
  setResumeFromRunId,
  stopRun,
}: {
  chatId: string;
  chatRecord?: ChatRecordMeta;
  clearErrorMessage: () => void;
  clearQueueRef: MutableRefObject<(() => void) | null>;
  currentModelId: string;
  defaultReasoningLevel: ReasoningLevel;
  executionTargetKind: SelectedExecutionTarget["kind"];
  hydratedRunIdRef: MutableRefObject<string | null>;
  isHydrating: boolean;
  isNewChat: boolean;
  isPlanMode: boolean;
  isRunning: boolean;
  messages: ChatMessage[];
  optionsReasoningLevel: ReasoningLevel | null | undefined;
  pendingCreatedRemoteChatIdRef: MutableRefObject<string | null>;
  regenerate: (params?: { body?: Record<string, unknown> }) => void;
  reset: (next?: AgentStreamState) => void;
  resetEpoch: number;
  resetRemoteStream: () => void;
  sendRemoteCommandOrPrompt: (params: {
    prompt: string;
    skipPersistUserMessage?: boolean;
  }) => Promise<void>;
  setExecutionTarget: Dispatch<SetStateAction<SelectedExecutionTarget>>;
  setOptions: Dispatch<SetStateAction<AgentRequestOptions>>;
  setRemoteRunState: Dispatch<SetStateAction<RemoteRunState | null>>;
  setResumeFromRunId: Dispatch<SetStateAction<string | null>>;
  stopRun: () => Promise<void>;
}) {
  // Purge à « Nouvelle discussion ».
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
    clearQueueRef.current?.();
    clearErrorMessage();
    setResumeFromRunId(null);
    setExecutionTarget({ kind: "cloud" });
    setRemoteRunState(null);
    resetRemoteStream();
  }, [
    clearErrorMessage,
    clearQueueRef,
    isRunning,
    reset,
    resetEpoch,
    resetRemoteStream,
    setExecutionTarget,
    setRemoteRunState,
    setResumeFromRunId,
    stopRun,
  ]);

  // Purge lors d'un changement de conversation ou retour sur `/`.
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
      clearQueueRef.current?.();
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
    clearQueueRef,
    hydratedRunIdRef,
    isNewChat,
    isRunning,
    pendingCreatedRemoteChatIdRef,
    reset,
    resetRemoteStream,
    setExecutionTarget,
    setRemoteRunState,
    setResumeFromRunId,
    stopRun,
  ]);

  // Lancement automatique d'un plan basculé depuis le mode Plan vers Agent.
  const autoRunTriggeredForChatRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      isPlanMode ||
      isNewChat ||
      isHydrating ||
      isRunning ||
      !chatRecord ||
      messages.length !== 1 ||
      messages[0]?.role !== "user" ||
      autoRunTriggeredForChatRef.current === chatId
    ) {
      return;
    }
    if (
      chatRecord.executionTarget === "device" &&
      executionTargetKind !== "device"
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
    if (chatRecord.executionTarget === "device") {
      const firstUserText = (messages[0]?.parts ?? [])
        .filter(
          (p): p is { text: string; type: "text" } =>
            p.type === "text" && typeof p.text === "string"
        )
        .map((p) => p.text)
        .join("\n")
        .trim();
      if (firstUserText) {
        void sendRemoteCommandOrPrompt({
          prompt: firstUserText,
          skipPersistUserMessage: true,
        });
      }
      return;
    }
    setOptions((current) => ({
      ...current,
      enabledCategories: null,
      tasksEnabled: true,
      toolMode: "auto",
    }));
    hydratedRunIdRef.current = null;
    reset({
      artifacts: [],
      plan: null,
      run: {
        model: currentModelId,
        reasoningLevel: optionsReasoningLevel ?? defaultReasoningLevel,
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
    chatRecord,
    currentModelId,
    defaultReasoningLevel,
    executionTargetKind,
    hydratedRunIdRef,
    isHydrating,
    isNewChat,
    isPlanMode,
    isRunning,
    messages,
    optionsReasoningLevel,
    regenerate,
    reset,
    sendRemoteCommandOrPrompt,
    setOptions,
  ]);
}

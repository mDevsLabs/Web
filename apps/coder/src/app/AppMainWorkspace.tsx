import type { editor as MonacoEditorNS } from "monaco-editor";
import {
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { workspaceRelPathsEqual } from "../agentFileChangesFromGit";
import { hashAgentAssistantContent } from "../agentFileChangesPersist";
// modelCatalog types are re-exported via useSettings hook return type
import type { ComposerMode } from "../ComposerPlusMenu";
import { writeStoredColorMode } from "../colorMode";
import {
  getLeadingWizardCommand,
  newSegmentId,
  segmentsToWireText,
  segmentsTrimmedEmpty,
} from "../composerSegments";
import type {
  AgentPendingPatch,
  AutoUpdateStatus,
  ChatPlanExecutePayload,
  TurnTokenUsage,
} from "../ipcTypes";
import { pendingPlanQuestionFromMessages } from "../planParser";
import {
  ALL_SETTINGS_NAV_IDS,
  type SettingsNavId,
} from "../SettingsPage";
import { type AtComposerSlot } from "../useComposerAtMention";
import { MessagesScrollSync } from "./MessagesScrollSync";
import { isEditableDomTarget, useAppShortcuts } from "./useAppShortcuts";
import { useComposerInteractions } from "./useComposerInteractions";

const EMPTY_AGENT_PENDING_PATCHES: AgentPendingPatch[] = [];
const EMPTY_SNAPSHOT_PATHS: ReadonlySet<string> = new Set<string>();

const CAPTURE_ANALYSIS_MODE_LABELS: Record<string, string> = {
  "api-reverse": "API reverse",
  auto: "Auto-detect",
  "crypto-reverse": "Crypto reverse",
  performance: "Performance",
  "security-audit": "Security audit",
};

function safeHostFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

import { AppProvider } from "../AppContext";
import type { AgentUserInputRequest } from "../agentSessionTypes";
import { AppShellMenubar } from "./AppShellMenubar";
import { AppShellOverlays } from "./AppShellOverlays";
import { AppWorkspaceWelcome } from "./AppWorkspaceWelcome";
import {
  useAppShellChromeCore,
  useAppShellChromeLayout,
  useAppShellChromeTheme,
  useAppShellGitActions,
  useAppShellGitFiles,
  useAppShellGitMeta,
  useAppShellSettings,
  useAppShellWorkspace,
} from "./appShellContexts";
import { runDesktopShellInit } from "./desktopShellInit";
import { ShellWorkspaceGrid } from "./ShellWorkspaceGrid";
import {
  clampSidebarLayout,
  readSidebarLayout,
  type ShellLayoutMode,
} from "./shellLayoutStorage";
import { displayThreadTitle } from "./threadRowUi";
import {
  useMainWorkspaceComposerAndThreads,
} from "./useMainWorkspaceComposerAndThreads";
import { useMainWorkspaceFilePreviewActions } from "./useMainWorkspaceFilePreviewActions";
import { useMainWorkspaceGitCommit } from "./useMainWorkspaceGitCommit";
import { useMainWorkspaceLifecycle } from "./useMainWorkspaceLifecycle";
import {
  buildAgentPlanSummaryCard,
  useMainWorkspaceShellProps,
} from "./useMainWorkspaceShellProps";
import { useMainWorkspaceThreadsAndWorkspaces } from "./useMainWorkspaceThreadsAndWorkspaces";
import {
  readStoredWorkspaceLauncher,
  type WorkspaceLauncherTool,
  workspaceLauncherLabel,
} from "./workspaceLaunchers";
import type { ComposerAnchorSlot } from "../ChatComposer";
import { ComposerActionsProvider } from "../ComposerActionsContext";
import { useAgentChatPanelProps } from "../hooks/useAgentChatPanelProps";
import { useAgentFileReview } from "../hooks/useAgentFileReview";
import { useAgentLeftSidebarProps } from "../hooks/useAgentLeftSidebarProps";
import { useAgentPatchActions } from "../hooks/useAgentPatchActions";
import { useAgentRightSidebarProps } from "../hooks/useAgentRightSidebarProps";
import { useAgentSession } from "../hooks/useAgentSession";
import { useAgentSessionActions } from "../hooks/useAgentSessionActions";
import { useAgentSidebarFilePreview } from "../hooks/useAgentSidebarFilePreview";
import { useComposer } from "../hooks/useComposer";
import { useComposerAttachments } from "../hooks/useComposerAttachments";
import { useEditCommands } from "../hooks/useEditCommands";
import { useEditorCenterDerived } from "../hooks/useEditorCenterDerived";
import { useEditorMainPanelProps } from "../hooks/useEditorMainPanelProps";
import {
  clampEditorTerminalHeight,
  type EditorInlineDiffState,
  useEditorTabs,
} from "../hooks/useEditorTabs";
import { useFileOperations } from "../hooks/useFileOperations";
import { useLayoutWindows } from "../hooks/useLayoutWindows";
import { useMenubarMenuReducer } from "../hooks/useMenubarMenuReducer";
import { useMessagesScroll } from "../hooks/useMessagesScroll";
import { usePlanSystem } from "../hooks/usePlanSystem";
import { usePlanWizardActions } from "../hooks/usePlanWizardActions";
import { useResizeRails } from "../hooks/useResizeRails";
import { useSettingsPersistence } from "../hooks/useSettingsPersistence";
import {
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
} from "../hooks/useStreamingChat";
import { useTeamSession } from "../hooks/useTeamSession";
import { useTeamSessionActions } from "../hooks/useTeamSessionActions";
import { useThreadActions } from "../hooks/useThreadActions";
import { useThreads } from "../hooks/useThreads";
import { useUiZoom } from "../hooks/useUiZoom";
import { useWizardPending } from "../hooks/useWizardPending";
import { useWizardSends } from "../hooks/useWizardSends";
import { useWorkspaceActions } from "../hooks/useWorkspaceActions";
import { useWorkspaceExplorerActions } from "../hooks/useWorkspaceExplorerActions";
import { MaiAccountModal } from "../MaiAccountModal";
import { isPlanMdPath } from "../planExecutedKey";
import { ensureDraftHasLiveBlocks } from "../streamInflightSnapshot";
import { streamingStore } from "../streamingStore";
import { buildTeamWorkflowItems } from "../teamWorkflowItems";

type LayoutMode = ShellLayoutMode;
type AgentRightSidebarView =
  | "git"
  | "plan"
  | "file"
  | "team"
  | "browser"
  | "agents";
type EditorLeftSidebarView = "explorer" | "search" | "git";

import { hideBootSplash } from "../bootSplash";

type OnSendOptions = {
  threadId?: string;
  modeOverride?: ComposerMode;
  modelIdOverride?: string;
  planExecute?: ChatPlanExecutePayload;
  /** 非空时在本轮 stream 成功 done 后标记该计划文件已执行 Build */
  planBuildPathKey?: string;
};


function AppMainWorkspaceInner() {
  const { shell, t, setLocale, locale } = useAppShellChromeCore();
  const {
    ipcOk,
    setIpcOk,
    layoutPinnedBySurface,
    appSurface,
    shellLayoutStorageKey,
    sidebarLayoutStorageKey,
  } = useAppShellChromeLayout();
  const {
    colorMode,
    setColorMode,
    appearanceSettings,
    setAppearanceSettings,
    effectiveScheme,
    setTransitionOrigin,
    monacoChromeTheme,
  } = useAppShellChromeTheme();

  const {
    workspace,
    setWorkspace,
    workspaceFileListRef,
    ensureWorkspaceFileListLoaded,
    searchFiles,
    homeRecents,
    setHomeRecents,
    folderRecents,
    setFolderRecents,
    workspaceAliases,
    setWorkspaceAliases,
    hiddenAgentWorkspacePaths,
    setHiddenAgentWorkspacePaths,
    collapsedAgentWorkspacePaths,
    setCollapsedAgentWorkspacePaths,
  } = useAppShellWorkspace();

  const [atFileIndexReadyTick, setAtFileIndexReadyTick] = useState(0);
  useEffect(() => {
    const sub = shell?.subscribeWorkspaceFileIndexReady;
    if (!sub || !workspace) {
      return;
    }
    return sub((rootNorm) => {
      const a = workspace.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      const b = String(rootNorm)
        .replace(/\\/g, "/")
        .replace(/\/+$/, "")
        .toLowerCase();
      if (a === b) {
        setAtFileIndexReadyTick((k) => k + 1);
      }
    });
  }, [shell, workspace]);

  const { refreshGit, setGitActionError, setGitBranchPickerOpen } =
    useAppShellGitActions();
  const { gitStatusOk } = useAppShellGitMeta();
  const { gitChangedPaths, diffPreviews } = useAppShellGitFiles();

  /** Git 大对象经 ref 供长生命周期回调读取，避免 fullStatus 引用抖动连带 chat/composer props 失效 */
  const agentGitPackRef = useRef({
    diffPreviews,
    gitChangedPaths,
    gitStatusOk,
  });
  agentGitPackRef.current = { diffPreviews, gitChangedPaths, gitStatusOk };

  const {
    modelProviders,
    defaultModel,
    modelEntries,
    enabledModelIds,
    thinkingByModelId,
    setThinkingByModelId,
    providerIdentity,
    setProviderIdentity,
    hasSelectedModel,
    modelPickerItems,
    modelPillLabel,
    agentCustomization,
    refreshWorkspaceDiskSkills,
    mergedAgentCustomization,
    onChangeMergedAgentCustomization,
    editorSettings,
    setEditorSettings,
    mcpServers,
    setMcpServers,
    mcpStatuses,
    setMcpStatuses,
    settingsPageOpen,
    setSettingsPageOpen,
    settingsInitialNav,
    settingsOpenPending,
    openSettingsPageBase,
    onPickDefaultModel,
    onChangeModelEntries,
    onChangeModelProviders,
    onRefreshMcpStatuses,
    onStartMcpServer,
    onStopMcpServer,
    onRestartMcpServer,
    applyLoadedSettings,
    teamSettings,
    setTeamSettings,
    botIntegrations,
    setBotIntegrations,
    maiAccount,
    setMaiAccount,
    maiAccountModalOpen,
    openMaiAccountModal,
    closeMaiAccountModal,
  } = useAppShellSettings();

  const {
    threads,
    threadSearch,
    setThreadSearch,
    currentId,
    setCurrentId,
    currentIdRef,
    editingThreadId,
    setEditingThreadId,
    editingThreadTitleDraft,
    setEditingThreadTitleDraft,
    threadTitleDraftRef,
    threadTitleInputRef,
    confirmDeleteId,
    setConfirmDeleteId,
    confirmDeleteTimerRef,
    messages,
    setMessages,
    messagesRef,
    messagesThreadId,
    setMessagesThreadId,
    resendFromUserIndex,
    setResendFromUserIndex,
    resendIdxRef,
    threadNavigation,
    setThreadNavigation,
    skipThreadNavigationRecordRef,
    refreshThreads,
    refreshAgentSidebarThreads,
    sidebarThreadsByPathKey,
    loadMessages,
    cacheThreadStateForWorkspace,
    restoreThreadStateForWorkspace,
    getCachedThreadsForWorkspace,
    resetThreadState,
  } = useThreads(shell);

  /** onSelectThread 内读取最新值：工作区打开路径已 loadMessages 后避免同线程重复 IPC */
  const messagesThreadIdRef = useRef(messagesThreadId);
  messagesThreadIdRef.current = messagesThreadId;
  const [unreadAgentThreadIds, setUnreadAgentThreadIds] = useState<Set<string>>(
    () => new Set()
  );
  const markAgentThreadUnread = useCallback((threadId: string) => {
    setUnreadAgentThreadIds((prev) => {
      if (prev.has(threadId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(threadId);
      return next;
    });
  }, []);
  const clearAgentThreadUnread = useCallback((threadId: string) => {
    setUnreadAgentThreadIds((prev) => {
      if (!prev.has(threadId)) {
        return prev;
      }
      const next = new Set(prev);
      next.delete(threadId);
      return next;
    });
  }, []);
  useEffect(() => {
    const shellApi = window.maiShell;
    if (!shellApi) {
      return;
    }
    const count = unreadAgentThreadIds.size;
    void (
      shellApi.setUnreadBadgeCount?.(count) ??
      shellApi.invoke("app:setUnreadBadgeCount", count)
    ).catch(() => {});
  }, [unreadAgentThreadIds]);

  // 开发环境：记录阻塞主线程 ≥50ms 的任务（与窗口拖动卡顿强相关）
  useEffect(() => {
    if (!import.meta.env.DEV || typeof PerformanceObserver === "undefined") {
      return;
    }
    try {
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration < 50) {
            continue;
          }
          const lt = entry as PerformanceEntry & {
            attribution?: ReadonlyArray<{
              name?: string;
              containerType?: string;
            }>;
          };
          const attr = lt.attribution?.[0];
          console.warn(
            `[perf] longtask ${entry.duration.toFixed(0)}ms name=${entry.name}` +
              (attr?.name ? ` src=${attr.name}` : "")
          );
        }
      });
      obs.observe({
        buffered: true,
        type: "longtask",
      } as PerformanceObserverInit);
      return () => obs.disconnect();
    } catch {
      /* Long Task API 不可用 */
    }
  }, []);

  const [editingThreadWorkspacePath, setEditingThreadWorkspacePath] = useState<
    string | null
  >(null);
  // ─────────────────────────────────────────────────────────────────────────

  const {
    awaitingReply,
    streamingThreadId,
    setStreamingThreadId,
    thoughtSecondsByThread,
    subAgentBgToast,
    showTransientToast,
    beginStream,
    markFirstToken,
    recordThoughtSeconds,
    resetStreamingSession,
    clearInFlightIpcRouting,
    streamThreadRef,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    offThreadStreamDraftsRef,
    streamStartedAtRef,
    firstTokenAtRef,
    setStreaming,
    setAwaitingReply,
  } = useStreamingChat();
  const {
    applyTeamPayload,
    getTeamSession,
    setSelectedTask,
    clearTeamSession,
    clearPendingQuestion: clearTeamPendingQuestion,
    clearPendingUserInput: clearTeamPendingUserInput,
    abortTeamSession,
    startTeamSession,
    restoreTeamSession,
    markTeamPlanProposalDecided,
  } = useTeamSession();
  const {
    restoreAgentSession,
    clearAgentSession,
    setSelectedAgent,
    getAgentSession,
  } = useAgentSession();
  const {
    agentReviewPendingByThread,
    setAgentReviewPendingByThread,
    agentReviewBusy,
    setAgentReviewBusy,
    fileChangesDismissed,
    setFileChangesDismissed,
    fileChangesDismissedRef,
    dismissedFiles,
    setDismissedFiles,
    dismissedFilesRef,
    revertedFiles,
    setRevertedFiles,
    revertedFilesRef,
    revertedChangeKeys,
    setRevertedChangeKeys,
    revertedChangeKeysRef,
    revertableSnapshotPaths,
    setRevertableSnapshotPaths,
    revertableSnapshotPathsRef,
    revertNotice,
    setRevertNotice,
    agentFilePreview,
    setAgentFilePreview,
    agentFilePreviewBusyPatch,
    setAgentFilePreviewBusyPatch,
    agentFilePreviewRequestRef,
    clearAgentReviewForThread,
    resetAgentReviewState,
  } = useAgentFileReview();

  const agentReviewPendingByThreadRef = useRef(agentReviewPendingByThread);
  agentReviewPendingByThreadRef.current = agentReviewPendingByThread;

  const {
    setParsedPlan,
    planFilePath,
    setPlanFilePath,
    planFileRelPath,
    setPlanFileRelPath,
    executedPlanKeys,
    setExecutedPlanKeys,
    planQuestion,
    setPlanQuestion,
    planQuestionRequestId,
    setPlanQuestionRequestId,
    planQuestionDismissedByThreadRef,
    agentPlanBuildModelId,
    setAgentPlanBuildModelId,
    editorPlanBuildModelId,
    setEditorPlanBuildModelId,
    editorPlanReviewDismissed,
    setEditorPlanReviewDismissed,
    planTodoDraftOpen,
    planTodoDraftText,
    setPlanTodoDraftText,
    planTodoDraftInputRef,
    planBuildPendingMarkerRef,
    agentPlanPreviewMarkdown,
    agentPlanEffectivePlan,
    agentPlanPreviewTitle,
    agentPlanDocumentMarkdown,
    agentPlanGoalMarkdown,
    agentPlanTodos,
    agentPlanTodoDoneCount,
    agentPlanGoalSummary,
    hasAgentPlanSidebarContent,
    planReviewIsBuilt,
    getLatestAgentPlan,
    onPlanTodoToggle,
    onPlanAddTodo,
    onPlanAddTodoCancel,
    onPlanAddTodoSubmit,
    onPlanQuestionSkip: recordPlanQuestionDismissed,
    resetPlanState,
  } = usePlanSystem(
    shell,
    currentId,
    currentIdRef,
    messages,
    messagesThreadId,
    messagesRef,
    workspace,
    defaultModel
  );

  const [rootUserInputRequestsByThread, setRootUserInputRequestsByThread] =
    useState<Record<string, AgentUserInputRequest>>({});
  const { wizardPending, setWizardPending } = useWizardPending();
  const [agentRightSidebarOpen, setAgentRightSidebarOpen] = useState(false);
  const [agentRightSidebarView, setAgentRightSidebarView] =
    useState<AgentRightSidebarView>("git");
  const [commitMsg, setCommitMsg] = useState("");
  const [lastTurnUsage, setLastTurnUsage] = useState<TurnTokenUsage | null>(
    null
  );
  const [layoutSwitchPending] = useTransition();
  const [layoutSwitchTarget, setLayoutSwitchTarget] =
    useState<LayoutMode | null>(null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<AutoUpdateStatus | null>(
    null
  );
  useEffect(() => {
    if (plusMenuOpen || modelPickerOpen) {
      setGitBranchPickerOpen(false);
    }
  }, [plusMenuOpen, modelPickerOpen, setGitBranchPickerOpen]);
  useEffect(() => {
    const unsubscribe = shell?.subscribeAutoUpdateStatus?.((status) => {
      if (status?.state === "downloaded") {
        setUpdateStatus(status as AutoUpdateStatus);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, [shell]);
  const onInstallUpdate = useCallback(() => {
    shell?.invoke("auto-update:install").catch(() => {
      /* ignore */
    });
  }, [shell]);
  const onOpenUpdateFolder = useCallback(() => {
    shell?.invoke("auto-update:open-folder").catch(() => {
      /* ignore */
    });
  }, [shell]);
  const {
    composerSegments,
    setComposerSegments,
    inlineResendSegments,
    setInlineResendSegments,
    composerMode,
    setComposerMode,
    composerAttachErr,
    setStreamingThinking,
    setStreamingToolPreview,
    streamingToolPreviewClearTimerRef,
    setLiveAssistantBlocks,
    toolApprovalRequest,
    setToolApprovalRequest,
    mistakeLimitRequest,
    setMistakeLimitRequest,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    flashComposerAttachErr,
    resetComposerState,
  } = useComposer();
  useEffect(() => {
    if (composerMode === "team") {
      setModelPickerOpen(false);
    }
  }, [composerMode]);

  /** 切回仍在后台运行的线程时，恢复暂停态；若有离屏累积草稿则一并铺回 UI */
  const restoreInFlightThreadUiIfNeeded = useCallback(
    (threadId: string) => {
      if (ipcInFlightChatThreadIdRef.current !== threadId) {
        return;
      }
      const draft = offThreadStreamDraftsRef.current[threadId];
      if (draft) {
        streamingStore.flush();
        setStreaming(draft.streaming);
        setStreamingThinking(draft.streamingThinking);
        const normalized = ensureDraftHasLiveBlocks(draft);
        setLiveAssistantBlocks(() =>
          structuredClone(normalized.liveAssistantBlocks)
        );
        delete offThreadStreamDraftsRef.current[threadId];
      }
      setAwaitingReply(true);
      setStreamingThreadId(threadId);
    },
    [
      setStreaming,
      setStreamingThinking,
      setLiveAssistantBlocks,
      setAwaitingReply,
      setStreamingThreadId,
    ]
  );

  const clearPlanQuestion = useCallback(() => {
    setPlanQuestion(null);
    setPlanQuestionRequestId(null);
  }, [setPlanQuestion, setPlanQuestionRequestId]);

  const setRootUserInputRequest = useCallback(
    (threadId: string, request: AgentUserInputRequest | null) => {
      if (!threadId) {
        return;
      }
      setRootUserInputRequestsByThread((prev) => {
        if (!request) {
          if (!prev[threadId]) {
            return prev;
          }
          const next = { ...prev };
          delete next[threadId];
          return next;
        }
        return {
          ...prev,
          [threadId]: request,
        };
      });
    },
    []
  );

  const clearRootUserInputRequest = useCallback(
    (threadId?: string | null) => {
      if (!threadId) {
        setRootUserInputRequestsByThread({});
        return;
      }
      setRootUserInputRequest(threadId, null);
    },
    [setRootUserInputRequest]
  );

  const { sendMessage, abortActiveStream } = useStreamingChatControls({
    beginStream,
    clearAgentReviewForThread,
    clearInFlightIpcRouting,
    clearMistakeLimitRequest: () => setMistakeLimitRequest(null),
    clearPlanQuestion,
    clearRootUserInputRequest,
    clearStreamingToolPreviewNow,
    composerMode,
    currentId,
    defaultModel,
    flashComposerAttachErr,
    ipcInFlightChatThreadIdRef,
    loadMessages,
    modelEntries,
    offThreadStreamDraftsRef,
    planBuildPendingMarkerRef,
    refreshThreads,
    resendFromUserIndex,
    resetLiveAgentBlocks,
    resetStreamingSession,
    restoreAgentSession,
    setAwaitingReply,
    setComposerSegments,
    setCurrentId,
    setInlineResendSegments,
    setMessages,
    setResendFromUserIndex,
    setStreamingThinking,
    setStreamingThreadId,
    shell,
    startTeamSession,
    streamStartedAtRef,
    t,
    teamSettings,
  });

  useStreamingChatSubscription({
    applyTeamPayload,
    clearRootUserInputRequest,
    clearStreamingToolPreviewNow,
    composerMode,
    currentIdRef,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    loadMessages,
    markFirstToken,
    markThreadUnread: markAgentThreadUnread,
    offThreadStreamDraftsRef,
    planBuildPendingMarkerRef,
    recordThoughtSeconds,
    refreshThreads,
    resetLiveAgentBlocks,
    resetStreamingSession,
    restoreAgentSession,
    setAgentReviewPendingByThread,
    setDismissedFiles,
    setExecutedPlanKeys,
    setFileChangesDismissed,
    setLastTurnUsage,
    setLiveAssistantBlocks,
    setMessages,
    setMistakeLimitRequest,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    setPlanQuestion,
    setPlanQuestionRequestId,
    setRootUserInputRequest,
    setStreaming,
    setStreamingThinking,
    setStreamingToolPreview,
    setToolApprovalRequest,
    shell,
    showTransientToast,
    streamingToolPreviewClearTimerRef,
    streamThreadRef,
    t,
  });

  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() =>
    layoutPinnedBySurface && appSurface ? appSurface : "agent"
  );
  const [layoutWindowAvailability, setLayoutWindowAvailability] = useState<
    Record<LayoutMode, boolean>
  >({
    agent: false,
    editor: false,
  });
  const [editorLeftSidebarView, setEditorLeftSidebarView] =
    useState<EditorLeftSidebarView>("explorer");
  const [editorExplorerCollapsed, setEditorExplorerCollapsed] = useState(false);
  const [editorSidebarSearchQuery, setEditorSidebarSearchQuery] = useState("");
  const editorSidebarSearchInputRef = useRef<HTMLInputElement>(null);
  const editorExplorerScrollRef = useRef<HTMLDivElement>(null);
  const scrollEditorExplorerToTop = useCallback(() => {
    const node = editorExplorerScrollRef.current;
    if (!node) {
      return;
    }
    node.scrollTop = 0;
  }, []);
  const toggleEditorExplorerCollapsed = useCallback(() => {
    scrollEditorExplorerToTop();
    setEditorExplorerCollapsed((prev) => !prev);
    window.requestAnimationFrame(scrollEditorExplorerToTop);
  }, [scrollEditorExplorerToTop]);
  const [uiZoom, setUiZoom] = useState(1);
  const {
    openTabs,
    setOpenTabs,
    activeTabId,
    setActiveTabId,
    filePath,
    setFilePath,
    editorValue,
    setEditorValue,
    editorInlineDiffByPath,
    setEditorInlineDiffByPath,
    saveToastKey,
    setSaveToastKey,
    saveToastVisible,
    setSaveToastVisible,
    editorTerminalVisible,
    setEditorTerminalVisible,
    editorTerminalHeightPx,
    setEditorTerminalHeightPx,
    editorTerminalSessions,
    setEditorTerminalSessions,
    activeEditorTerminalId,
    setActiveEditorTerminalId,
    monacoEditorRef,
    editorLoadRequestRef,
    pendingEditorHighlightRangeRef,
    editorTerminalHeightLsKey,
  } = useEditorTabs({ isolatedEditorSurface: appSurface === "editor" });
  const monacoDiffChangeDisposableRef = useRef<{ dispose(): void } | null>(
    null
  );
  useEffect(() => () => monacoDiffChangeDisposableRef.current?.dispose(), []);

  const [workspaceToolsOpen, setWorkspaceToolsOpen] = useState(false);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [quickOpenSeed, setQuickOpenSeed] = useState("");

  useEffect(() => {
    if (!quickOpenOpen || !workspace) {
      return;
    }
    void ensureWorkspaceFileListLoaded();
  }, [quickOpenOpen, workspace, ensureWorkspaceFileListLoaded]);
  const [, setSidebarSearchDraft] = useState("");
  const editorTerminalCreateLockRef = useRef(false);
  const terminalMenuRef = useRef<HTMLDivElement>(null);
  const fileMenuRef = useRef<HTMLDivElement>(null);
  const editMenuRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const windowMenuRef = useRef<HTMLDivElement>(null);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const {
    fileMenuOpen,
    editMenuOpen,
    viewMenuOpen,
    windowMenuOpen,
    terminalMenuOpen,
    helpMenuOpen,
    menus: menubarMenus,
    toggleMenubarMenu,
    setMenubarMenu,
    setTerminalMenuOpen,
  } = useMenubarMenuReducer();
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [editorThreadHistoryOpen, setEditorThreadHistoryOpen] = useState(false);
  const [editorChatMoreOpen, setEditorChatMoreOpen] = useState(false);
  const editorHistoryMenuRef = useRef<HTMLDivElement>(null);
  const editorMoreMenuRef = useRef<HTMLDivElement>(null);
  const [homePath, setHomePath] = useState("");
  const [railWidths, setRailWidths] = useState(() => {
    const s = readSidebarLayout(sidebarLayoutStorageKey);
    return clampSidebarLayout(s.left, s.right);
  });
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  const onNewThreadRef = useRef<() => Promise<void>>(async () => {});
  const composerRichHeroRef = useRef<HTMLDivElement>(null);
  const composerRichBottomRef = useRef<HTMLDivElement>(null);
  const composerRichInlineRef = useRef<HTMLDivElement>(null);
  /** 底部 composer 测高延后到 rAF，避免与虚拟列表等同步读布局挤在同一任务里触发 forced reflow */
  const composerRichAutoHeightRafRef = useRef<number | null>(null);
  const inlineResendRootRef = useRef<HTMLDivElement | null>(null);
  const closeAtMenuLatestRef = useRef<() => void>(() => {});
  const plusAnchorHeroRef = useRef<HTMLDivElement>(null);
  const plusAnchorBottomRef = useRef<HTMLDivElement>(null);
  const plusAnchorInlineRef = useRef<HTMLDivElement>(null);
  const modelPillHeroRef = useRef<HTMLDivElement>(null);
  const modelPillBottomRef = useRef<HTMLDivElement>(null);
  const modelPillInlineRef = useRef<HTMLDivElement>(null);
  const composerGitBranchAnchorRef = useRef<HTMLButtonElement>(null);
  const [plusMenuAnchorSlot, setPlusMenuAnchorSlot] =
    useState<ComposerAnchorSlot>("bottom");
  const [modelPickerAnchorSlot, setModelPickerAnchorSlot] =
    useState<ComposerAnchorSlot>("bottom");

  const respondToolApproval = useCallback(
    async (approved: boolean) => {
      if (!shell) {
        return;
      }
      const req = toolApprovalRequest;
      if (!req) {
        return;
      }
      setToolApprovalRequest(null);
      try {
        await shell.invoke("agent:toolApprovalRespond", {
          approvalId: req.approvalId,
          approved,
        });
      } catch {
        /* ignore */
      }
    },
    [shell, toolApprovalRequest]
  );

  const respondMistakeLimit = useCallback(
    async (action: "continue" | "stop" | "hint", hint?: string) => {
      if (!shell) {
        return;
      }
      const req = mistakeLimitRequest;
      if (!req) {
        return;
      }
      setMistakeLimitRequest(null);
      try {
        await shell.invoke("agent:mistakeLimitRespond", {
          action,
          hint: hint ?? "",
          recoveryId: req.recoveryId,
        });
      } catch {
        /* ignore */
      }
    },
    [shell, mistakeLimitRequest]
  );

  useEffect(
    () => () => {
      if (streamingToolPreviewClearTimerRef.current !== null) {
        window.clearTimeout(streamingToolPreviewClearTimerRef.current);
      }
    },
    []
  );

  // writeComposerMode 已由 useComposer 内的 useEffect 自动处理，直接使用 setComposerMode
  const setComposerModePersist = setComposerMode;

  const openSettingsPage = useCallback(
    (nav: SettingsNavId) => {
      setModelPickerOpen(false);
      setPlusMenuOpen(false);
      openSettingsPageBase(nav);
    },
    [openSettingsPageBase]
  );

  const settingsNavIdSet = useMemo(
    () => new Set<string>(ALL_SETTINGS_NAV_IDS),
    []
  );

  useEffect(() => {
    const unsub = window.maiShell?.subscribeOpenSettingsNav?.((nav) => {
      if (typeof nav === "string" && settingsNavIdSet.has(nav)) {
        openSettingsPage(nav as SettingsNavId);
      }
    });
    return () => {
      unsub?.();
    };
  }, [openSettingsPage, settingsNavIdSet]);

  useEffect(() => {
    const unsub = window.maiShell?.subscribeTrayCommand?.((payload) => {
      const command = payload?.command;
      if (command === "newThread") {
        void onNewThreadRef.current();
        return;
      }
      if (command === "openSettings") {
        openSettingsPage("general");
      }
    });
    return () => {
      unsub?.();
    };
  }, [openSettingsPage]);

  const openBrowserSettingsPage = useCallback(() => {
    openSettingsPage("browser");
  }, [openSettingsPage]);

  const {
    agentSidebarWorkspaces,
    archivedThreads,
    quickOpenRecentFiles,
    threadsChrono,
    todayThreads,
    workspaceBasename,
  } = useMainWorkspaceThreadsAndWorkspaces({
    collapsedAgentWorkspacePaths,
    folderRecents,
    getCachedThreadsForWorkspace,
    hiddenAgentWorkspacePaths,
    layoutMode,
    openTabs,
    refreshAgentSidebarThreads,
    shell,
    sidebarThreadsByPathKey,
    t,
    threadSearch,
    threads,
    workspace,
    workspaceAliases,
  });

  const hasConversation = messages.length > 0 || awaitingReply;
  const normalizedEditorSidebarSearchQuery = editorSidebarSearchQuery
    .trim()
    .toLowerCase();
  const [editorSidebarSearchResults, setEditorSidebarSearchResults] = useState<
    {
      rel: string;
      fileName: string;
      dir: string;
      fileIndex: number;
      pathIndex: number;
    }[]
  >([]);
  useEffect(() => {
    if (!normalizedEditorSidebarSearchQuery) {
      setEditorSidebarSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const items = await searchFiles(
          normalizedEditorSidebarSearchQuery,
          [],
          120
        );
        if (cancelled) return;
        setEditorSidebarSearchResults(
          items.map((it) => ({
            dir: it.description,
            fileIndex: 0,
            fileName: it.label,
            pathIndex: 0,
            rel: it.path,
          }))
        );
      })();
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [normalizedEditorSidebarSearchQuery, searchFiles]);
  const editorSidebarSelectedRel = filePath.trim().replace(/\\/g, "/");
  const editorSidebarWorkspaceLabel = workspace
    ? workspaceBasename.toLocaleUpperCase()
    : t("app.noWorkspace");

  const canSendComposer = useMemo(
    () =>
      Boolean(maiAccount?.jwtToken) &&
      hasSelectedModel &&
      !segmentsTrimmedEmpty(composerSegments),
    [hasSelectedModel, composerSegments, maiAccount?.jwtToken]
  );
  const canSendInlineResend = useMemo(
    () =>
      Boolean(maiAccount?.jwtToken) &&
      hasSelectedModel &&
      !segmentsTrimmedEmpty(inlineResendSegments),
    [hasSelectedModel, inlineResendSegments, maiAccount?.jwtToken]
  );

  useEffect(() => {
    const unsub = window.maiShell?.subscribeComposerAppendDraft?.((payload) => {
      const rawText =
        typeof payload === "string"
          ? payload
          : payload &&
              typeof payload === "object" &&
              typeof payload.text === "string"
            ? payload.text
            : "";
      const text = rawText.replace(/\r/g, "").trim();
      if (!text) {
        return;
      }
      setComposerModePersist("agent");
      setComposerSegments((prev) => {
        const needsSeparator = segmentsToWireText(prev).trim().length > 0;
        return [
          ...prev,
          {
            id: newSegmentId(),
            kind: "text",
            text: `${needsSeparator ? "\n\n" : ""}${text}`,
          },
        ];
      });
      window.requestAnimationFrame(() => {
        (hasConversation
          ? composerRichBottomRef.current
          : composerRichHeroRef.current
        )?.focus();
      });
    });
    return () => {
      unsub?.();
    };
  }, [hasConversation, setComposerModePersist, setComposerSegments]);

  const currentThreadTitle = useMemo(() => {
    const thread = threads.find((x) => x.id === currentId);
    return thread
      ? displayThreadTitle(thread.title, t("app.threadUntitled"))
      : workspaceBasename;
  }, [threads, currentId, workspaceBasename, t]);

  const pendingAgentPatches = useMemo(() => {
    if (!currentId) {
      return EMPTY_AGENT_PENDING_PATCHES;
    }
    return agentReviewPendingByThread[currentId] ?? EMPTY_AGENT_PENDING_PATCHES;
  }, [currentId, agentReviewPendingByThread]);
  const canToggleTerminal = layoutMode === "editor" && !!workspace;
  const canToggleDiffPanel = layoutMode === "agent";
  const currentThreadIndex = currentId
    ? threadsChrono.findIndex((thread) => thread.id === currentId)
    : -1;
  const canGoPrevThread =
    currentThreadIndex >= 0 && currentThreadIndex < threadsChrono.length - 1;
  const canGoNextThread = currentThreadIndex > 0;
  const canGoBackThread = threadNavigation.index > 0;
  const canGoForwardThread =
    threadNavigation.index >= 0 &&
    threadNavigation.index < threadNavigation.history.length - 1;
  const activeDomEditable =
    typeof document !== "undefined" &&
    isEditableDomTarget(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
  const monacoTextFocused = Boolean(
    monacoEditorRef.current?.hasTextFocus?.() ||
      monacoEditorRef.current?.hasWidgetFocus?.()
  );
  const pageSelectionText =
    typeof window === "undefined"
      ? ""
      : (window.getSelection?.()?.toString().trim() ?? "");
  const canEditUndoRedo = monacoTextFocused || !!activeDomEditable;
  const canEditCut = monacoTextFocused || !!activeDomEditable;
  const canEditCopy =
    monacoTextFocused || !!activeDomEditable || pageSelectionText.length > 0;
  const canEditPaste = monacoTextFocused || !!activeDomEditable;
  const canEditSelectAll =
    monacoTextFocused || !!activeDomEditable || pageSelectionText.length > 0;

  useEffect(() => {
    document.body.style.zoom = String(uiZoom);
    return () => {
      document.body.style.zoom = "1";
    };
  }, [uiZoom]);

  const {
    workspaceMenuPath,
    workspaceMenuPosition,
    workspaceMenuRef,
    editingWorkspacePath,
    editingWorkspaceNameDraft,
    setEditingWorkspaceNameDraft,
    workspaceNameDraftRef,
    workspaceNameInputRef,
    closeWorkspaceMenu,
    openWorkspaceMenu,
    revealWorkspaceInOs,
    removeWorkspaceFromSidebar,
    beginWorkspaceAliasEdit,
    cancelWorkspaceAliasEdit,
    commitWorkspaceAliasEdit,
    handleWorkspacePrimaryAction,
  } = useWorkspaceActions({
    flashComposerAttachErr,
    setCollapsedAgentWorkspacePaths,
    setFolderRecents,
    setHiddenAgentWorkspacePaths,
    setHomeRecents,
    setWorkspaceAliases,
    shell,
    showTransientToast,
    t,
    workspaceAliases,
  });

  const activeWorkspaceMenuItem = useMemo(
    () =>
      agentSidebarWorkspaces.find((item) => item.path === workspaceMenuPath) ??
      null,
    [agentSidebarWorkspaces, workspaceMenuPath]
  );

  const {
    executeSkillCreatorSend,
    executeRuleWizardSend,
    executeSubagentWizardSend,
  } = useWizardSends({
    beginStream,
    clearAgentReviewForThread,
    clearStreamingToolPreviewNow,
    currentId,
    defaultModel,
    flashComposerAttachErr,
    loadMessages,
    refreshThreads,
    resetLiveAgentBlocks,
    resetStreamingSession,
    setComposerModePersist,
    setComposerSegments,
    setCurrentId,
    setMessages,
    setStreamingThinking,
    shell,
    t,
  });

  const {
    persistComposerAttachments,
    onChatPanelDropFiles,
    pickComposerImagesFromDialog,
    insertComposerSkillInvocation,
    toggleComposerMcpServerEnabled,
  } = useComposerAttachments({
    composerRichBottomRef,
    composerRichHeroRef,
    flashComposerAttachErr,
    mcpServers,
    plusMenuOpen,
    setComposerSegments,
    setMcpServers,
    setMcpStatuses,
    shell,
    t,
    workspace,
  });

  const {
    onApplyAgentPatchOne,
    onApplyAgentPatchesAll,
    onDiscardAgentReview,
    dismissAgentChangedFile,
    markAgentConversationChangeReverted,
    onKeepAllEdits,
    onRevertAllEdits,
    onKeepFileEdit,
    onRevertFileEdit,
    refreshRevertableSnapshots,
  } = useAgentPatchActions({
    agentGitPackRef,
    agentReviewPendingByThreadRef,
    clearAgentReviewForThread,
    composerMode,
    currentId,
    currentIdRef,
    dismissedFilesRef,
    fileChangesDismissedRef,
    loadMessages,
    messagesRef,
    refreshGit,
    revertableSnapshotPathsRef,
    revertedChangeKeysRef,
    revertedFilesRef,
    setAgentReviewBusy,
    setAgentReviewPendingByThread,
    setDismissedFiles,
    setFileChangesDismissed,
    setRevertableSnapshotPaths,
    setRevertedChangeKeys,
    setRevertedFiles,
    setRevertNotice,
    shell,
    t,
  });

  useEffect(() => {
    if (!shell) {
      setIpcOk(t("app.ipcBrowserOnly"));
      hideBootSplash();
      return;
    }
    void runDesktopShellInit({
      applyLoadedSettings,
      layoutPinnedBySurface,
      refreshGit,
      refreshThreads,
      setAppearanceSettings,
      setColorMode,
      setHomePath,
      setIpcOk,
      setLayoutMode,
      setLocale,
      setMcpServers,
      setMcpStatuses,
      setRailWidths,
      setWorkspace,
      shell,
      shellLayoutStorageKey,
      sidebarLayoutStorageKey,
      t,
    });
  }, [
    shell,
    refreshThreads,
    refreshGit,
    t,
    setLocale,
    layoutPinnedBySurface,
    shellLayoutStorageKey,
    sidebarLayoutStorageKey,
    setWorkspace,
    setHomePath,
    setRailWidths,
    setLayoutMode,
    applyLoadedSettings,
    setColorMode,
    setAppearanceSettings,
    setMcpServers,
    setMcpStatuses,
  ]);

  useEffect(() => {
    if (!shell?.subscribeThemeMode) {
      return;
    }
    return shell.subscribeThemeMode((payload) => {
      const next = (payload as { colorMode?: unknown } | null)?.colorMode;
      if (
        (next === "light" || next === "dark" || next === "system") &&
        next !== colorMode
      ) {
        setTransitionOrigin(undefined);
        setColorMode(next);
        writeStoredColorMode(next);
      }
    });
  }, [shell, setTransitionOrigin, colorMode]);

  useEffect(() => {
    if (layoutMode !== "editor" || editorLeftSidebarView !== "search") {
      return;
    }
    const id = window.setTimeout(
      () => editorSidebarSearchInputRef.current?.focus(),
      0
    );
    return () => window.clearTimeout(id);
  }, [layoutMode, editorLeftSidebarView]);

  // useLayoutEffect：与上方 agentWorkspaceOrder 同理，避免额外 paint 帧。
  useLayoutEffect(() => {
    setEditorExplorerCollapsed(false);
  }, [workspace]);

  useEffect(() => {
    if (
      layoutMode !== "editor" ||
      editorLeftSidebarView !== "explorer" ||
      editorExplorerCollapsed
    ) {
      return;
    }
    const id = window.requestAnimationFrame(scrollEditorExplorerToTop);
    return () => window.cancelAnimationFrame(id);
  }, [
    layoutMode,
    editorLeftSidebarView,
    editorExplorerCollapsed,
    workspace,
    scrollEditorExplorerToTop,
  ]);

  const clearPlanBuildPendingMarker = useCallback(() => {
    planBuildPendingMarkerRef.current = null;
  }, [planBuildPendingMarkerRef]);

  const {
    applyWorkspacePath,
    clearWorkspaceConversationState,
    onMessagesLoaded,
    openWorkspaceByPath,
  } = useMainWorkspaceLifecycle({
    awaitingReply,
    cacheThreadStateForWorkspace,
    cancelWorkspaceAliasEdit,
    clearPlanBuildPendingMarker,
    currentId,
    loadMessages,
    messages,
    messagesThreadId,
    refreshRevertableSnapshots,
    refreshThreads,
    resetAgentReviewState,
    resetComposerState,
    resetPlanState,
    resetStreamingSession,
    resetThreadState,
    restoreAgentSession,
    restoreInFlightThreadUiIfNeeded,
    restoreTeamSession,
    restoreThreadStateForWorkspace,
    setDismissedFiles,
    setFileChangesDismissed,
    setLastTurnUsage,
    setRevertNotice,
    setRevertedChangeKeys,
    setRevertedFiles,
    setWorkspace,
    setWorkspacePickerOpen,
    shell,
    workspace,
  });

  const { executeEditAction } = useEditCommands({
    flashComposerAttachErr,
    monacoEditorRef,
    shell,
    t,
  });

  // 优化的回调函数,避免 JSX 中创建内联函数
  const handleCloseWorkspacePicker = useCallback(
    () => setWorkspacePickerOpen(false),
    []
  );
  const handleCloseQuickOpen = useCallback(() => {
    setQuickOpenOpen(false);
    setQuickOpenSeed("");
  }, []);
  const handleCloseWorkspaceTools = useCallback(
    () => setWorkspaceToolsOpen(false),
    []
  );
  const handleCloseModelPicker = useCallback(
    () => setModelPickerOpen(false),
    []
  );
  const handleClosePlusMenu = useCallback(() => setPlusMenuOpen(false), []);
  const handleToggleFileMenu = useCallback(
    () => toggleMenubarMenu("file"),
    [toggleMenubarMenu]
  );
  const handleToggleEditMenu = useCallback(
    () => toggleMenubarMenu("edit"),
    [toggleMenubarMenu]
  );
  const handleCloseEditorChatMore = useCallback(
    () => setEditorChatMoreOpen(false),
    []
  );
  const handleOpenSettingsGeneral = useCallback(
    () => openSettingsPage("general"),
    [openSettingsPage]
  );
  const handleOpenSettingsModels = useCallback(
    () => openSettingsPage("models"),
    [openSettingsPage]
  );
  const handleOpenSettingsRules = useCallback(
    () => openSettingsPage("rules"),
    [openSettingsPage]
  );
  const handleOpenSettingsTools = useCallback(
    () => openSettingsPage("tools"),
    [openSettingsPage]
  );
  const handleOpenAutoUpdate = useCallback(
    () => openSettingsPage("autoUpdate"),
    [openSettingsPage]
  );

  const toggleSidebarVisibility = useCallback(() => {
    setLeftSidebarOpen((open) => !open);
  }, []);

  const toggleTerminalVisibility = useCallback(() => {
    if (layoutMode !== "editor" || !workspace) {
      return;
    }
    setEditorTerminalVisible((visible) => !visible);
  }, [layoutMode, workspace]);

  const openAgentRightSidebarView = useCallback(
    (view: AgentRightSidebarView) => {
      setAgentRightSidebarView(view);
      setAgentRightSidebarOpen(true);
    },
    []
  );

  const toggleAgentRightSidebarView = useCallback(
    (view: AgentRightSidebarView) => {
      if (agentRightSidebarOpen && agentRightSidebarView === view) {
        setAgentRightSidebarOpen(false);
        return;
      }
      setAgentRightSidebarView(view);
      setAgentRightSidebarOpen(true);
    },
    [agentRightSidebarOpen, agentRightSidebarView]
  );

  const toggleDiffPanelVisibility = useCallback(() => {
    if (layoutMode !== "agent") {
      return;
    }
    toggleAgentRightSidebarView("git");
  }, [layoutMode, toggleAgentRightSidebarView]);

  const launchWorkspaceWithTool = useCallback(
    async (
      tool: WorkspaceLauncherTool,
      options?: {
        relPath?: string;
        revealLine?: number;
        revealEndLine?: number;
      }
    ) => {
      if (!shell || !workspace) {
        flashComposerAttachErr(t("app.noWorkspace"));
        return;
      }
      try {
        const r = (await shell.invoke("workspace:openInExternalTool", {
          relPath: options?.relPath,
          revealEndLine: options?.revealEndLine,
          revealLine: options?.revealLine,
          tool,
        })) as {
          ok?: boolean;
          code?: string;
          error?: string;
        };
        if (!r?.ok) {
          if (r?.code === "tool-unavailable") {
            flashComposerAttachErr(
              t("app.workspaceLauncher.toolUnavailable", {
                app: workspaceLauncherLabel(t, tool),
              })
            );
            return;
          }
          if (r?.code === "no-workspace") {
            flashComposerAttachErr(t("app.noWorkspace"));
            return;
          }
          flashComposerAttachErr(
            r?.error ??
              t("app.workspaceLauncher.openFailed", {
                app: workspaceLauncherLabel(t, tool),
              })
          );
        }
      } catch (e) {
        flashComposerAttachErr(e instanceof Error ? e.message : String(e));
      }
    },
    [shell, workspace, flashComposerAttachErr, t]
  );

  const openAgentFilePreviewInWorkspaceLauncher = useCallback(
    (relPath: string, revealLine?: number, revealEndLine?: number) => {
      void launchWorkspaceWithTool(readStoredWorkspaceLauncher(), {
        relPath,
        revealEndLine,
        revealLine,
      });
    },
    [launchWorkspaceWithTool]
  );

  const {
    onNewThread,
    composerInvokeNewThread,
    onNewThreadForWorkspace,
    onSelectThread,
    goToPreviousThread,
    goToNextThread,
    goThreadBack,
    goThreadForward,
    commitThreadTitleEdit,
    cancelThreadTitleEdit,
    beginThreadTitleEdit,
    onDeleteThread,
  } = useThreadActions({
    awaitingReply,
    clearAgentSession,
    clearStreamingToolPreviewNow,
    clearTeamSession,
    closeWorkspaceMenu,
    composerRichBottomRef,
    composerRichHeroRef,
    confirmDeleteId,
    confirmDeleteTimerRef,
    currentId,
    currentIdRef,
    editingThreadId,
    editingThreadWorkspacePath,
    firstTokenAtRef,
    ipcInFlightChatThreadIdRef,
    loadMessages,
    messagesRef,
    messagesThreadIdRef,
    offThreadStreamDraftsRef,
    onMessagesLoaded,
    onNewThreadRef,
    openWorkspaceByPath,
    planQuestionDismissedByThreadRef,
    refreshThreads,
    resetLiveAgentBlocks,
    restoreInFlightThreadUiIfNeeded,
    setAgentFilePreview,
    setAwaitingReply,
    setComposerSegments,
    setConfirmDeleteId,
    setCurrentId,
    setEditingThreadId,
    setEditingThreadTitleDraft,
    setEditingThreadWorkspacePath,
    setEditorThreadHistoryOpen,
    setHiddenAgentWorkspacePaths,
    setInlineResendSegments,
    setLastTurnUsage,
    setMessages,
    setMessagesThreadId,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    setResendFromUserIndex,
    setStreaming,
    setStreamingThinking,
    setStreamingThreadId,
    setThreadNavigation,
    shell,
    sidebarThreadsByPathKey,
    skipThreadNavigationRecordRef,
    streamStartedAtRef,
    threadNavigation,
    threads,
    threadsChrono,
    threadTitleDraftRef,
    threadTitleInputRef,
    workspace,
  });

  const onSendRef = useRef<
    (textOverride?: string, opts?: OnSendOptions) => Promise<void>
  >(async () => {});

  onSendRef.current = async (textOverride?: string, opts?: OnSendOptions) => {
    const resendIdx = resendFromUserIndex;
    const segments =
      resendIdx === null ? composerSegments : inlineResendSegments;
    const fromSegments = segmentsToWireText(segments).trim();
    const text =
      resendIdx === null &&
      typeof textOverride === "string" &&
      textOverride.trim().length > 0
        ? textOverride.trim()
        : fromSegments;
    const targetThreadId = opts?.threadId ?? currentId;
    if (!shell || !targetThreadId) {
      return;
    }
    // Q4 : connexion mAI obligatoire — si non connecté, ouvrir le modal et bloquer l'envoi
    if (!maiAccount?.jwtToken) {
      openMaiAccountModal();
      flashComposerAttachErr(t("mai.notLoggedIn"));
      return;
    }

    const wizardSlug =
      resendIdx === null &&
      (typeof textOverride !== "string" || textOverride.trim().length === 0)
        ? getLeadingWizardCommand(composerSegments)
        : null;
    if (wizardSlug) {
      if (segmentsTrimmedEmpty(composerSegments)) {
        return;
      }
      /* 关闭 portaled 菜单（slash 等 z-index ~20001），否则会盖在内嵌向导上导致选项无法点击 */
      slashCommand.closeSlashMenu();
      atMention.closeAtMenu();
      setPlusMenuOpen(false);
      setModelPickerOpen(false);
      setWizardPending({
        kind: wizardSlug,
        tailSegments: composerSegments.slice(1),
        targetThreadId,
      });
      return;
    }

    if (!text) {
      return;
    }
    const effectiveModelId = (opts?.modelIdOverride ?? defaultModel).trim();
    if (!effectiveModelId) {
      flashComposerAttachErr(t("app.noModelSelected"));
      return;
    }
    await sendMessage(text, { ...opts, segments });
  };

  const onSend = useCallback(
    async (textOverride?: string, opts?: OnSendOptions) =>
      onSendRef.current(textOverride, opts),
    []
  );

  const composerInvokeSend = useCallback(() => {
    void onSend();
  }, [onSend]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ threadId?: string }>).detail;
      const threadId =
        typeof detail?.threadId === "string" ? detail.threadId : "";
      if (!threadId) return;
      void (async () => {
        try {
          await refreshThreads();
          setCurrentId(threadId);
          await loadMessages(threadId);
        } catch (err) {
          console.error("[focus-thread]", err);
        }
      })();
    };
    window.addEventListener("mai-coder:focusThread", handler);
    return () => {
      window.removeEventListener("mai-coder:focusThread", handler);
    };
  }, [refreshThreads, setCurrentId, loadMessages]);

  useEffect(() => {
    const unsub = window.maiShell?.subscribeCaptureAnalysisDispatch?.(
      (payload) => {
        const prompt =
          typeof payload?.prompt === "string" ? payload.prompt.trim() : "";
        if (!prompt || !shell) {
          return;
        }
        const mode = typeof payload?.mode === "string" ? payload.mode : "auto";
        const sourceUrl =
          typeof payload?.sourceUrl === "string" ? payload.sourceUrl : "";
        const host = sourceUrl ? safeHostFromUrl(sourceUrl) : "";
        const modeLabel = CAPTURE_ANALYSIS_MODE_LABELS[mode] ?? mode;
        const title = host
          ? `Capture · ${modeLabel} · ${host}`
          : `Capture · ${modeLabel}`;
        void (async () => {
          try {
            const created = (await shell.invoke("threads:create")) as {
              id: string;
            };
            if (!created?.id) return;
            await shell
              .invoke("threads:rename", created.id, title)
              .catch(() => {});
            setComposerModePersist("agent");
            setComposerSegments([]);
            setInlineResendSegments([]);
            setResendFromUserIndex(null);
            await refreshThreads();
            setCurrentId(created.id);
            await loadMessages(created.id);
            await shell
              .invoke("browserCapture:analysisRecord", {
                mode,
                sourceUrl,
                threadId: created.id,
                title,
              })
              .catch(() => {});
            window.requestAnimationFrame(() => {
              void onSend(prompt);
            });
          } catch (err) {
            console.error("[capture-analysis-dispatch]", err);
          }
        })();
      }
    );
    return () => {
      unsub?.();
    };
  }, [
    shell,
    refreshThreads,
    setCurrentId,
    loadMessages,
    setComposerModePersist,
    setComposerSegments,
    setInlineResendSegments,
    setResendFromUserIndex,
    onSend,
  ]);

  const onAbortRef = useRef<() => Promise<void>>(async () => {});

  onAbortRef.current = abortActiveStream;

  const onAbort = useCallback(async () => {
    if (currentId) {
      abortTeamSession(currentId);
    }
    return onAbortRef.current();
  }, [currentId, abortTeamSession]);

  // usePlanWizardActions 实际调用挪到下方 closeSettingsPage 解构之后

  useEffect(() => {
    if (!layoutSwitchPending) {
      setLayoutSwitchTarget(null);
    }
  }, [layoutSwitchPending]);

  const {
    onPersistLanguage,
    onChangeColorMode,
    refreshLayoutWindowAvailability,
    onChangeBotIntegrations,
    closeSettingsPage,
  } = useSettingsPersistence({
    agentCustomization,
    appearanceSettings,
    botIntegrations,
    colorMode,
    defaultModel,
    editorSettings,
    enabledModelIds,
    layoutMode,
    layoutPinnedBySurface,
    locale,
    mcpServers,
    modelEntries,
    modelProviders,
    providerIdentity,
    setBotIntegrations,
    setColorMode,
    setLayoutWindowAvailability,
    setSettingsPageOpen,
    setTransitionOrigin,
    shell,
    teamSettings,
    thinkingByModelId,
    workspace,
  });

  const {
    onPlanQuestionSubmit,
    onPlanQuestionSkip,
    onUserInputSubmit,
    onPlanBuild,
    onExecutePlanFromEditor,
    onPlanReviewClose,
    startSkillCreatorFlow,
  } = usePlanWizardActions({
    agentRightSidebarView,
    awaitingReply,
    clearRootUserInputRequest,
    clearStreamingToolPreviewNow,
    clearTeamPendingQuestion,
    clearTeamPendingUserInput,
    closeSettingsPage,
    composerMode,
    composerRichBottomRef,
    composerRichHeroRef,
    currentIdRef,
    editorValue,
    executedPlanKeys,
    filePath,
    firstTokenAtRef,
    getLatestAgentPlan,
    getTeamSession,
    hasConversation,
    layoutMode,
    loadMessages,
    onSend,
    planFilePath,
    planFileRelPath,
    planQuestion,
    planQuestionRequestId,
    recordPlanQuestionDismissed,
    refreshThreads,
    rootUserInputRequestsByThread,
    setAgentRightSidebarOpen,
    setAgentRightSidebarView,
    setAwaitingReply,
    setComposerModePersist,
    setComposerSegments,
    setCurrentId,
    setEditorPlanReviewDismissed,
    setInlineResendSegments,
    setLastTurnUsage,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    setPlanQuestion,
    setPlanQuestionRequestId,
    setResendFromUserIndex,
    setStreaming,
    setStreamingThinking,
    setStreamingThreadId,
    shell,
    showTransientToast,
    streamStartedAtRef,
    t,
    workspace,
  });

  const {
    onLoadFile,
    onSaveFile,
    openFileInTab,
    onCloseTab,
    onSelectTab,
    appendEditorTerminal,
    closeEditorTerminalPanel,
    closeWorkspaceFolder,
    fileMenuNewFile,
    fileMenuOpenFile,
    fileMenuOpenFolder,
    fileMenuSaveAs,
    fileMenuRevertFile,
    fileMenuCloseEditor,
    fileMenuNewWindow,
    fileMenuNewEditorWindow,
    fileMenuQuit,
    closeEditorTerminalSession,
    spawnEditorTerminal,
  } = useFileOperations({
    activeTabId,
    applyWorkspacePath,
    clearWorkspaceConversationState,
    currentId,
    editorLoadRequestRef,
    editorTerminalCreateLockRef,
    editorValue,
    filePath,
    gitChangedPaths,
    gitStatusOk,
    layoutMode,
    openTabs,
    pendingEditorHighlightRangeRef,
    refreshGit,
    refreshThreads,
    setActiveEditorTerminalId,
    setActiveTabId,
    setEditorInlineDiffByPath,
    setEditorTerminalSessions,
    setEditorTerminalVisible,
    setEditorValue,
    setFilePath,
    setLayoutMode,
    setOpenTabs,
    setSaveToastKey,
    setSaveToastVisible,
    setTerminalMenuOpen,
    setWorkspace,
    setWorkspacePickerOpen,
    shell,
    showTransientToast,
    t,
    workspace,
  });

  const openAgentSidebarFilePreview = useAgentSidebarFilePreview({
    agentFilePreviewRequestRef,
    agentGitPackRef,
    currentId,
    layoutMode,
    openFileInTab,
    setAgentFilePreview,
    setAgentRightSidebarOpen,
    setAgentRightSidebarView,
    shell,
  });

  useEffect(() => {
    if (isPlanMdPath(filePath.trim())) {
      setEditorPlanBuildModelId(defaultModel);
    }
  }, [filePath, defaultModel]);

  useEffect(() => {
    if (
      layoutMode !== "editor" ||
      composerMode !== "plan" ||
      awaitingReply ||
      !planFileRelPath
    ) {
      return;
    }
    const current = filePath.trim().replace(/\\/g, "/");
    const target = planFileRelPath.replace(/\\/g, "/");
    if (current === target) {
      return;
    }
    void openFileInTab(target);
  }, [
    layoutMode,
    composerMode,
    awaitingReply,
    planFileRelPath,
    filePath,
    openFileInTab,
  ]);

  useEffect(() => {
    if (!shell || !currentId) {
      setExecutedPlanKeys([]);
      return;
    }
    let cancelled = false;
    void shell.invoke("threads:getExecutedPlanKeys", currentId).then((r) => {
      if (cancelled) {
        return;
      }
      const rec = r as { ok?: boolean; keys?: string[] };
      setExecutedPlanKeys(rec.ok && Array.isArray(rec.keys) ? rec.keys : []);
    });
    return () => {
      cancelled = true;
    };
  }, [shell, currentId]);

  const { handleOpenAgentLayoutWindow, handleOpenEditorLayoutWindow } =
    useLayoutWindows({
      composerRichBottomRef,
      composerRichHeroRef,
      refreshLayoutWindowAvailability,
      setLayoutMode,
      shell,
      shellLayoutStorageKey,
    });

  const {
    composerExplorerOpenRel,
    goToLineInEditor,
    handleDeleteWorkspaceSkillDisk,
    handleOpenWorkspaceSkillFile,
    onAcceptAgentFilePreviewHunk,
    onAgentConversationOpenFile,
    onAtMentionFileChipPreview,
    onExplorerOpenFile,
    onRevertAgentFilePreviewHunk,
  } = useMainWorkspaceFilePreviewActions({
    agentFilePreview,
    currentId,
    dismissAgentChangedFile,
    flashComposerAttachErr,
    layoutMode,
    markAgentConversationChangeReverted,
    monacoEditorRef,
    openAgentSidebarFilePreview,
    openFileInTab,
    refreshGit,
    refreshWorkspaceDiskSkills,
    revertedChangeKeysRef,
    revertedFilesRef,
    setAgentFilePreviewBusyPatch,
    setLayoutMode,
    shell,
    t,
  });

  const teamSelectedTaskIdForCenter =
    getTeamSession(currentId)?.selectedTaskId ?? null;
  const {
    monacoDocumentPath,
    activeEditorInlineDiff,
    markdownPaneMode,
    setMarkdownPaneMode,
    markdownPreviewContent,
    monacoOriginalDocumentPath,
    editorPlanFileIsBuilt,
    showPlanFileEditorChrome,
    editorCenterPlanMarkdown,
    showEditorPlanDocumentInCenter,
    showEditorTeamWorkflowInCenter,
    editorCenterPlanCanBuild,
  } = useEditorCenterDerived({
    agentPlanEffectivePlan,
    agentPlanPreviewMarkdown,
    awaitingReply,
    composerMode,
    currentId,
    editorInlineDiffByPath,
    editorPlanBuildModelId,
    editorValue,
    executedPlanKeys,
    filePath,
    hasConversation,
    layoutMode,
    modelPickerItems,
    openTabs,
    setOpenTabs,
    t,
    teamSelectedTaskId: teamSelectedTaskIdForCenter,
    workspace,
  });

  useEffect(() => {
    if (!gitStatusOk) {
      return;
    }
    setEditorInlineDiffByPath((prev) => {
      let changed = false;
      const next: Record<string, EditorInlineDiffState> = {};
      for (const [path, state] of Object.entries(prev)) {
        if (
          state.reviewMode === "readonly" &&
          !gitChangedPaths.some((changedPath) =>
            workspaceRelPathsEqual(changedPath, path)
          )
        ) {
          changed = true;
          continue;
        }
        next[path] = state;
      }
      return changed ? next : prev;
    });
  }, [gitChangedPaths, gitStatusOk]);

  const teamSession = useMemo(
    () => getTeamSession(currentId),
    [getTeamSession, currentId]
  );
  const agentSession = useMemo(
    () => getAgentSession(currentId),
    [getAgentSession, currentId]
  );
  const activePlanQuestion = useMemo(
    () =>
      resendFromUserIndex === null
        ? composerMode === "team"
          ? (teamSession?.pendingQuestion ?? planQuestion)
          : planQuestion
        : null,
    [composerMode, teamSession, planQuestion, resendFromUserIndex]
  );
  const activeUserInputRequest = useMemo(
    () =>
      resendFromUserIndex === null
        ? composerMode === "team"
          ? (teamSession?.pendingUserInput ?? null)
          : currentId
            ? (rootUserInputRequestsByThread[currentId] ?? null)
            : null
        : null,
    [
      composerMode,
      currentId,
      resendFromUserIndex,
      rootUserInputRequestsByThread,
      teamSession,
    ]
  );
  const hasActiveTeamSidebarContent = useMemo(
    () =>
      composerMode === "team" && buildTeamWorkflowItems(teamSession).length > 0,
    [composerMode, teamSession]
  );

  const agentPlanSidebarAutopenRef = useRef(false);

  useEffect(() => {
    if (!defaultModel.trim() || !showEditorPlanDocumentInCenter) {
      return;
    }
    setEditorPlanBuildModelId((prev) => (prev.trim() ? prev : defaultModel));
  }, [defaultModel, showEditorPlanDocumentInCenter]);

  useEffect(() => {
    if (!hasAgentPlanSidebarContent) {
      agentPlanSidebarAutopenRef.current = false;
      return;
    }
    if (!agentPlanSidebarAutopenRef.current) {
      setAgentRightSidebarView("plan");
      setAgentRightSidebarOpen(true);
    }
    agentPlanSidebarAutopenRef.current = true;
  }, [hasAgentPlanSidebarContent]);

  useEffect(() => {
    if (agentRightSidebarView === "plan" && !hasAgentPlanSidebarContent) {
      setAgentRightSidebarOpen(false);
      setAgentRightSidebarView("git");
    }
  }, [agentRightSidebarView, hasAgentPlanSidebarContent]);

  useEffect(() => {
    if (agentRightSidebarView === "team" && !hasActiveTeamSidebarContent) {
      setAgentRightSidebarOpen(false);
      setAgentRightSidebarView(hasAgentPlanSidebarContent ? "plan" : "git");
    }
  }, [
    agentRightSidebarView,
    hasActiveTeamSidebarContent,
    hasAgentPlanSidebarContent,
  ]);

  useEffect(() => {
    if (!workspace && agentFilePreview) {
      setAgentFilePreview(null);
    }
    if (agentRightSidebarView === "file" && !agentFilePreview?.relPath) {
      setAgentRightSidebarView(hasAgentPlanSidebarContent ? "plan" : "git");
    }
  }, [
    agentFilePreview,
    agentRightSidebarView,
    hasAgentPlanSidebarContent,
    workspace,
  ]);
  const onMonacoMount = useCallback(
    (ed: MonacoEditorNS.IStandaloneCodeEditor) => {
      monacoDiffChangeDisposableRef.current?.dispose();
      monacoDiffChangeDisposableRef.current = null;
      monacoEditorRef.current = ed;
    },
    []
  );

  const onMonacoDiffMount = useCallback(
    (diffEditor: MonacoEditorNS.IStandaloneDiffEditor) => {
      monacoDiffChangeDisposableRef.current?.dispose();
      monacoDiffChangeDisposableRef.current = null;
      monacoEditorRef.current = diffEditor.getModifiedEditor();
    },
    []
  );

  const searchWorkspaceSymbolsFn = useCallback(
    async (query: string) => {
      if (!shell) {
        return [];
      }
      const r = (await shell.invoke("workspace:searchSymbols", query)) as {
        ok?: boolean;
        hits?: { name: string; path: string; line: number; kind: string }[];
      };
      return r.ok && Array.isArray(r.hits) ? r.hits : [];
    },
    [shell]
  );

  const openQuickOpen = useCallback((seed = "") => {
    setQuickOpenSeed(seed);
    setQuickOpenOpen(true);
  }, []);

  const focusSearchSidebarFromQuickOpen = useCallback((q: string) => {
    setSidebarSearchDraft(q);
    setQuickOpenSeed(`%${q}`);
    setQuickOpenOpen(true);
  }, []);

  const workspaceExplorerActions = useWorkspaceExplorerActions({
    activeTabId,
    appendEditorTerminal,
    clearStreamingToolPreviewNow,
    composerRichBottomRef,
    composerRichHeroRef,
    filePath,
    firstTokenAtRef,
    flashComposerAttachErr,
    loadMessages,
    openFileInTab,
    refreshGit,
    refreshThreads,
    resetLiveAgentBlocks,
    setActiveTabId,
    setAwaitingReply,
    setComposerSegments,
    setCurrentId,
    setEditorTerminalVisible,
    setEditorValue,
    setFilePath,
    setInlineResendSegments,
    setLastTurnUsage,
    setLayoutMode,
    setOpenTabs,
    setParsedPlan,
    setPlanFilePath,
    setPlanFileRelPath,
    setResendFromUserIndex,
    setStreaming,
    setStreamingThinking,
    setStreamingThreadId,
    shell,
    streamStartedAtRef,
    t,
    workspace,
  });

  useEffect(() => {
    if (!editorTerminalVisible || !workspace || layoutMode !== "editor") {
      return;
    }
    if (editorTerminalSessions.length > 0) {
      return;
    }
    void appendEditorTerminal();
  }, [
    editorTerminalVisible,
    workspace,
    layoutMode,
    editorTerminalSessions.length,
    appendEditorTerminal,
  ]);

  useEffect(() => {
    if (editorTerminalSessions.length === 0) {
      setActiveEditorTerminalId(null);
      return;
    }
    setActiveEditorTerminalId((cur) =>
      cur && editorTerminalSessions.some((s) => s.id === cur)
        ? cur
        : editorTerminalSessions[0]!.id
    );
  }, [editorTerminalSessions]);

  const {
    zoomInUi,
    zoomOutUi,
    resetUiZoom,
    toggleFullscreen,
    windowMenuMinimize,
    windowMenuToggleMaximize,
    windowMenuCloseWindow,
  } = useUiZoom({ setUiZoom, setWindowMaximized, shell });

  const onEditorTerminalSessionExit = useCallback(
    (id: string) => {
      setEditorTerminalSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (next.length === 0) {
          setEditorTerminalVisible(false);
        }
        return next;
      });
    },
    [setEditorTerminalSessions, setEditorTerminalVisible]
  );

  useEffect(() => {
    const entries: {
      id: "file" | "edit" | "view" | "window" | "terminal" | "help";
      ref: RefObject<HTMLDivElement | null>;
    }[] = [
      { id: "file", ref: fileMenuRef },
      { id: "edit", ref: editMenuRef },
      { id: "view", ref: viewMenuRef },
      { id: "window", ref: windowMenuRef },
      { id: "terminal", ref: terminalMenuRef },
      { id: "help", ref: helpMenuRef },
    ];
    const open = entries.find((e) => menubarMenus[e.id]);
    if (!open) {
      return;
    }
    const onDoc = (e: MouseEvent) => {
      if (open.ref.current?.contains(e.target as Node)) {
        return;
      }
      setMenubarMenu(open.id, false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menubarMenus, setMenubarMenu]);

  useEffect(() => {
    if (!windowMenuOpen || !shell) {
      return;
    }
    let cancelled = false;
    void shell.invoke("app:windowGetState").then((r) => {
      if (cancelled) {
        return;
      }
      const o = r as { ok?: boolean; maximized?: boolean };
      if (o?.ok && typeof o.maximized === "boolean") {
        setWindowMaximized(o.maximized);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [windowMenuOpen, shell]);

  useAppShortcuts({
    goToNextThread,
    goToPreviousThread,
    goThreadBack,
    goThreadForward,
    layoutMode,
    openQuickOpen,
    quickOpenOpen,
    resetUiZoom,
    toggleDiffPanelVisibility,
    toggleSidebarVisibility,
    toggleTerminalVisibility,
    workspace,
    zoomInUi,
    zoomOutUi,
  });

  useEffect(() => {
    const ed = monacoEditorRef.current;
    const range = pendingEditorHighlightRangeRef.current;
    if (!ed || !filePath.trim() || !range) {
      return;
    }
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          const model = ed.getModel();
          if (!model) {
            return;
          }
          const lc = model.getLineCount();
          const start = Math.max(1, Math.min(range.start, lc));
          const end = Math.max(start, Math.min(range.end, lc));
          /* 以读取区间的第一行为锚点（勿用区间中点），避免看起来像跳到末行 */
          ed.setPosition({ column: 1, lineNumber: start });
          ed.revealLineInCenter(start);
          const endCol = model.getLineMaxColumn(end);
          const decorations = ed.deltaDecorations(
            [],
            [
              {
                options: {
                  className: "ref-editor-highlight-line",
                  isWholeLine: true,
                  overviewRuler: { color: "rgba(212,175,55,0.6)", position: 1 },
                },
                range: {
                  endColumn: endCol,
                  endLineNumber: end,
                  startColumn: 1,
                  startLineNumber: start,
                },
              },
            ]
          );
          window.setTimeout(() => {
            try {
              ed.deltaDecorations(decorations, []);
            } catch {
              /* ignore */
            }
          }, 6500);
          pendingEditorHighlightRangeRef.current = null;
        } catch {
          /* 模型尚未就绪时忽略 */
        }
      });
    });
    return () => cancelAnimationFrame(id);
  }, [editorValue, filePath]);

  const composerRichSurface = useMemo(
    () => ({
      bottom: composerRichBottomRef,
      hero: composerRichHeroRef,
      inline: composerRichInlineRef,
    }),
    []
  );

  /** 勿每轮 render 新建箭头传入 slash/at hooks，否则 applySlashSelection/handle*KeyDown 全链抖动 → sharedComposerProps 永久失效 */
  const getComposerSegmentsSetter = useCallback(
    (slot: AtComposerSlot) =>
      slot === "inline" && resendIdxRef.current !== null
        ? setInlineResendSegments
        : setComposerSegments,
    [setInlineResendSegments, setComposerSegments]
  );
  const composerPlusSkills = useMemo(
    () =>
      (mergedAgentCustomization.skills ?? [])
        .filter(
          (skill) => skill.enabled !== false && skill.slug.trim().length > 0
        )
        .map((skill) => ({
          description:
            skill.description.trim() || skill.content.trim().slice(0, 140),
          id: skill.id,
          name: skill.name,
          slug: skill.slug.trim(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [mergedAgentCustomization.skills]
  );

  const { atMention, skillInvoke, slashCommand, syncComposerOverlays } =
    useComposerInteractions({
      atFileIndexReadyTick,
      composerPlusSkills,
      composerRichSurface,
      currentThreadTitle,
      editorSidebarSelectedRel,
      getComposerSegmentsSetter,
      gitChangedPaths,
      layoutMode,
      onAtMentionFileChipPreview,
      searchFiles,
      t,
      userCommands: mergedAgentCustomization.commands,
      workspaceOpen: !!workspace,
    });
  closeAtMenuLatestRef.current = atMention.closeAtMenu;

  useEffect(() => {
    if (resendFromUserIndex === null) {
      return;
    }
    const onDocPointerDown = (ev: PointerEvent) => {
      const t = ev.target;
      if (!(t instanceof Node)) {
        return;
      }
      if (inlineResendRootRef.current?.contains(t)) {
        return;
      }
      if (
        t instanceof Element &&
        t.closest(
          ".ref-at-menu, .ref-slash-menu, .ref-skill-menu, .ref-model-dd, .ref-plus-menu, .ref-plus-submenu"
        )
      ) {
        return;
      }
      closeAtMenuLatestRef.current();
      skillInvoke.closeSkillMenu();
      slashCommand.closeSlashMenu();
      composerRichInlineRef.current?.blur();
      setResendFromUserIndex(null);
      setInlineResendSegments([]);
    };
    document.addEventListener("pointerdown", onDocPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onDocPointerDown, true);
  }, [
    resendFromUserIndex,
    skillInvoke.closeSkillMenu,
    slashCommand.closeSlashMenu,
  ]);

  const { onCommit } = useMainWorkspaceGitCommit({
    agentGitPackRef,
    refreshGit,
    setCommitMsg,
    setGitActionError,
    shell,
    t,
  });

  /**
   * Plan：切回线程或 loadMessages 完成后，若最后一条仍是带 QUESTIONS 的助手消息则恢复弹窗。
   * 降级为 useEffect（不涉及 DOM 测量/同步布局），消除 messages 变化引起的额外同步 render 轮次。
   */
  useEffect(() => {
    if (!currentId || messagesThreadId !== currentId) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    /* Team 模式：澄清题由 IPC plan_question_request 驱动，勿按 Plan 逻辑清空 */
    if (composerMode === "team") {
      if (resendFromUserIndex !== null) {
        setPlanQuestion(null);
        setPlanQuestionRequestId(null);
      }
      return;
    }
    if (composerMode !== "plan") {
      if (resendFromUserIndex !== null || !planQuestionRequestId) {
        setPlanQuestion(null);
        setPlanQuestionRequestId(null);
      }
      return;
    }
    if (resendFromUserIndex !== null) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    if (awaitingReply) {
      /* ask_plan_question 阻塞主进程时仍需保留弹窗与 requestId */
      if (!planQuestionRequestId) {
        setPlanQuestion(null);
        setPlanQuestionRequestId(null);
      }
      return;
    }
    const pending = pendingPlanQuestionFromMessages(messages);
    const lastAsst = [...messages]
      .reverse()
      .find((m) => m.role === "assistant");
    const hash = lastAsst ? hashAgentAssistantContent(lastAsst.content) : "";
    const dismissedHash =
      planQuestionDismissedByThreadRef.current.get(currentId);
    if (pending && dismissedHash === hash) {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      return;
    }
    if (pending) {
      setPlanQuestion(pending);
      setPlanQuestionRequestId(null);
    } else {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
    }
  }, [
    currentId,
    messagesThreadId,
    messages,
    composerMode,
    resendFromUserIndex,
    awaitingReply,
    planQuestionRequestId,
  ]);

  const {
    messagesViewportRef,
    messagesTrackRef,
    pinMessagesToBottomRef,
    showScrollToBottomButton,
    onMessagesScroll,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
    syncMessagesScrollIndicators,
  } = useMessagesScroll({
    awaitingReply,
    currentId,
    currentIdRef,
    hasConversation,
    messages,
    messagesThreadId,
    messagesThreadIdRef,
  });

  useEffect(() => {
    if (composerRichAutoHeightRafRef.current !== null) {
      cancelAnimationFrame(composerRichAutoHeightRafRef.current);
      composerRichAutoHeightRafRef.current = null;
    }
    const applyFollowupHeight = (el: HTMLDivElement | null) => {
      if (!el) {
        return;
      }
      el.style.height = "0px";
      const next = Math.min(140, Math.max(38, el.scrollHeight));
      el.style.height = `${next}px`;
    };
    const applyInlineEditHeight = (el: HTMLDivElement | null) => {
      if (!el) {
        return;
      }
      el.style.height = "0px";
      const next = Math.min(200, Math.max(72, el.scrollHeight));
      el.style.height = `${next}px`;
    };
    const run = () => {
      composerRichAutoHeightRafRef.current = null;
      if (!hasConversation) {
        const h = composerRichHeroRef.current;
        if (h) {
          h.style.height = "";
        }
      }
      applyFollowupHeight(composerRichBottomRef.current);
      applyInlineEditHeight(composerRichInlineRef.current);
    };
    composerRichAutoHeightRafRef.current = requestAnimationFrame(run);
    return () => {
      if (composerRichAutoHeightRafRef.current !== null) {
        cancelAnimationFrame(composerRichAutoHeightRafRef.current);
        composerRichAutoHeightRafRef.current = null;
      }
    };
  }, [
    hasConversation,
    composerSegments,
    inlineResendSegments,
    resendFromUserIndex,
  ]);

  useEffect(() => {
    if (resendFromUserIndex === null) {
      return;
    }
    const id = requestAnimationFrame(() => {
      composerRichInlineRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [resendFromUserIndex]);

  const composerPlaceholder = useMemo(() => {
    switch (composerMode) {
      case "ask":
        return t("composer.placeholder.ask");
      case "plan":
        return t("composer.placeholder.plan");
      case "team":
        return t("composer.placeholder.team");
      case "debug":
        return t("composer.placeholder.debug");
      case "agent":
      default:
        return t("composer.placeholder.agent");
    }
  }, [composerMode, t]);

  /** 有会话时底部胶囊：Cursor 式短占位 */
  const followUpComposerPlaceholder = useMemo(() => {
    switch (composerMode) {
      case "ask":
        return t("composer.followup.ask");
      case "plan":
        return t("composer.followup.plan");
      case "team":
        return t("composer.followup.team");
      case "debug":
        return t("composer.followup.debug");
      case "agent":
      default:
        return t("composer.followup.default");
    }
  }, [composerMode, t]);

  const onPlanNewIdea = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      setComposerModePersist("plan");
      void onNewThread();
    }
  };

  const { onSelectTeamTask, onTeamPlanApprove, onTeamPlanReject } =
    useTeamSessionActions({
      currentId,
      layoutMode,
      markTeamPlanProposalDecided,
      setAgentRightSidebarOpen,
      setAgentRightSidebarView,
      setSelectedTask,
      shell,
    });

  const {
    onSelectAgentSession,
    onSendAgentInput,
    onSubmitAgentUserInput,
    onWaitAgent,
    onResumeAgent,
    onCloseAgent,
    onOpenAgentTranscript,
    onSubAgentToastClick,
  } = useAgentSessionActions({
    agentRightSidebarOpen,
    agentRightSidebarView,
    currentId,
    currentIdRef,
    getAgentSession,
    loadMessages,
    onMessagesLoaded,
    setAgentRightSidebarOpen,
    setAgentRightSidebarView,
    setCurrentId,
    setSelectedAgent,
    shell,
    showTransientToast,
    t,
  });

  useEffect(() => {
    const onResize = () => {
      setRailWidths((prev) => {
        const next = clampSidebarLayout(prev.left, prev.right);
        return next.left === prev.left && next.right === prev.right
          ? prev
          : next;
      });
      setEditorTerminalHeightPx((h) => clampEditorTerminalHeight(h));
    };
    window.addEventListener("resize", onResize);
    const unsubLayout = window.maiShell?.subscribeLayout?.(onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      unsubLayout?.();
    };
  }, []);

  const {
    beginResizeLeft,
    beginResizeRight,
    beginResizeEditorTerminal,
    resetRailWidths,
  } = useResizeRails({
    editorTerminalHeightLsKey,
    editorTerminalHeightPx,
    railWidths,
    setEditorTerminalHeightPx,
    setRailWidths,
    shell,
    sidebarLayoutStorageKey,
  });

  useEffect(() => {
    if (!editorThreadHistoryOpen && !editorChatMoreOpen) {
      return;
    }
    const onDoc = (e: MouseEvent) => {
      const node = e.target as Node;
      if (editorHistoryMenuRef.current?.contains(node)) {
        return;
      }
      if (editorMoreMenuRef.current?.contains(node)) {
        return;
      }
      setEditorThreadHistoryOpen(false);
      setEditorChatMoreOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [editorThreadHistoryOpen, editorChatMoreOpen]);

  const {
    modelPickerAnchorRefForDropdown,
    onStartInlineResend,
    plusMenuAnchorRefForDropdown,
    renderAgentSidebarThreadItem,
    renderThreadItem,
    sharedComposerProps,
  } = useMainWorkspaceComposerAndThreads({
    agentRightSidebarView,
    awaitingReply,
    beginThreadTitleEdit,
    cancelThreadTitleEdit,
    clearAgentSession,
    clearAgentThreadUnread,
    commitThreadTitleEdit,
    composerGitBranchAnchorRef,
    composerMode,
    composerPlaceholder,
    composerRichBottomRef,
    composerRichHeroRef,
    composerRichInlineRef,
    composerSegments,
    confirmDeleteId,
    currentId,
    defaultModel,
    editingThreadId,
    editingThreadTitleDraft,
    followUpComposerPlaceholder,
    handleAtKeyDown: atMention.handleAtKeyDown,
    handleSkillKeyDown: skillInvoke.handleSkillKeyDown,
    handleSlashKeyDown: slashCommand.handleSlashKeyDown,
    hasConversation,
    hasSelectedModel,
    mergedAgentCustomization,
    messages,
    modelEntries,
    modelPickerAnchorSlot,
    modelPickerOpen,
    modelPillBottomRef,
    modelPillHeroRef,
    modelPillInlineRef,
    modelPillLabel,
    onDeleteThread,
    onSelectThread,
    persistComposerAttachments,
    plusAnchorBottomRef,
    plusAnchorHeroRef,
    plusAnchorInlineRef,
    plusMenuAnchorSlot,
    plusMenuOpen,
    resendFromUserIndex,
    setAgentRightSidebarOpen,
    setEditingThreadTitleDraft,
    setInlineResendSegments,
    setModelPickerAnchorSlot,
    setModelPickerOpen,
    setPlanQuestion,
    setPlanQuestionRequestId,
    setPlusMenuAnchorSlot,
    setPlusMenuOpen,
    setResendFromUserIndex,
    streamingThreadId,
    syncComposerOverlays,
    t,
    threadTitleDraftRef,
    threadTitleInputRef,
    unreadAgentThreadIds,
    workspace,
  });

  const agentLeftSidebarProps = useAgentLeftSidebarProps({
    agentSidebarWorkspaces,
    cancelWorkspaceAliasEdit,
    closeWorkspaceMenu,
    commitWorkspaceAliasEdit,
    editingWorkspaceNameDraft,
    editingWorkspacePath,
    handleWorkspacePrimaryAction,
    maiAccount,
    onNewThread: composerInvokeNewThread,
    onNewThreadForWorkspace,
    openMaiAccount: openMaiAccountModal,
    openQuickOpen,
    openSettingsPage,
    openUniversalTerminal: () => {
      void shell?.invoke("terminalWindow:open", { startPage: true });
    },
    openWorkspaceMenu,
    renderThreadItem: renderAgentSidebarThreadItem,
    setEditingWorkspaceNameDraft,
    setWorkspacePickerOpen,
    t,
    workspaceMenuPath,
    workspaceNameDraftRef,
    workspaceNameInputRef,
  });

  const isEditorHomeMode = !workspace;
  const agentPlanSummaryCard = useMemo(
    () =>
      buildAgentPlanSummaryCard({
        agentPlanBuildModelId,
        agentPlanEffectivePlan,
        agentPlanGoalMarkdown,
        agentPlanGoalSummary,
        awaitingReply,
        composerMode,
        modelPickerItemsLength: modelPickerItems.length,
        onPlanBuild,
        openAgentRightSidebarView,
        t,
      }),
    [
      awaitingReply,
      agentPlanEffectivePlan,
      composerMode,
      t,
      openAgentRightSidebarView,
      agentPlanBuildModelId,
      modelPickerItems.length,
      onPlanBuild,
      agentPlanGoalMarkdown,
      agentPlanGoalSummary,
    ]
  );

  const agentChatPanelProps = useAgentChatPanelProps({
    agentPlanEffectivePlan,
    agentPlanSummaryCard,
    agentReviewBusy,
    agentSession,
    awaitingReply,
    canSendComposer,
    canSendInlineResend,
    composerMode,
    composerSegments,
    currentId,
    defaultModel,
    dismissedFiles,
    editorPlanReviewDismissed,
    executeRuleWizardSend,
    executeSkillCreatorSend,
    executeSubagentWizardSend,
    fileChangesDismissed,
    firstTokenAtRef,
    hasConversation,
    inlineResendRootRef,
    inlineResendSegments,
    knownSlashCommands: (mergedAgentCustomization.commands ?? []).map(
      (command) => command.slash
    ),
    lastTurnUsage,
    messagesThreadId,
    messagesTrackRef,
    messagesViewportRef,
    mistakeLimitRequest,
    modelPickerItems,
    onAgentConversationOpenFile,
    onApplyAgentPatchesAll,
    onApplyAgentPatchOne,
    onChatPanelDropFiles,
    onDiscardAgentReview,
    onDismissRevertNotice: () => setRevertNotice(null),
    onExplorerOpenFile,
    onKeepAllEdits,
    onKeepFileEdit,
    onMessagesScroll,
    onPlanBuild,
    onPlanQuestionSkip,
    onPlanQuestionSubmit,
    onPlanReviewClose,
    onPlanTodoToggle,
    onRevertAllEdits,
    onRevertFileEdit,
    onSelectAgentSession,
    onSelectTeamExpert: onSelectTeamTask,
    onStartInlineResend,
    onTeamPlanApprove,
    onTeamPlanReject,
    onUserInputSubmit,
    pendingAgentPatches,
    persistedMessages: messages,
    planFilePath,
    planFileRelPath,
    planQuestion: activePlanQuestion,
    planReviewIsBuilt,
    resendFromUserIndex,
    respondMistakeLimit,
    respondToolApproval,
    revertableSnapshotPaths,
    revertedChangeKeys,
    revertedFiles,
    revertNotice,
    scheduleMessagesScrollToBottom,
    scrollMessagesToBottom,
    setComposerSegments,
    setInlineResendSegments,
    setWizardPending,
    sharedComposerProps,
    shell,
    showScrollToBottomButton,
    snapshotPaths: EMPTY_SNAPSHOT_PATHS,
    streamStartedAtRef,
    t,
    teamSession,
    thoughtSecondsByThread,
    toolApprovalRequest,
    userInputRequest: activeUserInputRequest,
    wizardPending,
    workspace,
    workspaceBasename,
  });

  const agentRightSidebarProps = useAgentRightSidebarProps({
    agentFilePreview,
    agentFilePreviewBusyPatch,
    agentPlanBuildModelId,
    agentPlanEffectivePlan,
    agentPlanTodoDoneCount,
    agentPlanTodos,
    agentSession,
    awaitingReply,
    commitMsg,
    currentThreadId: currentId,
    hasAgentPlanSidebarContent,
    onAcceptAgentFilePreviewHunk,
    onCloseAgent,
    onCommit,
    onExplorerOpenFile,
    onOpenAgentTranscript,
    onOpenBrowserSettings: openBrowserSettingsPage,
    onOpenTeamAgentFile: onAgentConversationOpenFile,
    onPlanAddTodo,
    onPlanAddTodoCancel,
    onPlanAddTodoSubmit,
    onPlanBuild,
    onPlanTodoToggle,
    onResumeAgent,
    onRevertAgentFilePreviewHunk,
    onSelectAgentSession,
    onSelectTeamExpert: onSelectTeamTask,
    onSendAgentInput,
    onSubmitAgentUserInput,
    onWaitAgent,
    open: agentRightSidebarOpen,
    openAgentRightSidebarView,
    openFileInTab: openAgentFilePreviewInWorkspaceLauncher,
    planDocumentMarkdown: agentPlanDocumentMarkdown,
    planFilePath,
    planFileRelPath,
    planPreviewMarkdown: agentPlanPreviewMarkdown,
    planPreviewTitle: agentPlanPreviewTitle ?? "",
    planReviewIsBuilt,
    planTodoDraftInputRef,
    planTodoDraftOpen,
    planTodoDraftText,
    revertedChangeKeys,
    revertedPaths: revertedFiles,
    setAgentPlanBuildModelId,
    setAgentRightSidebarOpen,
    setCommitMsg,
    setPlanTodoDraftText,
    teamSession,
    view: agentRightSidebarView,
    workspaceRoot: workspace,
  });

  const editorMainPanelProps = useEditorMainPanelProps({
    activeEditorInlineDiff,
    activeEditorTerminalId,
    activeTabId,
    appendEditorTerminal,
    awaitingReply,
    beginResizeEditorTerminal,
    closeEditorTerminalPanel,
    closeEditorTerminalSession,
    editorCenterPlanCanBuild,
    editorCenterPlanMarkdown,
    editorPlanBuildModelId,
    editorPlanFileIsBuilt,
    editorSettings,
    editorTerminalHeightPx,
    editorTerminalSessions,
    editorTerminalVisible,
    editorValue,
    filePath: filePath.trim(),
    markdownPaneMode,
    markdownPreviewContent,
    modelPickerItems,
    monacoChromeTheme,
    monacoDocumentPath,
    monacoOriginalDocumentPath,
    onCloseTab,
    onEditorTerminalSessionExit,
    onExecutePlanFromEditor,
    onLoadFile,
    onMonacoDiffMount,
    onMonacoMount,
    onOpenTeamAgentFile: onAgentConversationOpenFile,
    onPlanBuild,
    onSaveFile,
    onSelectTab,
    onSelectTeamTask,
    openTabs,
    planFilePath,
    planFileRelPath,
    planReviewIsBuilt,
    revertedChangeKeys,
    revertedPaths: revertedFiles,
    selectedTeamTaskId: teamSession?.selectedTaskId ?? null,
    setActiveEditorTerminalId,
    setEditorPlanBuildModelId,
    setEditorValue,
    setMarkdownPaneMode,
    setOpenTabs,
    setWorkspacePickerOpen,
    showEditorPlanDocumentInCenter,
    showEditorTeamWorkflowInCenter,
    showPlanFileEditorChrome,
    t,
    teamSession,
    workspaceRoot: workspace,
  });

  const editorLeftSidebarProps = useMemo(
    () => ({
      editorExplorerCollapsed,
      editorExplorerScrollRef,
      editorLeftSidebarView,
      editorSidebarSearchInputRef,
      editorSidebarSearchQuery,
      editorSidebarSearchResults,
      editorSidebarSelectedRel,
      editorSidebarWorkspaceLabel,
      fileMenuNewFile,
      ipcOk,
      normalizedEditorSidebarSearchQuery,
      onExplorerOpenFile,
      openSettingsPage,
      revealWorkspaceInOs,
      setEditorLeftSidebarView,
      setEditorSidebarSearchQuery,
      setWorkspacePickerOpen,
      shell,
      toggleEditorExplorerCollapsed,
      workspace,
      workspaceBasename,
      workspaceExplorerActions,
    }),
    [
      shell,
      workspace,
      workspaceBasename,
      ipcOk,
      editorLeftSidebarView,
      setEditorLeftSidebarView,
      editorExplorerCollapsed,
      toggleEditorExplorerCollapsed,
      editorSidebarWorkspaceLabel,
      editorSidebarSelectedRel,
      editorExplorerScrollRef,
      workspaceExplorerActions,
      editorSidebarSearchQuery,
      setEditorSidebarSearchQuery,
      normalizedEditorSidebarSearchQuery,
      editorSidebarSearchResults,
      editorSidebarSearchInputRef,
      fileMenuNewFile,
      revealWorkspaceInOs,
      onExplorerOpenFile,
      setWorkspacePickerOpen,
      openSettingsPage,
    ]
  );

  // 开发环境下追踪切换后的渲染情况
  const appRenderCountRef = useRef(0);
  const lastThreadIdRef = useRef<string | null>(null);
  const threadSwitchTimeRef = useRef<number>(0);
  const appRenderStartRef = useRef<number>(0);
  if (import.meta.env.DEV && currentId !== lastThreadIdRef.current) {
    appRenderCountRef.current = 0;
    lastThreadIdRef.current = currentId;
    threadSwitchTimeRef.current = Date.now();
    console.log(
      `[perf] ===== Thread changed to ${currentId}, starting render counter =====`
    );
  }
  if (import.meta.env.DEV) {
    appRenderStartRef.current = performance.now();
    appRenderCountRef.current += 1;
    const elapsed = Date.now() - threadSwitchTimeRef.current;
    if (
      appRenderCountRef.current <= 5 ||
      appRenderCountRef.current % 10 === 0
    ) {
      console.log(
        `[perf] App render #${appRenderCountRef.current} at +${elapsed}ms for currentId=${currentId ?? "null"} msgsThread=${messagesThreadId ?? "null"}`
      );
    }
  }

  // 渲染完成后记录耗时并追踪触发源（必须无条件调用 hook，仅在 DEV 内记录）
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    const renderTime = performance.now() - appRenderStartRef.current;
    if (renderTime > 10) {
      const triggers = [];
      if (messagesThreadId) triggers.push(`thread=${messagesThreadId}`);
      if (messages.length > 0) triggers.push(`msgs=${messages.length}`);
      if (awaitingReply) triggers.push("awaiting");
      console.log(
        `[perf] App render completed in ${renderTime.toFixed(1)}ms, count=${appRenderCountRef.current}, triggers: ${triggers.join(", ") || "none"}`
      );
    }
  });

  const {
    composerActions,
    composerPlusMcpServers,
    shellCenterRightGroupProps,
    shellLeftRailGroupProps,
    shellSettingsPageProps,
  } = useMainWorkspaceShellProps({
    agentChatPanelProps,
    agentLeftSidebarProps,
    agentPlanBuildModelId,
    agentPlanEffectivePlan,
    agentPlanGoalMarkdown,
    agentPlanGoalSummary,
    agentRightSidebarOpen,
    agentRightSidebarProps,
    agentRightSidebarView,
    appearanceSettings,
    archivedThreads,
    awaitingReply,
    beginResizeLeft,
    beginResizeRight,
    botIntegrations,
    closeSettingsPage,
    colorMode,
    composerExplorerOpenRel,
    composerInvokeNewThread,
    composerInvokeSend,
    composerMode,
    confirmDeleteId,
    currentId,
    currentThreadTitle,
    defaultModel,
    editorChatMoreOpen,
    editorHistoryMenuRef,
    editorLeftSidebarProps,
    editorMainPanelProps,
    editorMoreMenuRef,
    editorSettings,
    editorThreadHistoryOpen,
    effectiveScheme,
    handleCloseEditorChatMore,
    handleDeleteWorkspaceSkillDisk,
    handleOpenSettingsGeneral,
    handleOpenWorkspaceSkillFile,
    hasAgentPlanSidebarContent,
    hasConversation,
    ipcOk,
    launchWorkspaceWithTool,
    layoutMode,
    leftSidebarOpen,
    maiAccount,
    mcpServers,
    mcpStatuses,
    mergedAgentCustomization,
    modelEntries,
    modelProviders,
    onAbort,
    onChangeBotIntegrations,
    onChangeColorMode,
    onChangeMergedAgentCustomization,
    onChangeModelEntries,
    onChangeModelProviders,
    onDeleteThread,
    onNewThread,
    onPersistLanguage,
    onPickDefaultModel,
    onPlanBuild,
    onPlanNewIdea,
    onRefreshDiskSkills: refreshWorkspaceDiskSkills,
    onRefreshMcpStatuses,
    onRestartMcpServer,
    onSelectThread,
    onStartMcpServer,
    onStopMcpServer,
    openAgentRightSidebarView,
    openMaiAccountModal,
    providerIdentity,
    renderThreadItem,
    resetRailWidths,
    revealWorkspaceInOs,
    setAppearanceSettings,
    setComposerModePersist,
    setEditorChatMoreOpen,
    setEditorSettings,
    setEditorThreadHistoryOpen,
    setMcpServers,
    setProviderIdentity,
    setTeamSettings,
    setThreadSearch,
    setWorkspaceToolsOpen,
    settingsInitialNav,
    shell,
    showTransientToast,
    startSkillCreatorFlow,
    t,
    teamSettings,
    threadSearch,
    threadsChrono,
    todayThreads,
    toggleAgentRightSidebarView,
    workspace,
    workspaceBasename,
  });

  return (
    <AppProvider shell={shell} t={t} workspace={workspace}>
      <ComposerActionsProvider value={composerActions}>
        <div
          className={`ref-shell ${layoutMode === "agent" ? "ref-shell--agent-layout" : ""}`}
        >
          <MessagesScrollSync
            hasConversation={hasConversation}
            pinMessagesToBottomRef={pinMessagesToBottomRef}
            scheduleMessagesScrollToBottom={scheduleMessagesScrollToBottom}
            syncMessagesScrollIndicators={syncMessagesScrollIndicators}
          />
          <AppShellMenubar
            activeTabId={activeTabId}
            canEditCopy={canEditCopy}
            canEditCut={canEditCut}
            canEditPaste={canEditPaste}
            canEditSelectAll={canEditSelectAll}
            canEditUndoRedo={canEditUndoRedo}
            canGoBackThread={canGoBackThread}
            canGoForwardThread={canGoForwardThread}
            canGoNextThread={canGoNextThread}
            canGoPrevThread={canGoPrevThread}
            canToggleDiffPanel={canToggleDiffPanel}
            canToggleTerminal={canToggleTerminal}
            closeWorkspaceFolder={closeWorkspaceFolder}
            editMenuOpen={editMenuOpen}
            editMenuRef={editMenuRef}
            executeEditAction={executeEditAction}
            fileMenuCloseEditor={fileMenuCloseEditor}
            fileMenuNewEditorWindow={fileMenuNewEditorWindow}
            fileMenuNewFile={fileMenuNewFile}
            fileMenuNewWindow={fileMenuNewWindow}
            fileMenuOpen={fileMenuOpen}
            fileMenuOpenFile={fileMenuOpenFile}
            fileMenuOpenFolder={fileMenuOpenFolder}
            fileMenuQuit={fileMenuQuit}
            fileMenuRef={fileMenuRef}
            fileMenuRevertFile={fileMenuRevertFile}
            fileMenuSaveAs={fileMenuSaveAs}
            folderRecents={folderRecents}
            goThreadBack={goThreadBack}
            goThreadForward={goThreadForward}
            goToNextThread={goToNextThread}
            goToPreviousThread={goToPreviousThread}
            handleOpenAutoUpdate={handleOpenAutoUpdate}
            handleOpenSettingsGeneral={handleOpenSettingsGeneral}
            handleToggleEditMenu={handleToggleEditMenu}
            handleToggleFileMenu={handleToggleFileMenu}
            hasAgentLayout={layoutWindowAvailability.agent}
            hasEditorLayout={layoutWindowAvailability.editor}
            helpMenuOpen={helpMenuOpen}
            helpMenuRef={helpMenuRef}
            layoutMode={layoutMode}
            maiAccount={maiAccount}
            onEnterEditorLayout={() => void handleOpenEditorLayoutWindow()}
            onOpenMaiAccount={openMaiAccountModal}
            onReturnToAgentLayout={() => void handleOpenAgentLayoutWindow()}
            onSaveFile={onSaveFile}
            openQuickOpen={openQuickOpen}
            openWorkspaceByPath={openWorkspaceByPath}
            resetUiZoom={resetUiZoom}
            setMenubarMenu={setMenubarMenu}
            shell={shell}
            spawnEditorTerminal={spawnEditorTerminal}
            t={t}
            terminalMenuOpen={terminalMenuOpen}
            terminalMenuRef={terminalMenuRef}
            toggleDiffPanelVisibility={toggleDiffPanelVisibility}
            toggleFullscreen={toggleFullscreen}
            toggleMenubarMenu={toggleMenubarMenu}
            toggleSidebarVisibility={toggleSidebarVisibility}
            toggleTerminalVisibility={toggleTerminalVisibility}
            viewMenuOpen={viewMenuOpen}
            viewMenuRef={viewMenuRef}
            windowMaximized={windowMaximized}
            windowMenuCloseWindow={windowMenuCloseWindow}
            windowMenuMinimize={windowMenuMinimize}
            windowMenuOpen={windowMenuOpen}
            windowMenuRef={windowMenuRef}
            windowMenuToggleMaximize={windowMenuToggleMaximize}
            workspace={workspace}
            zoomInUi={zoomInUi}
            zoomOutUi={zoomOutUi}
          />

          {isEditorHomeMode ? (
            <AppWorkspaceWelcome
              homeRecents={homeRecents}
              maiAccount={maiAccount}
              onOpenMaiAccount={openMaiAccountModal}
              onOpenWorkspacePath={(p) => void openWorkspaceByPath(p)}
              onOpenWorkspacePicker={() => setWorkspacePickerOpen(true)}
              t={t}
            />
          ) : (
            <ShellWorkspaceGrid
              agentRightSidebarOpen={agentRightSidebarOpen}
              centerRight={shellCenterRightGroupProps}
              layoutMode={layoutMode}
              leftRail={shellLeftRailGroupProps}
              leftSidebarOpen={leftSidebarOpen}
              railWidths={railWidths}
            />
          )}

          <AppShellOverlays
            activeWorkspaceMenuItem={activeWorkspaceMenuItem}
            applyAtSelection={atMention.applyAtSelection}
            applySkillSelection={skillInvoke.applySkillSelection}
            applySlashSelection={slashCommand.applySlashSelection}
            applyWorkspacePath={applyWorkspacePath}
            atCaretRect={atMention.atCaretRect}
            atMenuFileSearchLoading={atMention.atMenuFileSearchLoading}
            atMenuHighlight={atMention.atMenuHighlight}
            atMenuItems={atMention.atMenuItems}
            atMenuOpen={atMention.atMenuOpen}
            beginWorkspaceAliasEdit={beginWorkspaceAliasEdit}
            closeAtMenu={atMention.closeAtMenu}
            closeSettingsPage={closeSettingsPage}
            closeSkillMenu={skillInvoke.closeSkillMenu}
            closeSlashMenu={slashCommand.closeSlashMenu}
            composerAttachErr={composerAttachErr}
            composerGitBranchAnchorRef={composerGitBranchAnchorRef}
            composerMode={composerMode}
            composerPlusMcpServers={composerPlusMcpServers}
            composerPlusSkills={composerPlusSkills}
            defaultModel={defaultModel}
            filePath={filePath}
            focusSearchSidebarFromQuickOpen={focusSearchSidebarFromQuickOpen}
            goToLineInEditor={goToLineInEditor}
            handleCloseModelPicker={handleCloseModelPicker}
            handleClosePlusMenu={handleClosePlusMenu}
            handleCloseQuickOpen={handleCloseQuickOpen}
            handleCloseWorkspacePicker={handleCloseWorkspacePicker}
            handleCloseWorkspaceTools={handleCloseWorkspaceTools}
            handleOpenSettingsGeneral={handleOpenSettingsGeneral}
            handleOpenSettingsModels={handleOpenSettingsModels}
            handleOpenSettingsRules={handleOpenSettingsRules}
            handleOpenSettingsTools={handleOpenSettingsTools}
            homePath={homePath}
            homeRecents={homeRecents}
            layoutSwitchPending={layoutSwitchPending}
            layoutSwitchTarget={layoutSwitchTarget}
            modelPickerAnchorRefForDropdown={modelPickerAnchorRefForDropdown}
            modelPickerItems={modelPickerItems}
            modelPickerOpen={modelPickerOpen}
            onComposerInsertSkill={insertComposerSkillInvocation}
            onComposerPickImages={pickComposerImagesFromDialog}
            onComposerToggleMcpServer={toggleComposerMcpServerEnabled}
            onExplorerOpenFile={onExplorerOpenFile}
            onPickDefaultModel={onPickDefaultModel}
            onSubAgentToastClick={onSubAgentToastClick}
            openWorkspaceByPath={openWorkspaceByPath}
            plusMenuAnchorRefForDropdown={plusMenuAnchorRefForDropdown}
            plusMenuOpen={plusMenuOpen}
            quickOpenOpen={quickOpenOpen}
            quickOpenRecentFiles={quickOpenRecentFiles}
            quickOpenSeed={quickOpenSeed}
            removeWorkspaceFromSidebar={removeWorkspaceFromSidebar}
            revealWorkspaceInOs={revealWorkspaceInOs}
            saveToastKey={saveToastKey}
            saveToastVisible={saveToastVisible}
            searchWorkspaceSymbolsFn={searchWorkspaceSymbolsFn}
            setAtMenuHighlight={atMention.setAtMenuHighlight}
            setComposerModePersist={setComposerModePersist}
            setSkillMenuHighlight={skillInvoke.setSkillMenuHighlight}
            setSlashMenuHighlight={slashCommand.setSlashMenuHighlight}
            setThinkingByModelId={setThinkingByModelId}
            settingsOpenPending={settingsOpenPending}
            settingsPageOpen={settingsPageOpen}
            settingsPageProps={shellSettingsPageProps}
            setWorkspacePickerOpen={setWorkspacePickerOpen}
            shell={shell}
            showTransientToast={showTransientToast}
            skillCaretRect={skillInvoke.skillCaretRect}
            skillMenuHighlight={skillInvoke.skillMenuHighlight}
            skillMenuItems={skillInvoke.skillMenuItems}
            skillMenuOpen={skillInvoke.skillMenuOpen}
            skillQuery={skillInvoke.skillQuery}
            slashCaretRect={slashCommand.slashCaretRect}
            slashMenuHighlight={slashCommand.slashMenuHighlight}
            slashMenuItems={slashCommand.slashMenuItems}
            slashMenuOpen={slashCommand.slashMenuOpen}
            slashQuery={slashCommand.slashQuery}
            subAgentBgToast={subAgentBgToast}
            t={t}
            thinkingByModelId={thinkingByModelId}
            workspace={workspace}
            workspaceFileList={workspaceFileListRef.current}
            workspaceMenuPosition={workspaceMenuPosition}
            workspaceMenuRef={workspaceMenuRef}
            workspacePickerOpen={workspacePickerOpen}
            workspaceToolsOpen={workspaceToolsOpen}
          />

          <MaiAccountModal
            account={maiAccount}
            onAccountChange={setMaiAccount}
            onClose={closeMaiAccountModal}
            open={maiAccountModalOpen}
            shell={shell}
          />

          {updateStatus?.state === "downloaded" ? (
            <div className="ref-update-ready-toast">
              <span className="ref-update-ready-toast-text">
                {updateStatus.platform === "darwin" && !updateStatus.isSigned
                  ? t("app.updateReadyMacUnsigned")
                  : t("app.updateReady")}
              </span>
              <button
                className="ref-update-ready-toast-btn"
                onClick={
                  updateStatus.platform === "darwin" && !updateStatus.isSigned
                    ? onOpenUpdateFolder
                    : onInstallUpdate
                }
                type="button"
              >
                {updateStatus.platform === "darwin" && !updateStatus.isSigned
                  ? t("app.openDownloadFolder")
                  : t("settings.autoUpdate.restartNow")}
              </button>
            </div>
          ) : null}
        </div>
      </ComposerActionsProvider>
    </AppProvider>
  );
}

const AppMainWorkspace = memo(AppMainWorkspaceInner);

export { AppMainWorkspace };

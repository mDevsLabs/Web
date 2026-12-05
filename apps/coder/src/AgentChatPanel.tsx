import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AgentTodoItem,
  type BottomTodoLayoutMode,
} from "./AgentBottomTodoPanel";
import {
  extractLastTodosFromContent,
  type segmentAssistantContentUnified,
} from "./agentChatSegments";
import { computeMergedAgentFileChanges } from "./agentFileChangesCompute";
import { buildConversationRenderKey } from "./agentTurnFocus";
import {
  useAppShellGitFiles,
  useAppShellGitMeta,
} from "./app/appShellContexts";
import { ChatComposer } from "./ChatComposer";
import {
  type ComposerSegment,
  userMessageToSegments,
} from "./composerSegments";
import { IconChevron, IconDoc } from "./icons";
import { extractTodosFromLiveBlocks } from "./liveAgentBlocks";
import { partsToSegments, type UserMessagePart } from "./messageParts";
import {
  useLiveAssistantBlocks,
  useStreaming,
  useStreamingThinking,
  useStreamingToolPreview,
  useThinkingTick,
} from "./streamingStore";
import {
  filterDuplicateSubAgentReplies,
  subAgentCardBodyLabel,
} from "./subAgentChatProjection";
import { buildTeamConversationTimeline } from "./teamChatTimeline";
import type { ChatMessage } from "./threadTypes";
import {
  AgentChatCommandStack,
  AgentChatOverlays,
  type AgentChatPanelProps,
  agentStatusLabel,
} from "./agentChat";
import { useAgentChatScrollBudget } from "./agentChat/useAgentChatScrollBudget";
import { useAgentChatTimelineRows } from "./agentChat/useAgentChatTimelineRows";

export * from "./agentChat";

export const AgentChatPanel = memo(function AgentChatPanel({
  layout = "agent-center",
  t,
  hasConversation,
  persistedMessages,
  messagesThreadId,
  currentId,
  messagesViewportRef,
  messagesTrackRef,
  inlineResendRootRef,
  onMessagesScroll,
  awaitingReply,
  streamStartedAtRef,
  firstTokenAtRef,
  thoughtSecondsByThread,
  lastTurnUsage,
  composerMode,
  workspace,
  workspaceBasename,
  knownSlashCommands,
  revertedFiles,
  revertedChangeKeys,
  resendFromUserIndex,
  inlineResendSegments,
  setInlineResendSegments,
  composerSegments,
  setComposerSegments,
  canSendComposer,
  canSendInlineResend,
  sharedComposerProps,
  onStartInlineResend,
  onOpenWorkspaceFile,
  onOpenAgentConversationFile,
  onRunCommand,
  pendingAgentPatches,
  agentReviewBusy,
  onApplyAgentPatchOne,
  onApplyAgentPatchesAll,
  onDiscardAgentReview,
  planQuestion,
  onPlanQuestionSubmit,
  onPlanQuestionSkip,
  userInputRequest,
  onUserInputSubmit,
  wizardPending,
  setWizardPending,
  executeSkillCreatorSend,
  executeRuleWizardSend,
  executeSubagentWizardSend,
  mistakeLimitRequest,
  respondMistakeLimit,
  agentPlanEffectivePlan,
  editorPlanReviewDismissed,
  planFileRelPath,
  planFilePath,
  defaultModel,
  modelPickerItems,
  planReviewIsBuilt,
  onPlanBuild,
  onPlanReviewClose,
  onPlanTodoToggle,
  toolApprovalRequest,
  respondToolApproval,
  dismissedFiles,
  snapshotPaths,
  revertableSnapshotPaths,
  revertNotice,
  onDismissRevertNotice,
  fileChangesDismissed,
  onKeepAllEdits,
  onRevertAllEdits,
  onKeepFileEdit,
  onRevertFileEdit,
  showScrollToBottomButton,
  scrollMessagesToBottom,
  scheduleMessagesScrollToBottom,
  agentPlanSummaryCard,
  teamSession,
  onSelectTeamExpert,
  agentSession,
  onSelectAgentSession,
  onTeamPlanApprove,
  onTeamPlanReject,
  onChatPanelDropFiles,
}: AgentChatPanelProps) {
  const streamingToolPreview = useStreamingToolPreview();
  const liveAssistantBlocks = useLiveAssistantBlocks();
  const streaming = useStreaming();
  const streamingThinking = useStreamingThinking();
  // 订阅 thinkingTick：仅用于 thinking 阶段每秒刷新耗时显示（订阅成立即可，不需要读值）
  useThinkingTick();
  const chatVisiblePersistedMessages = useMemo(
    () =>
      filterDuplicateSubAgentReplies(
        persistedMessages,
        agentSession?.agentsById
      ),
    [persistedMessages, agentSession?.agentsById]
  );
  const persistedMessageCount = chatVisiblePersistedMessages.length;
  const displayMessages = useMemo<ChatMessage[]>(() => {
    if (composerMode === "team" && awaitingReply && streaming === "") {
      return chatVisiblePersistedMessages;
    }
    if (!awaitingReply && streaming === "") {
      return chatVisiblePersistedMessages;
    }
    return [
      ...chatVisiblePersistedMessages,
      { content: streaming, role: "assistant" as const },
    ];
  }, [chatVisiblePersistedMessages, streaming, awaitingReply, composerMode]);
  const lastAssistantMessageIndex = useMemo(() => {
    let idx = -1;
    for (let j = 0; j < displayMessages.length; j++) {
      if (displayMessages[j]!.role === "assistant") idx = j;
    }
    return idx;
  }, [displayMessages]);
  const latestUserMessageIndex = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      if (displayMessages[i]?.role === "user") {
        return i;
      }
    }
    return null;
  }, [displayMessages]);
  const lastAssistantInLatestTurnIndex = useMemo(() => {
    let idx = -1;
    const start = latestUserMessageIndex ?? -1;
    for (let j = start + 1; j < displayMessages.length; j++) {
      if (displayMessages[j]!.role === "assistant") idx = j;
    }
    return idx;
  }, [displayMessages, latestUserMessageIndex]);
  const teamConversationTimeline = useMemo(
    () =>
      teamSession && composerMode === "team" && hasConversation
        ? buildTeamConversationTimeline(teamSession, displayMessages)
        : null,
    [teamSession, composerMode, hasConversation, displayMessages]
  );
  const shouldRenderCurrentTeamLeaderRow = useMemo(() => {
    if (!teamSession || composerMode !== "team" || !hasConversation) {
      return false;
    }
    const workflow = teamSession.leaderWorkflow;
    const content =
      teamConversationTimeline?.currentLeaderMessage ??
      teamSession.leaderMessage ??
      "";
    const lastAssistantContent =
      [...displayMessages]
        .reverse()
        .find((message) => message.role === "assistant")
        ?.content?.trim() || "";
    const hasLiveBlocks = (workflow?.liveBlocks.blocks.length ?? 0) > 0;
    const isBootstrapping = awaitingReply && !workflow && !content.trim();
    const isWorking = Boolean(workflow?.awaitingReply) || isBootstrapping;
    const hideAsDuplicateTerminalReply =
      teamSession.phase === "delivering" &&
      teamSession.tasks.length === 0 &&
      lastAssistantContent.length > 0 &&
      lastAssistantContent === content.trim();
    if (!content.trim() && !isWorking && !hasLiveBlocks) {
      return false;
    }
    if (hideAsDuplicateTerminalReply) {
      return false;
    }
    return true;
  }, [
    teamSession,
    composerMode,
    hasConversation,
    teamConversationTimeline,
    displayMessages,
    awaitingReply,
  ]);
  const hasTeamSupplementalRows =
    (teamConversationTimeline?.entries.length ?? 0) > 0 ||
    shouldRenderCurrentTeamLeaderRow;
  const teamLiveReplyMeta = useMemo(() => {
    if (!teamSession || composerMode !== "team" || !hasConversation) {
      return {
        hasLiveBlocks: false,
        hasNarrativeContent: false,
        hasStreamingThinking: false,
        isLive: false,
      };
    }
    const workflow = teamSession.leaderWorkflow;
    const currentLeaderMessage =
      teamConversationTimeline?.currentLeaderMessage?.trim() ?? "";
    const hasLiveBlocks = (workflow?.liveBlocks.blocks.length ?? 0) > 0;
    const hasStreamingThinking = Boolean(workflow?.streamingThinking?.trim());
    const hasNarrativeContent = currentLeaderMessage.length > 0;
    return {
      hasLiveBlocks,
      hasNarrativeContent,
      hasStreamingThinking,
      isLive:
        awaitingReply ||
        Boolean(workflow?.awaitingReply) ||
        hasLiveBlocks ||
        hasStreamingThinking,
    };
  }, [
    teamSession,
    composerMode,
    hasConversation,
    teamConversationTimeline,
    awaitingReply,
  ]);
  const shouldUseStableTeamLiveLayout =
    composerMode === "team" && teamLiveReplyMeta.isLive;
  const subAgentTaskCards = useMemo(() => {
    if (resendFromUserIndex !== null) {
      return null;
    }
    const agents = Object.values(agentSession?.agentsById ?? {})
      .filter((agent) => agent.parentAgentId === null)
      .sort((a, b) => a.startedAt - b.startedAt);
    if (agents.length === 0) {
      return null;
    }
    return (
      <div className="ref-sub-agent-task-card-grid">
        {agents.map((agent) => {
          const summary = subAgentCardBodyLabel(t, agent.status);
          const selected = agentSession?.selectedAgentId === agent.id;
          return (
            <button
              aria-pressed={selected}
              className={`ref-sub-agent-task-card ref-sub-agent-task-card--${agent.status}${selected ? " is-selected" : ""}`}
              key={agent.id}
              onClick={() => onSelectAgentSession(agent.id)}
              type="button"
            >
              <span
                className={`ref-agent-session-status ref-agent-session-status--${agent.status}`}
              >
                {agentStatusLabel(t, agent.status)}
              </span>
              <span className="ref-sub-agent-task-card-title">
                {agent.title}
              </span>
              <span className="ref-sub-agent-task-card-summary">{summary}</span>
              <span className="ref-sub-agent-task-card-action">
                {t("agent.session.openDetails")}
              </span>
            </button>
          );
        })}
      </div>
    );
  }, [agentSession, onSelectAgentSession, resendFromUserIndex, t]);
  if (import.meta.env.DEV) {
    console.log(
      `[perf] AgentChatPanel render: thread=${messagesThreadId}, messages=${displayMessages.length}, hasConv=${hasConversation}`
    );
  }
  const { gitStatusOk } = useAppShellGitMeta();
  const { gitChangedPaths: _gitChangedPaths, diffPreviews: _diffPreviews } =
    useAppShellGitFiles();
  // useDeferredValue：git 状态/diff 批量更新时，React 优先处理用户输入（打字、拖窗），
  // 推迟 agentFileChanges 重算，避免切换工作区后的卡顿。
  const gitChangedPaths = useDeferredValue(_gitChangedPaths);
  const diffPreviews = useDeferredValue(_diffPreviews);
  const segmentCacheRef = useRef<{
    content: string;
    result: ReturnType<typeof segmentAssistantContentUnified>;
  } | null>(null);
  const userSegsCacheRef = useRef<Map<string, ComposerSegment[]>>(new Map());
  const userPartsCacheRef = useRef<
    WeakMap<UserMessagePart[], ComposerSegment[]>
  >(new WeakMap());
  const cachedUserMessageToSegments = (
    content: string,
    parts?: UserMessagePart[]
  ): ComposerSegment[] => {
    if (parts && parts.length > 0) {
      const partsCache = userPartsCacheRef.current;
      const cached = partsCache.get(parts);
      if (cached) return cached;
      const result = partsToSegments(parts);
      partsCache.set(parts, result);
      return result;
    }
    const cache = userSegsCacheRef.current;
    const cacheKey = `${knownSlashCommands.join("\u241f")}::${content}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const result = userMessageToSegments(
      content,
      undefined,
      knownSlashCommands
    );
    cache.set(cacheKey, result);
    return result;
  };
  const agentFileChanges = useMemo(
    () =>
      computeMergedAgentFileChanges(
        displayMessages,
        composerMode,
        t,
        dismissedFiles,
        { diffPreviews, gitChangedPaths, gitStatusOk },
        segmentCacheRef,
        snapshotPaths
      ),
    [
      displayMessages,
      composerMode,
      t,
      dismissedFiles,
      gitStatusOk,
      gitChangedPaths,
      diffPreviews,
      snapshotPaths,
    ]
  );

  const isEditorRail = layout === "editor-rail";
  /**
   * 同线程切换 agent/team/plan 等模式时，消息轨道的 DOM 结构和高度预算都会变化。
   * render key 必须带上 mode，才能让行高缓存、切片起点、sticky/spacer 一起重建。
   */
  const conversationRenderKey = buildConversationRenderKey(
    messagesThreadId,
    composerMode
  );
  const dropDepthRef = useRef(0);
  const [chatPanelFileDragOver, setChatPanelFileDragOver] = useState(false);
  const [bottomTodoCollapsed, setBottomTodoCollapsed] = useState(true);
  /**
   * 实时贴底状态用 ref 维护即可——不需要触发 AgentChatPanel 重渲染，仅在「即将展开」
   * 那一瞬间被读取一次，用来锁定本次展开使用的 layoutMode。
   */
  const bottomTodoAtBottomRef = useRef(true);
  /**
   * 展开态锁定的布局模式：
   * - 展开瞬间根据 `bottomTodoAtBottomRef` 决定值（'pushup' / 'overlay'），并固定到折叠为止；
   * - 折叠时清空，下次展开重新评估。
   *
   * 这样消除了「展开后用户上下滚动导致 list 在 pushup ↔ overlay 之间反复切换」的跳动问题。
   */
  const [bottomTodoLockedMode, setBottomTodoLockedMode] =
    useState<BottomTodoLayoutMode | null>(null);
  const bottomTodoCollapsedRef = useRef(true);
  bottomTodoCollapsedRef.current = bottomTodoCollapsed;

  useLayoutEffect(() => {
    bottomTodoAtBottomRef.current = true;
  }, [conversationRenderKey]);

  /**
   * 把面板「展开 + 锁定 layoutMode」的逻辑抽出来，自动展开和用户手动展开都走这一条路径。
   * pushup 模式下 commandStack 会变高、messages flex 区会缩小，需要等下一帧立即贴底，
   * 避免底部消息被新出现的 list 顶出可视范围。
   */
  const expandBottomTodoLocked = useCallback(() => {
    const nextMode: BottomTodoLayoutMode = bottomTodoAtBottomRef.current
      ? "pushup"
      : "overlay";
    setBottomTodoCollapsed(false);
    setBottomTodoLockedMode(nextMode);
    if (nextMode === "pushup") {
      window.requestAnimationFrame(() => {
        scrollMessagesToBottom("auto");
      });
    }
  }, [scrollMessagesToBottom]);

  const toggleBottomTodoCollapsed = useCallback(() => {
    if (bottomTodoCollapsedRef.current) {
      expandBottomTodoLocked();
    } else {
      setBottomTodoCollapsed(true);
      setBottomTodoLockedMode(null);
    }
  }, [expandBottomTodoLocked]);

  /**
   * 「全局最新 TODO」：流式中以 live blocks 为准；否则反向遍历 displayMessages
   * 取最近一条 assistant 中的 TodoWrite 快照。
   */
  const bottomTodos = useMemo<AgentTodoItem[]>(() => {
    const live = extractTodosFromLiveBlocks(liveAssistantBlocks.blocks);
    if (live && live.length > 0) {
      return live;
    }
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      const m = displayMessages[i];
      if (!m || m.role !== "assistant") continue;
      if (typeof m.content !== "string" || m.content.length === 0) continue;
      const todos = extractLastTodosFromContent(m.content);
      if (todos && todos.length > 0) {
        return todos;
      }
    }
    return [];
  }, [liveAssistantBlocks.blocks, displayMessages]);

  /**
   * 显示门控：底部 TODO 面板**仅在 agent 工作中**（`awaitingReply === true`）显示。
   *
   * 这一约束直接解决两个体验问题：
   *  1. 用户暂停（点击 Stop）后 agent 的 partial assistant 仍会被持久化进 `persistedMessages`，
   *     里面 TodoWrite 的 tool_call 不会被清掉；以前 TODO 一直挂在底部不消失就是它造成的。
   *  2. agent 自然完成后没必要再让 TODO 占据底部空间，最终回答里通常会有总结。
   *
   * 切换到旧会话时只要 `awaitingReply=false`，TODO 也不会浮上来打扰用户翻历史。
   */
  const shouldShowBottomTodos = awaitingReply && bottomTodos.length > 0;

  /**
   * 渲染层做延迟卸载：`shouldShowBottomTodos` 由 true → false 时先标记 leaving，
   * 让退场动画跑完再真正 unmount，避免「啪一下消失」的硬切。
   */
  const [renderedBottomTodos, setRenderedBottomTodos] = useState<
    AgentTodoItem[]
  >([]);
  const [bottomTodoLeaving, setBottomTodoLeaving] = useState(false);
  const bottomTodoLeaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (shouldShowBottomTodos) {
      if (bottomTodoLeaveTimerRef.current !== null) {
        window.clearTimeout(bottomTodoLeaveTimerRef.current);
        bottomTodoLeaveTimerRef.current = null;
      }
      setRenderedBottomTodos(bottomTodos);
      setBottomTodoLeaving(false);
      return;
    }
    if (renderedBottomTodos.length > 0 && !bottomTodoLeaving) {
      setBottomTodoLeaving(true);
      bottomTodoLeaveTimerRef.current = window.setTimeout(() => {
        setRenderedBottomTodos([]);
        setBottomTodoLeaving(false);
        bottomTodoLeaveTimerRef.current = null;
      }, 240);
    }
  }, [
    shouldShowBottomTodos,
    bottomTodos,
    renderedBottomTodos.length,
    bottomTodoLeaving,
  ]);
  useEffect(
    () => () => {
      if (bottomTodoLeaveTimerRef.current !== null) {
        window.clearTimeout(bottomTodoLeaveTimerRef.current);
      }
    },
    []
  );

  /**
   * 自动展开策略——只在以下「首次出现」边沿触发，平时尊重用户折叠状态：
   *  1. 同一会话内 TODO 由「未显示」变「显示」（agent 新一轮第一次调用 TodoWrite）；
   *  2. 切换会话且新会话当下就处于「正在显示 TODO」状态（包含首次 mount）；
   *  3. TODO 不再显示 → 折叠 + 解锁 layoutMode，下次出现重新评估。
   */
  const prevShownRef = useRef(false);
  const prevConvRenderKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const wasShown = prevShownRef.current;
    const convChanged = prevConvRenderKeyRef.current !== conversationRenderKey;
    prevShownRef.current = shouldShowBottomTodos;
    prevConvRenderKeyRef.current = conversationRenderKey;
    if (shouldShowBottomTodos && (!wasShown || convChanged)) {
      expandBottomTodoLocked();
    } else if (!shouldShowBottomTodos) {
      setBottomTodoCollapsed(true);
      setBottomTodoLockedMode(null);
    }
  }, [shouldShowBottomTodos, conversationRenderKey, expandBottomTodoLocked]);
  const {
    allHistoryRendered,
    effectiveActiveTurnSpacerPx,
    messageStartIndex,
    messagesTopSentinelRef,
    notifyPreflightLayoutChange,
    notifyTeamCardLayoutChange,
    renderRowsRef,
    shouldInstantTogglePreflight,
    stickyUserIndex,
    stickyUserTopPx,
  } = useAgentChatScrollBudget({
    bottomTodoAtBottomRef,
    composerMode,
    conversationRenderKey,
    displayMessages,
    hasConversation,
    hasTeamSupplementalRows,
    isEditorRail,
    messagesTrackRef,
    messagesViewportRef,
    scheduleMessagesScrollToBottom,
    shouldUseStableTeamLiveLayout,
    streaming,
  });

  /**
   * Team 时间线（plan proposal / revision / 角色卡 / leader workflow）并不完全依赖
   * `displayMessages.length` 驱动。像方案评审卡这类大容器首次插入时，仍需要显式补一次
   * “follow output” 调度，才能稳住自动置底。
   */
  useLayoutEffect(() => {
    if (
      !hasConversation ||
      composerMode !== "team" ||
      !teamSession ||
      teamLiveReplyMeta.isLive
    ) {
      return;
    }
    scheduleMessagesScrollToBottom();
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      scheduleMessagesScrollToBottom();
      raf2 = window.requestAnimationFrame(() => {
        scheduleMessagesScrollToBottom();
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2 !== 0) {
        window.cancelAnimationFrame(raf2);
      }
    };
  }, [
    hasConversation,
    composerMode,
    conversationRenderKey,
    teamConversationTimeline?.entries,
    shouldRenderCurrentTeamLeaderRow,
    teamLiveReplyMeta.isLive,
    scheduleMessagesScrollToBottom,
  ]);

  const { renderTurnContainers } = useAgentChatTimelineRows({
    awaitingReply,
    cachedUserMessageToSegments,
    canSendInlineResend,
    composerMode,
    conversationRenderKey,
    currentId,
    displayMessages,
    effectiveActiveTurnSpacerPx,
    firstTokenAtRef,
    hasConversation,
    inlineResendRootRef,
    inlineResendSegments,
    lastAssistantInLatestTurnIndex,
    lastAssistantMessageIndex,
    lastTurnUsage,
    latestUserMessageIndex,
    liveAssistantBlocks,
    messageStartIndex,
    notifyPreflightLayoutChange,
    notifyTeamCardLayoutChange,
    onOpenAgentConversationFile,
    onOpenWorkspaceFile,
    onRunCommand,
    onSelectTeamExpert,
    onStartInlineResend,
    onTeamPlanApprove,
    onTeamPlanReject,
    persistedMessageCount,
    renderRowsRef,
    resendFromUserIndex,
    revertedChangeKeys,
    revertedFiles,
    setInlineResendSegments,
    sharedComposerProps,
    shouldInstantTogglePreflight,
    stickyUserIndex,
    stickyUserTopPx,
    streamStartedAtRef,
    streaming,
    streamingThinking,
    streamingToolPreview,
    subAgentTaskCards,
    t,
    teamConversationTimeline,
    teamSession,
    thoughtSecondsByThread,
    workspace,
  });

  const dataTransferHasFiles = (dt: DataTransfer | null): boolean =>
    !!dt?.types?.includes("Files");

  const onChatPanelDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(e.dataTransfer)) {
      return;
    }
    e.preventDefault();
    dropDepthRef.current += 1;
    setChatPanelFileDragOver(true);
  };

  const onChatPanelDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(e.dataTransfer)) {
      return;
    }
    e.preventDefault();
    dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
    if (dropDepthRef.current === 0) {
      setChatPanelFileDragOver(false);
    }
  };

  const onChatPanelDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(e.dataTransfer)) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const onChatPanelDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(e.dataTransfer)) {
      return;
    }
    e.preventDefault();
    dropDepthRef.current = 0;
    setChatPanelFileDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []).filter(
      (f) => f.size > 0
    );
    if (files.length === 0) {
      return;
    }
    void onChatPanelDropFiles(files);
  };

  const onChatPanelDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(e.dataTransfer)) {
      return;
    }
    dropDepthRef.current = 0;
    setChatPanelFileDragOver(false);
  };

  const messagesEl = hasConversation ? (
    <div
      className="ref-messages"
      onScroll={onMessagesScroll}
      ref={messagesViewportRef}
    >
      <div
        className="ref-messages-track"
        key={`messages-track-${conversationRenderKey}`}
        ref={messagesTrackRef}
      >
        {allHistoryRendered ? null : (
          <div
            aria-hidden
            className="ref-messages-top-sentinel"
            ref={messagesTopSentinelRef}
          />
        )}
        {renderTurnContainers()}
      </div>
    </div>
  ) : null;

  const editorRailHeroComposer =
    isEditorRail && !hasConversation ? (
      <ChatComposer
        {...sharedComposerProps}
        canSend={canSendComposer}
        segments={composerSegments}
        setSegments={setComposerSegments}
        showGitBranchRow={false}
        slot="hero"
        variant="editor-hero"
      />
    ) : null;

  const editorContextStrip = isEditorRail ? (
    <div className="ref-editor-rail-context-strip">
      <IconDoc className="ref-context-icon" />
      <span className="ref-editor-rail-context-local">
        {t("app.editorChatContextLocal")}
      </span>
      <IconChevron aria-hidden className="ref-editor-rail-context-chev" />
      <span
        className="ref-editor-rail-context-path"
        title={workspace ?? undefined}
      >
        {workspace ? workspaceBasename : t("app.noWorkspace")}
      </span>
    </div>
  ) : null;

  const sharedOverlays = (
    <AgentChatOverlays
      agentPlanEffectivePlan={agentPlanEffectivePlan}
      agentReviewBusy={agentReviewBusy}
      awaitingReply={awaitingReply}
      composerMode={composerMode}
      defaultModel={defaultModel}
      editorPlanReviewDismissed={editorPlanReviewDismissed}
      executeRuleWizardSend={executeRuleWizardSend}
      executeSkillCreatorSend={executeSkillCreatorSend}
      executeSubagentWizardSend={executeSubagentWizardSend}
      hasConversation={hasConversation}
      isEditorRail={isEditorRail}
      mistakeLimitRequest={mistakeLimitRequest}
      modelPickerItems={modelPickerItems}
      onApplyAgentPatchesAll={onApplyAgentPatchesAll}
      onApplyAgentPatchOne={onApplyAgentPatchOne}
      onDiscardAgentReview={onDiscardAgentReview}
      onOpenAgentConversationFile={onOpenAgentConversationFile}
      onPlanBuild={onPlanBuild}
      onPlanQuestionSkip={onPlanQuestionSkip}
      onPlanQuestionSubmit={onPlanQuestionSubmit}
      onPlanReviewClose={onPlanReviewClose}
      onPlanTodoToggle={onPlanTodoToggle}
      onUserInputSubmit={onUserInputSubmit}
      pendingAgentPatches={pendingAgentPatches}
      planFilePath={planFilePath}
      planFileRelPath={planFileRelPath}
      planQuestion={planQuestion}
      planReviewIsBuilt={planReviewIsBuilt}
      respondMistakeLimit={respondMistakeLimit}
      setWizardPending={setWizardPending}
      t={t}
      userInputRequest={userInputRequest}
      wizardPending={wizardPending}
      workspace={workspace}
    />
  );

  const commandStack = (
    <AgentChatCommandStack
      agentFileChanges={agentFileChanges}
      agentPlanSummaryCard={agentPlanSummaryCard}
      awaitingReply={awaitingReply}
      bottomTodoCollapsed={bottomTodoCollapsed}
      bottomTodoLeaving={bottomTodoLeaving}
      bottomTodoLockedMode={bottomTodoLockedMode}
      canSendComposer={canSendComposer}
      composerMode={composerMode}
      composerSegments={composerSegments}
      fileChangesDismissed={fileChangesDismissed}
      hasConversation={hasConversation}
      isEditorRail={isEditorRail}
      onDismissRevertNotice={onDismissRevertNotice}
      onKeepAllEdits={onKeepAllEdits}
      onKeepFileEdit={onKeepFileEdit}
      onOpenAgentConversationFile={onOpenAgentConversationFile}
      onRevertAllEdits={onRevertAllEdits}
      onRevertFileEdit={onRevertFileEdit}
      renderedBottomTodos={renderedBottomTodos}
      respondToolApproval={respondToolApproval}
      revertNotice={revertNotice}
      revertableSnapshotPaths={revertableSnapshotPaths}
      scrollMessagesToBottom={scrollMessagesToBottom}
      setComposerSegments={setComposerSegments}
      sharedComposerProps={sharedComposerProps}
      showScrollToBottomButton={showScrollToBottomButton}
      t={t}
      toggleBottomTodoCollapsed={toggleBottomTodoCollapsed}
      toolApprovalRequest={toolApprovalRequest}
    />
  );

  if (isEditorRail) {
    return (
      <>
        <div
          className={`ref-chat-drop-zone ${chatPanelFileDragOver ? "is-file-drag-over" : ""}`}
          onDragEnter={onChatPanelDragEnter}
          onDragLeave={onChatPanelDragLeave}
          onDragOver={onChatPanelDragOver}
          onDrop={onChatPanelDrop}
          onDropCapture={onChatPanelDropCapture}
        >
          <div className="ref-editor-chat-body">
            {hasConversation ? (
              <>
                {editorContextStrip}
                {messagesEl}
              </>
            ) : (
              <>
                {editorRailHeroComposer}
                {editorContextStrip}
                <div aria-hidden className="ref-editor-rail-message-spring" />
              </>
            )}
          </div>
          {sharedOverlays}
          {commandStack}
        </div>
      </>
    );
  }

  return (
    <>
      <div
        className={`ref-chat-drop-zone ${chatPanelFileDragOver ? "is-file-drag-over" : ""}`}
        onDragEnter={onChatPanelDragEnter}
        onDragLeave={onChatPanelDragLeave}
        onDragOver={onChatPanelDragOver}
        onDrop={onChatPanelDrop}
        onDropCapture={onChatPanelDropCapture}
      >
        {messagesEl}
        {hasConversation ? null : <div className="ref-hero-spacer" />}
        {sharedOverlays}
        {commandStack}
      </div>
    </>
  );
});

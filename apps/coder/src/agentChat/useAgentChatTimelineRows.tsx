import {
  type ComponentProps,
  type CSSProperties,
  type Dispatch,
  isValidElement,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { assistantMessageUsesAgentToolProtocol } from "../agentChatSegments";
import type { ChatComposer } from "../ChatComposer";
import { ChatMarkdown } from "../ChatMarkdown";
import type { ComposerSegment } from "../composerSegments";
import type { TeamSessionState } from "../hooks/useTeamSession";
import { isChatAssistantErrorLine, type TFunction } from "../i18n";
import type { TurnTokenUsage } from "../ipcTypes";
import type { UserMessagePart } from "../messageParts";
import type {
  useLiveAssistantBlocks,
  useStreamingToolPreview,
} from "../streamingStore";
import { TeamPlanReviewPanel } from "../TeamPlanReviewPanel";
import { TeamPlanRevisionCard } from "../TeamPlanRevisionCard";
import { TeamRoleAvatar } from "../TeamRoleAvatar";
import type { buildTeamConversationTimeline } from "../teamChatTimeline";
import type { ChatMessage } from "../threadTypes";
import { AgentUserMessageRow } from "./AgentUserMessageRow";
import { sanitizeTeamCriteria } from "./chatLayoutUtils";
import type {
  AgentChatPanelProps,
  ChatRenderRow,
  SharedComposerProps,
} from "./types";

export type UseAgentChatTimelineRowsArgs = {
  t: TFunction;
  composerMode: ComponentProps<typeof ChatComposer>["composerMode"];
  currentId: string | null;
  workspace: string | null;
  hasConversation: boolean;
  awaitingReply: boolean;
  displayMessages: ChatMessage[];
  persistedMessageCount: number;
  lastAssistantMessageIndex: number;
  latestUserMessageIndex: number | null;
  lastAssistantInLatestTurnIndex: number;
  conversationRenderKey: string;
  streamStartedAtRef: RefObject<number | null>;
  firstTokenAtRef: RefObject<number | null>;
  thoughtSecondsByThread: Record<string, number>;
  lastTurnUsage: TurnTokenUsage | null;
  streaming: string;
  streamingThinking: string;
  streamingToolPreview: ReturnType<typeof useStreamingToolPreview>;
  liveAssistantBlocks: ReturnType<typeof useLiveAssistantBlocks>;
  effectiveActiveTurnSpacerPx: number;
  resendFromUserIndex: number | null;
  inlineResendRootRef: RefObject<HTMLDivElement | null>;
  inlineResendSegments: ComposerSegment[];
  setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
  canSendInlineResend: boolean;
  cachedUserMessageToSegments: (
    content: string,
    parts?: UserMessagePart[]
  ) => ComposerSegment[];
  onOpenWorkspaceFile: (rel: string) => void;
  onStartInlineResend: (
    userMessageIndex: number,
    content: string,
    parts?: UserMessagePart[]
  ) => void;
  sharedComposerProps: SharedComposerProps;
  onOpenAgentConversationFile: AgentChatPanelProps["onOpenAgentConversationFile"];
  onRunCommand: (cmd: string) => void;
  revertedChangeKeys: ReadonlySet<string>;
  revertedFiles: ReadonlySet<string>;
  notifyPreflightLayoutChange: () => void;
  shouldInstantTogglePreflight: () => boolean;
  messageStartIndex: number;
  subAgentTaskCards: ReactNode;
  teamSession: TeamSessionState | null;
  teamConversationTimeline: ReturnType<
    typeof buildTeamConversationTimeline
  > | null;
  onSelectTeamExpert: (taskId: string) => void;
  onTeamPlanApprove: (proposalId: string, feedback?: string) => void;
  onTeamPlanReject: (proposalId: string, feedback?: string) => void;
  notifyTeamCardLayoutChange: () => void;
  renderRowsRef: RefObject<ChatRenderRow[]>;
  stickyUserIndex: number | null;
  stickyUserTopPx: number;
};

/**
 * 组装消息列表（含 preflight 过程区、Team 时间线与 sticky turn 分组容器）。
 */
export function useAgentChatTimelineRows({
  t,
  composerMode,
  currentId,
  workspace,
  hasConversation,
  awaitingReply,
  displayMessages,
  persistedMessageCount,
  lastAssistantMessageIndex,
  latestUserMessageIndex,
  lastAssistantInLatestTurnIndex,
  conversationRenderKey,
  streamStartedAtRef,
  firstTokenAtRef,
  thoughtSecondsByThread,
  lastTurnUsage,
  streaming,
  streamingThinking,
  streamingToolPreview,
  liveAssistantBlocks,
  effectiveActiveTurnSpacerPx,
  resendFromUserIndex,
  inlineResendRootRef,
  inlineResendSegments,
  setInlineResendSegments,
  canSendInlineResend,
  cachedUserMessageToSegments,
  onOpenWorkspaceFile,
  onStartInlineResend,
  sharedComposerProps,
  onOpenAgentConversationFile,
  onRunCommand,
  revertedChangeKeys,
  revertedFiles,
  notifyPreflightLayoutChange,
  shouldInstantTogglePreflight,
  messageStartIndex,
  subAgentTaskCards,
  teamSession,
  teamConversationTimeline,
  onSelectTeamExpert,
  onTeamPlanApprove,
  onTeamPlanReject,
  notifyTeamCardLayoutChange,
  renderRowsRef,
  stickyUserIndex,
  stickyUserTopPx,
}: UseAgentChatTimelineRowsArgs) {
  /**
   * 构造 assistant row 与 user 气泡之间的「过程区」props（live thought + 是否 streaming）。
   * 提取为内部函数，供 messageNodeAtIndex 与构建 preflight row 时复用。
   */
  const computeAssistantRuntime = (i: number) => {
    const m = displayMessages[i]!;
    const isLast = i === displayMessages.length - 1;
    const stAt = streamStartedAtRef.current;
    const ftAt = firstTokenAtRef.current;
    const showLiveThought =
      isLast &&
      m.role === "assistant" &&
      awaitingReply &&
      composerMode !== "team";
    const agentOrPlanStreaming =
      (composerMode === "agent" || composerMode === "plan") &&
      awaitingReply &&
      isLast;
    const frozenSec =
      !awaitingReply && isLast && m.role === "assistant" && currentId
        ? thoughtSecondsByThread[currentId]
        : undefined;

    let liveThoughtMeta: ComponentProps<
      typeof ChatMarkdown
    >["liveThoughtMeta"] = null;
    if (showLiveThought && stAt) {
      const assistantTurnHasOutput =
        streaming.trim().length > 0 ||
        streamingToolPreview != null ||
        (agentOrPlanStreaming && liveAssistantBlocks.blocks.length > 0);
      const phase = assistantTurnHasOutput ? "streaming" : "thinking";
      const elapsed =
        phase === "thinking"
          ? Math.max(0, (Date.now() - stAt) / 1000)
          : ftAt
            ? Math.max(0, (ftAt - stAt) / 1000)
            : Math.max(0, (Date.now() - stAt) / 1000);
      liveThoughtMeta = {
        elapsedSeconds: elapsed,
        phase,
        streamingThinking,
      };
    } else if (frozenSec != null) {
      liveThoughtMeta = {
        elapsedSeconds: frozenSec,
        phase: "done",
        tokenUsage: isLast ? lastTurnUsage : null,
      };
    }

    return { agentOrPlanStreaming, isLast, liveThoughtMeta };
  };

  const messageNodeAtIndex = (i: number): ReactNode => {
    const m = displayMessages[i];
    if (!m) {
      return null;
    }
    const convoKey = conversationRenderKey;
    const { isLast, agentOrPlanStreaming, liveThoughtMeta } =
      computeAssistantRuntime(i);
    const assistantTurnFocusFillPx =
      m.role === "assistant" &&
      i === lastAssistantMessageIndex &&
      i === displayMessages.length - 1
        ? effectiveActiveTurnSpacerPx
        : 0;

    const pendingEmptyAssistant =
      m.role === "assistant" &&
      m.content.trim() === "" &&
      awaitingReply &&
      isLast &&
      streamingToolPreview == null &&
      !(
        agentOrPlanStreaming &&
        (liveAssistantBlocks.blocks.length > 0 || liveThoughtMeta != null)
      );
    const userMessageIndex =
      i < persistedMessageCount && m.role === "user" ? i : -1;
    const isEditingThisUser =
      userMessageIndex >= 0 && resendFromUserIndex === userMessageIndex;

    if (m.role === "user") {
      const userSegs = cachedUserMessageToSegments(m.content, m.parts);
      return (
        <AgentUserMessageRow
          awaitingReply={awaitingReply}
          canSendInlineResend={canSendInlineResend}
          content={m.content}
          inlineResendRootRef={inlineResendRootRef}
          inlineResendSegments={inlineResendSegments}
          isEditingThisUser={isEditingThisUser}
          onOpenWorkspaceFile={onOpenWorkspaceFile}
          onStartInlineResend={onStartInlineResend}
          parts={m.parts}
          setInlineResendSegments={setInlineResendSegments}
          sharedComposerProps={sharedComposerProps}
          t={t}
          userMessageIndex={userMessageIndex}
          userSegments={userSegs}
        />
      );
    }

    /**
     * Agent / Plan 模式下「过程内容」已经被搬到 user 气泡正下方的 preflight row（见
     * buildFlatMessageRows），assistant 气泡只渲染 outcome（file_edit / 收尾总结等）。
     * 其他场景（普通聊天、错误气泡、ask/debug 等）保持 'all' 整段渲染。
     */
    const useAgentSplit =
      m.role === "assistant" &&
      (composerMode === "plan" ||
        composerMode === "agent" ||
        assistantMessageUsesAgentToolProtocol(m.content)) &&
      !isChatAssistantErrorLine(m.content, t);
    const chatRenderMode: ComponentProps<typeof ChatMarkdown>["renderMode"] =
      useAgentSplit ? "outcome" : "all";

    return (
      <div
        className="ref-msg-slot ref-msg-slot--assistant"
        key={`a-${convoKey}-${i}`}
      >
        <div className="ref-msg-assistant-body">
          {pendingEmptyAssistant ? (
            <>
              <span aria-hidden className="ref-bubble-pending">
                <span className="ref-bubble-pending-dot" />
                <span className="ref-bubble-pending-dot" />
                <span className="ref-bubble-pending-dot" />
              </span>
              {assistantTurnFocusFillPx > 0 ? (
                <div
                  aria-hidden
                  className="ref-md-root ref-md-root--agent-chat"
                  data-turn-focus-fill-px={String(assistantTurnFocusFillPx)}
                  style={{ paddingBottom: `${assistantTurnFocusFillPx}px` }}
                />
              ) : null}
            </>
          ) : (
            <ChatMarkdown
              agentUi={
                composerMode === "plan" ||
                composerMode === "agent" ||
                assistantMessageUsesAgentToolProtocol(m.content)
              }
              allowAgentFileActions={
                composerMode === "agent" &&
                !awaitingReply &&
                i === lastAssistantMessageIndex
              }
              assistantBubbleVariant={
                m.role === "assistant" && isChatAssistantErrorLine(m.content, t)
                  ? "error"
                  : "default"
              }
              content={m.content}
              hidePendingActivityTextCluster
              liveAgentBlocksState={
                agentOrPlanStreaming ? liveAssistantBlocks : null
              }
              liveThoughtMeta={agentOrPlanStreaming ? liveThoughtMeta : null}
              onOpenAgentFile={onOpenAgentConversationFile}
              onRunCommand={onRunCommand}
              planUi={composerMode === "plan"}
              renderMode={chatRenderMode}
              revertedChangeKeys={revertedChangeKeys}
              revertedPaths={revertedFiles}
              showAgentWorking={agentOrPlanStreaming}
              skipPlanTodo
              streamingToolPreview={
                agentOrPlanStreaming ? streamingToolPreview : null
              }
              turnFocusFillPx={assistantTurnFocusFillPx}
              typewriter={isLast && awaitingReply}
              workspaceRoot={workspace}
            />
          )}
        </div>
      </div>
    );
  };

  /**
   * 渲染挂在 user 气泡正下方的「过程区」独立行。
   * 数据源是「下一条 assistant 消息」的 content + liveBlocks（如果该 assistant 是流式末条）。
   * 不带 `data-msg-index`，高度通过 `data-preflight-for` 由测量 effect 写入
   * `preflightRowHeightsRef`，仅参与向上懒加载的高度预算。
   */
  const buildPreflightRowForAssistant = (
    assistantIdx: number,
    turnOwnerUserIndex: number | null
  ): ChatRenderRow | null => {
    const m = displayMessages[assistantIdx];
    if (!m || m.role !== "assistant") return null;
    if (
      composerMode === "team" ||
      composerMode === "ask" ||
      composerMode === "debug"
    )
      return null;
    if (isChatAssistantErrorLine(m.content, t)) return null;
    const useAgentSplit =
      composerMode === "plan" ||
      composerMode === "agent" ||
      assistantMessageUsesAgentToolProtocol(m.content);
    if (!useAgentSplit) return null;

    const { agentOrPlanStreaming, liveThoughtMeta } =
      computeAssistantRuntime(assistantIdx);

    // 完整复用 assistant 气泡的双层 DOM（slot + body），让浏览器自动产出与下方
    // assistant 气泡 .ref-md-root--agent-chat 完全相同的内容宽度，无须任何手动计算。
    const rowId = `row-${conversationRenderKey}-preflight-${assistantIdx}`;
    return {
      className: "ref-msg-row-measure ref-msg-preflight-row",
      content: (
        <div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--preflight">
          <div className="ref-msg-assistant-body">
            <ChatMarkdown
              agentUi
              content={m.content}
              hidePendingActivityTextCluster
              liveAgentBlocksState={
                agentOrPlanStreaming ? liveAssistantBlocks : null
              }
              liveThoughtMeta={agentOrPlanStreaming ? liveThoughtMeta : null}
              onOpenAgentFile={onOpenAgentConversationFile}
              onPreflightLayoutChange={notifyPreflightLayoutChange}
              onRunCommand={onRunCommand}
              planUi={composerMode === "plan"}
              preserveLivePreflight={agentOrPlanStreaming}
              renderMode="preflight"
              revertedChangeKeys={revertedChangeKeys}
              revertedPaths={revertedFiles}
              shouldInstantTogglePreflight={shouldInstantTogglePreflight}
              showAgentWorking={agentOrPlanStreaming}
              skipPlanTodo
              streamingToolPreview={
                agentOrPlanStreaming ? streamingToolPreview : null
              }
              typewriter={agentOrPlanStreaming && awaitingReply}
              workspaceRoot={workspace}
            />
          </div>
        </div>
      ),
      dataPreflightFor: assistantIdx,
      isTurnStart: false,
      key: rowId,
      messageIndex: null,
      rowId,
      stickyUserIndex: null,
      turnOwnerUserIndex,
    };
  };

  const buildMessageRow = (
    messageIndex: number,
    turnOwnerUserIndex: number | null
  ): ChatRenderRow => {
    const message = displayMessages[messageIndex]!;
    const isTurnStart = message.role === "user";
    const rowId = `row-${conversationRenderKey}-${messageIndex}`;
    return {
      className: `ref-msg-row-measure${message.role === "assistant" ? " ref-msg-row-measure--assistant" : ""}`,
      content: messageNodeAtIndex(messageIndex),
      dataMsgIndex: messageIndex,
      isTurnStart,
      key: rowId,
      messageIndex,
      rowId,
      stickyUserIndex: isTurnStart ? messageIndex : null,
      turnOwnerUserIndex,
    };
  };

  const buildSubAgentTaskCardsRow = (
    turnOwnerUserIndex: number | null
  ): ChatRenderRow => ({
    className: "ref-msg-row-measure ref-msg-row-measure--assistant",
    content: (
      <div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--sub-agents">
        <div className="ref-msg-assistant-body">{subAgentTaskCards}</div>
      </div>
    ),
    isTurnStart: false,
    key: `row-${conversationRenderKey}-sub-agents`,
    messageIndex: null,
    rowId: `row-${conversationRenderKey}-sub-agents`,
    stickyUserIndex: null,
    turnOwnerUserIndex,
  });

  const buildFlatMessageRows = (): ChatRenderRow[] => {
    const t0 = import.meta.env.DEV ? performance.now() : 0;
    const rows: ChatRenderRow[] = [];
    let turnOwnerUserIndex: number | null = null;
    for (let i = messageStartIndex - 1; i >= 0; i--) {
      if (displayMessages[i]?.role === "user") {
        turnOwnerUserIndex = i;
        break;
      }
    }
    for (let i = messageStartIndex; i < displayMessages.length; i++) {
      const m = displayMessages[i]!;
      // assistant 之前如有 preflight 内容，先插入一条独立 preflight row（贴在前一条 user 下方）
      if (m.role === "assistant") {
        const preflightRow = buildPreflightRowForAssistant(
          i,
          turnOwnerUserIndex
        );
        if (preflightRow) rows.push(preflightRow);
        if (subAgentTaskCards && i === lastAssistantInLatestTurnIndex) {
          rows.push(buildSubAgentTaskCardsRow(turnOwnerUserIndex));
        }
        rows.push(buildMessageRow(i, turnOwnerUserIndex));
        continue;
      }
      turnOwnerUserIndex = i;
      rows.push(buildMessageRow(i, turnOwnerUserIndex));
      if (
        subAgentTaskCards &&
        lastAssistantInLatestTurnIndex === -1 &&
        latestUserMessageIndex === i
      ) {
        rows.push(buildSubAgentTaskCardsRow(turnOwnerUserIndex));
      }
    }
    if (import.meta.env.DEV) {
      const elapsed = performance.now() - t0;
      if (elapsed > 12) {
        console.log(
          `[perf] renderChatMessageList: ${elapsed.toFixed(1)}ms, slice=${rows.length}/${displayMessages.length}, awaiting=${awaitingReply}`
        );
      }
    }
    return rows;
  };

  const buildTeamLeaderRow = (
    turnOwnerUserIndex: number | null,
    contentOverride?: string
  ): ChatRenderRow | null => {
    if (!teamSession || composerMode !== "team" || !hasConversation) {
      return null;
    }
    const workflow = teamSession.leaderWorkflow;
    const content = contentOverride ?? teamSession.leaderMessage ?? "";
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
      return null;
    }
    if (hideAsDuplicateTerminalReply) {
      return null;
    }
    const liveThoughtMeta =
      isWorking || workflow?.streamingThinking
        ? {
            elapsedSeconds: 0,
            phase: (workflow?.streaming?.trim() ? "streaming" : "thinking") as
              | "thinking"
              | "streaming"
              | "done",
            streamingThinking: workflow?.streamingThinking ?? "",
            tokenUsage: workflow?.lastTurnUsage ?? null,
          }
        : null;
    const rowId = `row-${conversationRenderKey}-team-leader`;

    return {
      className: "ref-msg-row-measure ref-msg-row-measure--team-leader",
      content: (
        <div className="ref-msg-slot ref-msg-slot--assistant">
          <div className="ref-msg-assistant-body">
            <ChatMarkdown
              agentUi
              content={content}
              hidePendingActivityTextCluster
              liveAgentBlocksState={workflow?.liveBlocks ?? null}
              liveThoughtMeta={liveThoughtMeta}
              onOpenAgentFile={onOpenAgentConversationFile}
              onRunCommand={onRunCommand}
              revertedChangeKeys={revertedChangeKeys}
              revertedPaths={revertedFiles}
              showAgentWorking={isWorking}
              skipPlanTodo
              typewriter={isWorking}
              workspaceRoot={workspace}
            />
          </div>
        </div>
      ),
      dataContentBottom: true,
      isTurnStart: false,
      key: rowId,
      messageIndex: null,
      rowId,
      stickyUserIndex: null,
      turnOwnerUserIndex,
    };
  };

  const buildHistoricalTeamLeaderRow = (
    turnOwnerUserIndex: number | null,
    content: string,
    rowKey: string
  ): ChatRenderRow => {
    const rowId = `row-${conversationRenderKey}-${rowKey}`;
    return {
      className: "ref-msg-row-measure ref-msg-row-measure--team-leader",
      content: (
        <div className="ref-msg-slot ref-msg-slot--assistant">
          <div className="ref-msg-assistant-body">
            <ChatMarkdown
              agentUi
              content={content}
              hidePendingActivityTextCluster
              onOpenAgentFile={onOpenAgentConversationFile}
              onRunCommand={onRunCommand}
              revertedChangeKeys={revertedChangeKeys}
              revertedPaths={revertedFiles}
              skipPlanTodo
              workspaceRoot={workspace}
            />
          </div>
        </div>
      ),
      dataContentBottom: true,
      isTurnStart: false,
      key: rowId,
      messageIndex: null,
      rowId,
      stickyUserIndex: null,
      turnOwnerUserIndex,
    };
  };

  const buildTeamTaskRow = (
    turnOwnerUserIndex: number | null,
    item: {
      id: string;
      roleType: Parameters<typeof TeamRoleAvatar>[0]["roleType"];
      expertAssignmentKey?: string;
      expertId?: string;
      roleKind: "specialist" | "reviewer";
      expertName: string;
      description: string;
      acceptanceCriteria?: string[];
      status: "pending" | "in_progress" | "completed" | "failed" | "revision";
    }
  ): ChatRenderRow => {
    const criteria = sanitizeTeamCriteria(item.acceptanceCriteria);
    const rowId = `row-${conversationRenderKey}-team-item-${item.id}`;
    return {
      className: "ref-msg-row-measure ref-msg-row-measure--team-item",
      content: (
        <div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-item">
          <button
            className={`ref-team-timeline-item ${teamSession?.selectedTaskId === item.id ? "is-active" : ""}`}
            onClick={() => onSelectTeamExpert(item.id)}
            type="button"
          >
            <TeamRoleAvatar
              assignmentKey={item.expertAssignmentKey ?? item.expertId}
              roleType={item.roleType}
            />
            <span className="ref-team-timeline-item-copy">
              <span className="ref-team-timeline-item-meta">
                {t(`team.timeline.role.${item.roleKind}`)}
              </span>
              <span className="ref-team-timeline-item-title">
                {item.expertName}
              </span>
              <span className="ref-team-timeline-item-body">
                {item.description}
              </span>
              {criteria.length > 0 ? (
                <ul className="ref-team-timeline-item-criteria">
                  {criteria.map((criterion, idx) => (
                    <li key={idx}>{criterion}</li>
                  ))}
                </ul>
              ) : null}
            </span>
            <span
              className={`ref-team-expert-status ref-team-expert-status--${item.status}`}
            >
              {item.status === "in_progress" ? (
                <span className="ref-team-pulse" />
              ) : null}
              {t(`team.timeline.status.${item.status}`)}
            </span>
          </button>
        </div>
      ),
      dataContentBottom: true,
      isTurnStart: false,
      key: rowId,
      messageIndex: null,
      rowId,
      stickyUserIndex: null,
      turnOwnerUserIndex,
    };
  };

  const buildTeamTimelineRows = (): ChatRenderRow[] => {
    const nodes = buildFlatMessageRows();
    if (
      !teamSession ||
      composerMode !== "team" ||
      !hasConversation ||
      !teamConversationTimeline
    ) {
      return nodes;
    }
    const teamTimeline = teamConversationTimeline;
    const turnOwnerUserIndex = latestUserMessageIndex;
    const timelineRows = teamTimeline.entries.map((entry) => {
      if (entry.kind === "leader_message") {
        return buildHistoricalTeamLeaderRow(
          turnOwnerUserIndex,
          entry.content,
          entry.id
        );
      }
      if (entry.kind === "plan_proposal") {
        const rowId = `row-${conversationRenderKey}-${entry.id}`;
        return {
          className: "ref-msg-row-measure ref-msg-row-measure--team-plan",
          content: (
            <div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-plan">
              <TeamPlanReviewPanel
                hideSummary={entry.hideSummary}
                onApprove={(fb) =>
                  onTeamPlanApprove(entry.proposal.proposalId, fb)
                }
                onHeightMayChange={notifyTeamCardLayoutChange}
                onReject={(fb) =>
                  onTeamPlanReject(entry.proposal.proposalId, fb)
                }
                proposal={entry.proposal}
              />
            </div>
          ),
          dataContentBottom: true,
          isTurnStart: false,
          key: rowId,
          messageIndex: null,
          rowId,
          stickyUserIndex: null,
          turnOwnerUserIndex,
        };
      }
      if (entry.kind === "plan_revision") {
        const rowId = `row-${conversationRenderKey}-${entry.id}`;
        return {
          className: "ref-msg-row-measure ref-msg-row-measure--team-plan",
          content: (
            <div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--team-plan">
              <TeamPlanRevisionCard
                onHeightMayChange={notifyTeamCardLayoutChange}
                revision={entry.revision}
              />
            </div>
          ),
          dataContentBottom: true,
          isTurnStart: false,
          key: rowId,
          messageIndex: null,
          rowId,
          stickyUserIndex: null,
          turnOwnerUserIndex,
        };
      }
      return buildTeamTaskRow(turnOwnerUserIndex, entry.item);
    });
    const hasTrailingAssistantRow =
      lastAssistantMessageIndex === displayMessages.length - 1 &&
      lastAssistantMessageIndex >= messageStartIndex &&
      displayMessages[displayMessages.length - 1]?.role === "assistant";
    const liveLeaderContent =
      hasTrailingAssistantRow && lastAssistantMessageIndex >= 0
        ? (displayMessages[lastAssistantMessageIndex]?.content ??
          teamTimeline.currentLeaderMessage)
        : teamTimeline.currentLeaderMessage;
    const currentLeaderRow = buildTeamLeaderRow(
      turnOwnerUserIndex,
      liveLeaderContent
    );
    const leaderWorkflow = teamSession.leaderWorkflow;
    const isLiveTeamReply =
      awaitingReply ||
      Boolean(leaderWorkflow?.awaitingReply) ||
      (leaderWorkflow?.liveBlocks.blocks.length ?? 0) > 0 ||
      Boolean(leaderWorkflow?.streamingThinking);
    const shouldKeepLiveLeaderAtBottom =
      teamSession.phase === "synthesizing" ||
      teamSession.phase === "delivering";
    const isTrailingDeliveryMessage = !awaitingReply && hasTrailingAssistantRow;

    if (isLiveTeamReply) {
      if (hasTrailingAssistantRow && nodes.length > 0) {
        nodes.pop();
      }
      if (shouldKeepLiveLeaderAtBottom) {
        nodes.push(...timelineRows);
        if (currentLeaderRow) {
          nodes.push(currentLeaderRow);
        }
        return nodes;
      }
      if (currentLeaderRow) {
        nodes.push(currentLeaderRow);
      }
      nodes.push(...timelineRows);
      return nodes;
    }

    if (isTrailingDeliveryMessage) {
      const trailingAssistant = nodes.length > 0 ? (nodes.pop() ?? null) : null;
      nodes.push(...timelineRows);
      if (currentLeaderRow) {
        nodes.push(currentLeaderRow);
      }
      if (trailingAssistant) {
        nodes.push(trailingAssistant);
      }
      return nodes;
    }

    nodes.push(...timelineRows);
    if (currentLeaderRow) {
      nodes.push(currentLeaderRow);
    }
    return nodes;
  };

  const renderedChatRows =
    composerMode === "team" ? buildTeamTimelineRows() : buildFlatMessageRows();
  renderRowsRef.current = renderedChatRows;
  const renderedChatRowNodes = renderedChatRows.map((row) => {
    const isStickyRow =
      row.stickyUserIndex != null && row.stickyUserIndex === stickyUserIndex;
    const stickyModeClass =
      isStickyRow && composerMode === "team"
        ? " ref-msg-sticky-user-wrap--team"
        : "";
    return (
      <div
        className={`${row.className}${isStickyRow ? " ref-msg-sticky-user-wrap" : ""}${stickyModeClass}`}
        data-content-bottom={row.dataContentBottom ? "true" : undefined}
        data-msg-index={
          row.dataMsgIndex == null ? undefined : String(row.dataMsgIndex)
        }
        data-preflight-for={
          row.dataPreflightFor == null
            ? undefined
            : String(row.dataPreflightFor)
        }
        data-row-id={row.rowId}
        data-turn-owner={
          row.turnOwnerUserIndex == null
            ? undefined
            : String(row.turnOwnerUserIndex)
        }
        data-turn-start={row.isTurnStart ? "true" : undefined}
        key={row.key}
        style={
          isStickyRow
            ? ({
                "--ref-sticky-user-top": `${stickyUserTopPx}px`,
              } as CSSProperties)
            : undefined
        }
      >
        {row.content}
      </div>
    );
  });

  /* 按 turn 分组：同一轮次的消息包在一个 ref-turn-container 内，
	   容器之间用 padding-bottom 提供 assistant → 下一条 user 的安全距离。
	   最新一轮若需要额外补高，会把空间补进最后一条 assistant 的内容容器内部，
	   这样自动置底就以消息容器底部为准，而不是 track 尾部的额外空白。 */
  const renderTurnContainers = (): ReactNode[] => {
    const containers: ReactNode[] = [];
    let currentTurnNodes: ReactNode[] = [];
    let currentTurnOwner: string | null = null;
    type TurnContainerNodeProps = {
      "data-turn-start"?: string;
      "data-turn-owner"?: string;
    };

    for (const node of renderedChatRowNodes) {
      if (!isValidElement<TurnContainerNodeProps>(node)) {
        currentTurnNodes.push(node);
        continue;
      }
      const isTurnStart = node.props["data-turn-start"] === "true";
      const turnOwner =
        typeof node.props["data-turn-owner"] === "string"
          ? node.props["data-turn-owner"]
          : null;

      if (isTurnStart && currentTurnNodes.length > 0) {
        containers.push(
          <div
            className="ref-turn-container"
            data-turn-owner={currentTurnOwner ?? undefined}
            key={`turn-${currentTurnOwner}-${containers.length}`}
          >
            {currentTurnNodes}
          </div>
        );
        currentTurnNodes = [];
      }

      currentTurnNodes.push(node);
      if (isTurnStart) {
        currentTurnOwner = turnOwner ?? null;
      }
    }

    if (currentTurnNodes.length > 0) {
      containers.push(
        <div
          className="ref-turn-container"
          data-turn-owner={currentTurnOwner ?? undefined}
          key={`turn-${currentTurnOwner}-${containers.length}`}
        >
          {currentTurnNodes}
        </div>
      );
    }

    return containers;
  };

  return { renderTurnContainers };
}

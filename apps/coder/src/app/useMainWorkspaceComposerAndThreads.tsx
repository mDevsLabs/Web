import {
  type Dispatch,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useMemo,
} from "react";
import type { SharedComposerProps } from "../agentChat/types";
import type { AgentCustomization } from "../agentSettingsTypes";
import type { ComposerAnchorSlot } from "../ChatComposer";
import type { ComposerMode } from "../ComposerPlusMenu";
import {
  type ComposerSegment,
  userMessageToSegments,
} from "../composerSegments";
import {
  computeComposerContextUsedEstimate,
  DEFAULT_CONTEXT_WINDOW_TOKENS_UI,
} from "../contextMeterFormat";
import type { TFunction } from "../i18n";
import { partsToSegments, type UserMessagePart } from "../messageParts";
import type { UserModelEntry } from "../modelCatalog";
import type { ChatMessage, ThreadInfo } from "../threadTypes";
import type { AtComposerSlot } from "../useComposerAtMention";
import { AgentSidebarThreadItem } from "./AgentSidebarThreadItem";
import { ThreadItem } from "./ThreadItem";

export type UseMainWorkspaceComposerAndThreadsParams = {
  t: TFunction;
  workspace: string | null;
  hasSelectedModel: boolean;
  defaultModel: string;
  modelEntries: UserModelEntry[];
  messages: ChatMessage[];
  composerSegments: ComposerSegment[];
  composerMode: ComposerMode;
  composerPlaceholder: string;
  followUpComposerPlaceholder: string;
  hasConversation: boolean;
  awaitingReply: boolean;
  resendFromUserIndex: number | null;
  setResendFromUserIndex: Dispatch<SetStateAction<number | null>>;
  setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
  plusMenuOpen: boolean;
  setPlusMenuOpen: Dispatch<SetStateAction<boolean>>;
  modelPickerOpen: boolean;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  plusMenuAnchorSlot: ComposerAnchorSlot;
  setPlusMenuAnchorSlot: Dispatch<SetStateAction<ComposerAnchorSlot>>;
  modelPickerAnchorSlot: ComposerAnchorSlot;
  setModelPickerAnchorSlot: Dispatch<SetStateAction<ComposerAnchorSlot>>;
  modelPillLabel: string;
  composerRichHeroRef: RefObject<HTMLDivElement | null>;
  composerRichBottomRef: RefObject<HTMLDivElement | null>;
  composerRichInlineRef: RefObject<HTMLDivElement | null>;
  plusAnchorHeroRef: RefObject<HTMLDivElement | null>;
  plusAnchorBottomRef: RefObject<HTMLDivElement | null>;
  plusAnchorInlineRef: RefObject<HTMLDivElement | null>;
  modelPillHeroRef: RefObject<HTMLDivElement | null>;
  modelPillBottomRef: RefObject<HTMLDivElement | null>;
  modelPillInlineRef: RefObject<HTMLDivElement | null>;
  composerGitBranchAnchorRef: RefObject<HTMLButtonElement | null>;
  persistComposerAttachments: SharedComposerProps["persistComposerAttachments"];
  syncComposerOverlays: (root: HTMLElement, slot: AtComposerSlot) => void;
  handleAtKeyDown: (e: KeyboardEvent<HTMLElement>) => boolean;
  handleSkillKeyDown: (e: KeyboardEvent<HTMLElement>) => boolean;
  handleSlashKeyDown: (e: KeyboardEvent<HTMLElement>) => boolean;
  setPlanQuestion: Dispatch<
    SetStateAction<import("../planParser").PlanQuestion | null>
  >;
  setPlanQuestionRequestId: Dispatch<SetStateAction<string | null>>;
  currentId: string | null;
  clearAgentSession: (threadId: string) => void;
  agentRightSidebarView: string;
  setAgentRightSidebarOpen: Dispatch<SetStateAction<boolean>>;
  mergedAgentCustomization: AgentCustomization;
  editingThreadId: string | null;
  editingThreadTitleDraft: string;
  setEditingThreadTitleDraft: Dispatch<SetStateAction<string>>;
  threadTitleDraftRef: RefObject<string>;
  threadTitleInputRef: RefObject<HTMLInputElement | null>;
  confirmDeleteId: string | null;
  beginThreadTitleEdit: (th: ThreadInfo) => void;
  cancelThreadTitleEdit: () => void;
  commitThreadTitleEdit: () => Promise<void>;
  onDeleteThread: (
    e: React.MouseEvent,
    id: string,
    threadListWorkspace?: string | null
  ) => Promise<void>;
  onSelectThread: (
    id: string,
    threadListWorkspace?: string | null
  ) => Promise<void>;
  unreadAgentThreadIds: Set<string>;
  clearAgentThreadUnread: (threadId: string) => void;
  streamingThreadId: string | null;
};

/**
 * Construit les props partagés du composeur et les callbacks de rendu des fils de discussion.
 */
export function useMainWorkspaceComposerAndThreads({
  t,
  workspace,
  hasSelectedModel,
  defaultModel,
  modelEntries,
  messages,
  composerSegments,
  composerMode,
  composerPlaceholder,
  followUpComposerPlaceholder,
  hasConversation,
  awaitingReply,
  resendFromUserIndex,
  setResendFromUserIndex,
  setInlineResendSegments,
  plusMenuOpen,
  setPlusMenuOpen,
  modelPickerOpen,
  setModelPickerOpen,
  plusMenuAnchorSlot,
  setPlusMenuAnchorSlot,
  modelPickerAnchorSlot,
  setModelPickerAnchorSlot,
  modelPillLabel,
  composerRichHeroRef,
  composerRichBottomRef,
  composerRichInlineRef,
  plusAnchorHeroRef,
  plusAnchorBottomRef,
  plusAnchorInlineRef,
  modelPillHeroRef,
  modelPillBottomRef,
  modelPillInlineRef,
  composerGitBranchAnchorRef,
  persistComposerAttachments,
  syncComposerOverlays,
  handleAtKeyDown,
  handleSkillKeyDown,
  handleSlashKeyDown,
  setPlanQuestion,
  setPlanQuestionRequestId,
  currentId,
  clearAgentSession,
  agentRightSidebarView,
  setAgentRightSidebarOpen,
  mergedAgentCustomization,
  editingThreadId,
  editingThreadTitleDraft,
  setEditingThreadTitleDraft,
  threadTitleDraftRef,
  threadTitleInputRef,
  confirmDeleteId,
  beginThreadTitleEdit,
  cancelThreadTitleEdit,
  commitThreadTitleEdit,
  onDeleteThread,
  onSelectThread,
  unreadAgentThreadIds,
  clearAgentThreadUnread,
  streamingThreadId,
}: UseMainWorkspaceComposerAndThreadsParams) {
  const onBeforeToggleGitBranchPicker = useCallback(() => {
    setPlusMenuOpen(false);
    setModelPickerOpen(false);
  }, [setPlusMenuOpen, setModelPickerOpen]);

  const composerContextMeter = useMemo(() => {
    if (!hasSelectedModel || !defaultModel.trim()) {
      return null;
    }
    const entry = modelEntries.find((e) => e.id === defaultModel);
    const raw = entry?.contextWindowTokens;
    const isDefaultMax = raw == null || !Number.isFinite(raw) || raw <= 0;
    const maxTokens = isDefaultMax
      ? DEFAULT_CONTEXT_WINDOW_TOKENS_UI
      : Math.floor(raw);
    const usedEstimate = computeComposerContextUsedEstimate({
      composerSegments,
      messages,
    });
    return { isDefaultMax, maxTokens, usedEstimate };
  }, [
    hasSelectedModel,
    defaultModel,
    modelEntries,
    messages,
    composerSegments,
  ]);

  // 共享给 ChatComposer（send/abort/newThread/openFile 由 ComposerActionsContext 注入，避免对象整体因箭头函数重建）
  const sharedComposerProps: SharedComposerProps = useMemo(
    () => ({
      atMentionKeyDown: handleAtKeyDown,
      awaitingReply,
      composerContextMeter,
      composerGitBranchAnchorRef,
      composerMode,
      composerPlaceholder,
      composerRichBottomRef,
      composerRichHeroRef,
      composerRichInlineRef,
      followUpComposerPlaceholder,
      hasConversation,
      modelPickerOpen,
      modelPillBottomRef,
      modelPillHeroRef,
      modelPillInlineRef,
      modelPillLabel,
      onBeforeToggleGitBranchPicker,
      persistComposerAttachments,
      plusAnchorBottomRef,
      plusAnchorHeroRef,
      plusAnchorInlineRef,
      plusMenuOpen,
      resendFromUserIndex,
      setInlineResendSegments,
      setModelPickerAnchorSlot,
      setModelPickerOpen,
      setPlusMenuAnchorSlot,
      setPlusMenuOpen,
      setResendFromUserIndex,
      skillInvokeKeyDown: handleSkillKeyDown,
      slashCommandKeyDown: handleSlashKeyDown,
      syncComposerOverlays,
    }),
    [
      composerRichHeroRef,
      composerRichBottomRef,
      composerRichInlineRef,
      plusAnchorHeroRef,
      plusAnchorBottomRef,
      plusAnchorInlineRef,
      modelPillHeroRef,
      modelPillBottomRef,
      modelPillInlineRef,
      composerMode,
      hasConversation,
      composerPlaceholder,
      followUpComposerPlaceholder,
      plusMenuOpen,
      modelPickerOpen,
      modelPillLabel,
      awaitingReply,
      resendFromUserIndex,
      composerGitBranchAnchorRef,
      onBeforeToggleGitBranchPicker,
      composerContextMeter,
      setPlusMenuAnchorSlot,
      setModelPickerOpen,
      setPlusMenuOpen,
      setModelPickerAnchorSlot,
      persistComposerAttachments,
      syncComposerOverlays,
      setResendFromUserIndex,
      setInlineResendSegments,
      handleSkillKeyDown,
      handleSlashKeyDown,
      handleAtKeyDown,
    ]
  );

  /** 内联编辑历史用户消息：v2 消息直接还原 parts；旧消息启发式解析 @ 引用（不拉全量路径列表） */
  const onStartInlineResend = useCallback(
    (userMessageIndex: number, content: string, parts?: UserMessagePart[]) => {
      setPlanQuestion(null);
      setPlanQuestionRequestId(null);
      if (currentId) {
        clearAgentSession(currentId);
      }
      if (agentRightSidebarView === "agents") {
        setAgentRightSidebarOpen(false);
      }
      setResendFromUserIndex(userMessageIndex);
      if (parts && parts.length > 0) {
        setInlineResendSegments(partsToSegments(parts));
        return;
      }
      setInlineResendSegments(
        userMessageToSegments(
          content,
          undefined,
          (mergedAgentCustomization.commands ?? []).map(
            (command) => command.slash
          )
        )
      );
    },
    [
      agentRightSidebarView,
      clearAgentSession,
      currentId,
      mergedAgentCustomization.commands,
      setAgentRightSidebarOpen,
      setInlineResendSegments,
      setPlanQuestion,
      setPlanQuestionRequestId,
      setResendFromUserIndex,
    ]
  );

  const plusMenuAnchorRefForDropdown =
    plusMenuAnchorSlot === "hero"
      ? plusAnchorHeroRef
      : plusMenuAnchorSlot === "bottom"
        ? plusAnchorBottomRef
        : plusAnchorInlineRef;
  const modelPickerAnchorRefForDropdown =
    modelPickerAnchorSlot === "hero"
      ? modelPillHeroRef
      : modelPickerAnchorSlot === "bottom"
        ? modelPillBottomRef
        : modelPillInlineRef;

  const renderThreadItem = useCallback(
    (th: ThreadInfo, threadListWorkspace?: string | null) => (
      <ThreadItem
        beginThreadTitleEdit={beginThreadTitleEdit}
        cancelThreadTitleEdit={cancelThreadTitleEdit}
        commitThreadTitleEdit={commitThreadTitleEdit}
        confirmDeleteId={confirmDeleteId}
        currentId={currentId}
        editingThreadId={editingThreadId}
        editingThreadTitleDraft={editingThreadTitleDraft}
        key={th.id}
        onDeleteThread={onDeleteThread}
        onSelectThread={onSelectThread}
        setEditingThreadTitleDraft={setEditingThreadTitleDraft}
        t={t}
        th={th}
        threadListWorkspace={threadListWorkspace}
        threadTitleDraftRef={threadTitleDraftRef}
        threadTitleInputRef={threadTitleInputRef}
        workspace={workspace}
      />
    ),
    [
      currentId,
      editingThreadId,
      editingThreadTitleDraft,
      t,
      setEditingThreadTitleDraft,
      threadTitleDraftRef,
      threadTitleInputRef,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      onSelectThread,
      confirmDeleteId,
      onDeleteThread,
      workspace,
    ]
  );

  const renderAgentSidebarThreadItem = useCallback(
    (th: ThreadInfo, threadListWorkspace?: string | null) => (
      <AgentSidebarThreadItem
        awaitingReply={awaitingReply}
        beginThreadTitleEdit={beginThreadTitleEdit}
        cancelThreadTitleEdit={cancelThreadTitleEdit}
        commitThreadTitleEdit={commitThreadTitleEdit}
        confirmDeleteId={confirmDeleteId}
        currentId={currentId}
        editingThreadId={editingThreadId}
        editingThreadTitleDraft={editingThreadTitleDraft}
        hasUnreadAgentReply={unreadAgentThreadIds.has(th.id)}
        key={th.id}
        onDeleteThread={onDeleteThread}
        onSelectThread={async (id, root) => {
          clearAgentThreadUnread(id);
          await onSelectThread(id, root);
        }}
        setEditingThreadTitleDraft={setEditingThreadTitleDraft}
        streamingThreadId={awaitingReply ? streamingThreadId : null}
        t={t}
        th={th}
        threadListWorkspace={threadListWorkspace}
        threadTitleDraftRef={threadTitleDraftRef}
        threadTitleInputRef={threadTitleInputRef}
        workspace={workspace}
      />
    ),
    [
      currentId,
      unreadAgentThreadIds,
      awaitingReply,
      streamingThreadId,
      editingThreadId,
      editingThreadTitleDraft,
      t,
      setEditingThreadTitleDraft,
      threadTitleDraftRef,
      threadTitleInputRef,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      clearAgentThreadUnread,
      onSelectThread,
      confirmDeleteId,
      onDeleteThread,
      workspace,
    ]
  );

  return {
    modelPickerAnchorRefForDropdown,
    onStartInlineResend,
    plusMenuAnchorRefForDropdown,
    renderAgentSidebarThreadItem,
    renderThreadItem,
    sharedComposerProps,
  };
}

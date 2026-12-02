import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  clearPersistedAgentFileChanges,
  hashAgentAssistantContent,
  readPersistedAgentFileChanges,
} from "../agentFileChangesPersist";
import type { AgentSessionSnapshot } from "../agentSessionTypes";
import type { TeamSessionSnapshot } from "../hooks/useTeamSession";
import type { ChatMessage } from "../threadTypes";
import { normWorkspaceRootKey } from "../workspaceRootKey";

export type UseMainWorkspaceLifecycleParams = {
  shell: Window["maiShell"] | undefined;
  workspace: string | null;
  setWorkspace: Dispatch<SetStateAction<string | null>>;
  currentId: string | null;
  messages: ChatMessage[];
  messagesThreadId: string | null;
  awaitingReply: boolean;
  resetStreamingSession: (options?: { clearThread?: boolean }) => void;
  clearPlanBuildPendingMarker: () => void;
  resetAgentReviewState: () => void;
  resetComposerState: () => void;
  setLastTurnUsage: Dispatch<
    SetStateAction<import("../ipcTypes").TurnTokenUsage | null>
  >;
  resetPlanState: () => void;
  cancelWorkspaceAliasEdit: () => void;
  resetThreadState: (options?: { keepSidebarThreads?: boolean }) => void;
  setFileChangesDismissed: Dispatch<SetStateAction<boolean>>;
  setDismissedFiles: Dispatch<SetStateAction<Set<string>>>;
  setRevertedFiles: Dispatch<SetStateAction<Set<string>>>;
  setRevertedChangeKeys: Dispatch<SetStateAction<Set<string>>>;
  refreshRevertableSnapshots: (threadId: string) => Promise<unknown>;
  setRevertNotice: Dispatch<SetStateAction<string | null>>;
  restoreTeamSession: (threadId: string, snapshot: TeamSessionSnapshot) => void;
  restoreAgentSession: (
    threadId: string,
    snapshot: AgentSessionSnapshot
  ) => void;
  loadMessages: (
    threadId: string,
    onLoaded?: (
      msgs: ChatMessage[],
      loadedThreadId: string,
      extra?: { teamSession?: unknown; agentSession?: unknown }
    ) => void
  ) => Promise<void>;
  cacheThreadStateForWorkspace: (path: string) => void;
  restoreThreadStateForWorkspace: (path: string) => boolean;
  refreshThreads: (opts?: {
    shouldApply?: () => boolean;
  }) => Promise<string | null>;
  restoreInFlightThreadUiIfNeeded: (threadId: string) => void;
  setWorkspacePickerOpen: Dispatch<SetStateAction<boolean>>;
};

/**
 * Gère le cycle de vie des espaces de travail (changement, cache de fils, restauration des diffs et chargement de messages).
 */
export function useMainWorkspaceLifecycle({
  shell,
  workspace,
  setWorkspace,
  currentId,
  messages,
  messagesThreadId,
  awaitingReply,
  resetStreamingSession,
  clearPlanBuildPendingMarker,
  resetAgentReviewState,
  resetComposerState,
  setLastTurnUsage,
  resetPlanState,
  cancelWorkspaceAliasEdit,
  resetThreadState,
  setFileChangesDismissed,
  setDismissedFiles,
  setRevertedFiles,
  setRevertedChangeKeys,
  refreshRevertableSnapshots,
  setRevertNotice,
  restoreTeamSession,
  restoreAgentSession,
  loadMessages,
  cacheThreadStateForWorkspace,
  restoreThreadStateForWorkspace,
  refreshThreads,
  restoreInFlightThreadUiIfNeeded,
  setWorkspacePickerOpen,
}: UseMainWorkspaceLifecycleParams) {
  const resetWorkspaceEphemeralState = useCallback(() => {
    resetStreamingSession({ clearThread: true });
    clearPlanBuildPendingMarker();
    resetAgentReviewState();
    resetComposerState();
    setLastTurnUsage(null);
    resetPlanState();
    cancelWorkspaceAliasEdit();
  }, [
    resetStreamingSession,
    clearPlanBuildPendingMarker,
    resetAgentReviewState,
    resetComposerState,
    setLastTurnUsage,
    resetPlanState,
    cancelWorkspaceAliasEdit,
  ]);

  const clearWorkspaceConversationState = useCallback(() => {
    resetWorkspaceEphemeralState();
    resetThreadState();
  }, [resetWorkspaceEphemeralState, resetThreadState]);

  /**
   * fileChanges 状态恢复：从 localStorage 读取已保留/撤销记录并同批写入 state。
   * 使用 ref 追踪上次计算的 {threadId, hash}，避免 streaming 期间重复计算。
   * 被 onMessagesLoaded（loadMessages 的 onLoad 回调）和后续 useEffect 共用。
   */
  const fileChangesLastHashRef = useRef<{
    threadId: string | null;
    hash: string;
  }>({ hash: "", threadId: null });
  const restoreFileChangesState = useCallback(
    (
      threadId: string | null,
      msgs: ChatMessage[],
      loadedThreadId: string | null
    ) => {
      if (!threadId || loadedThreadId !== threadId) {
        if (
          fileChangesLastHashRef.current.threadId === null &&
          fileChangesLastHashRef.current.hash === ""
        )
          return;
        fileChangesLastHashRef.current = { hash: "", threadId: null };
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      const last = [...msgs].reverse().find((m) => m.role === "assistant");
      const content = last?.content ?? "";
      if (!content.trim()) {
        if (
          fileChangesLastHashRef.current.threadId === threadId &&
          fileChangesLastHashRef.current.hash === ""
        )
          return;
        fileChangesLastHashRef.current = { hash: "", threadId };
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      const hash = hashAgentAssistantContent(content);
      if (
        fileChangesLastHashRef.current.threadId === threadId &&
        fileChangesLastHashRef.current.hash === hash
      ) {
        return; // 相同 hash，跳过重复计算
      }
      fileChangesLastHashRef.current = { hash, threadId };
      const stored = readPersistedAgentFileChanges(threadId);
      if (!stored || stored.contentHash !== hash) {
        if (stored) clearPersistedAgentFileChanges(threadId);
        setFileChangesDismissed(false);
        setDismissedFiles(new Set());
        setRevertedFiles(new Set());
        setRevertedChangeKeys(new Set());
        return;
      }
      setFileChangesDismissed(stored.fileChangesDismissed);
      setDismissedFiles(new Set(stored.dismissedPaths));
      setRevertedFiles(new Set(stored.revertedPaths));
      setRevertedChangeKeys(new Set(stored.revertedChangeKeys));
    },
    [
      setFileChangesDismissed,
      setDismissedFiles,
      setRevertedFiles,
      setRevertedChangeKeys,
    ]
  );

  // 上一轮 awaitingReply 状态：用来在 turn 结束（true → false）时同步一次真实快照集合。
  const prevAwaitingReplyRef = useRef(false);
  useEffect(() => {
    const was = prevAwaitingReplyRef.current;
    prevAwaitingReplyRef.current = awaitingReply;
    if (was && !awaitingReply && currentId) {
      void refreshRevertableSnapshots(currentId);
    }
  }, [awaitingReply, currentId, refreshRevertableSnapshots]);

  const onMessagesLoaded = useCallback(
    (
      msgs: ChatMessage[],
      threadId: string,
      extra?: { teamSession?: unknown; agentSession?: unknown }
    ) => {
      restoreFileChangesState(threadId, msgs, threadId);
      // 切换 thread / 启动加载消息后，同步一次"还能撤销"的真实集合，
      // 让 AgentFileChangesPanel 的撤销按钮按真实快照状态置灰。
      void refreshRevertableSnapshots(threadId);
      setRevertNotice(null);
      if (extra?.teamSession && typeof extra.teamSession === "object") {
        restoreTeamSession(
          threadId,
          extra.teamSession as TeamSessionSnapshot
        );
      }
      if (extra?.agentSession && typeof extra.agentSession === "object") {
        restoreAgentSession(
          threadId,
          extra.agentSession as AgentSessionSnapshot
        );
        if (shell) {
          void shell.invoke("agent:getSession", threadId);
        }
      }
    },
    [
      restoreFileChangesState,
      restoreTeamSession,
      restoreAgentSession,
      refreshRevertableSnapshots,
      setRevertNotice,
      shell,
    ]
  );

  useEffect(() => {
    if (!shell || !currentId) {
      return;
    }
    // 避免与 onSelectThread 中的手动调用重复
    if (messagesThreadId === currentId) return;
    void loadMessages(currentId, onMessagesLoaded);
  }, [shell, currentId, loadMessages, messagesThreadId, onMessagesLoaded]);

  /**
   * 从 localStorage 恢复「已保留/已撤销全部」或逐文件忽略，绑定当前线程最后一条助手正文。
   * 降级为 useEffect（不涉及 DOM 测量）：主路径已由 onMessagesLoaded 在 startTransition
   * 内同批设置，此处仅作为 streaming 期间和 currentId 变化的兜底。
   * hash 相同时 restoreFileChangesState 内部短路，不触发额外 setState。
   */
  useEffect(() => {
    restoreFileChangesState(currentId, messages, messagesThreadId);
  }, [currentId, messages, messagesThreadId, restoreFileChangesState]);

  const workspaceSwitchSeqRef = useRef(0);
  const applyWorkspacePath = useCallback(
    async (next: string) => {
      const seq = ++workspaceSwitchSeqRef.current;
      const mark = (suffix: string) => {
        try {
          performance.mark(`void-ws-${seq}-${suffix}`);
        } catch {
          /* ignore */
        }
      };
      const measure = (
        name: string,
        startSuffix: string,
        endSuffix: string
      ) => {
        try {
          performance.measure(
            name,
            `void-ws-${seq}-${startSuffix}`,
            `void-ws-${seq}-${endSuffix}`
          );
        } catch {
          /* ignore */
        }
      };
      const t0 = performance.now();
      console.log(`[perf][renderer] workspace switch START → ${next}`);
      mark("start");
      if (
        workspace &&
        normWorkspaceRootKey(workspace) !== normWorkspaceRootKey(next)
      ) {
        cacheThreadStateForWorkspace(workspace);
      }
      resetWorkspaceEphemeralState();
      const restoredFromCache = restoreThreadStateForWorkspace(next);
      if (!restoredFromCache) {
        resetThreadState({ keepSidebarThreads: true });
      }
      setWorkspace(next);
      mark("workspace-set");
      console.log(
        `[perf][renderer] workspace:openPath+setState done in ${(performance.now() - t0).toFixed(1)}ms` +
          (restoredFromCache ? " (cache restored)" : "")
      );
      // 后台补齐线程/消息：打开工作区的交互先完成，慢 IPC 不再卡住 workspace 切换。
      void (async () => {
        const isLatestWorkspaceSwitch = () =>
          workspaceSwitchSeqRef.current === seq;
        const threadId = await refreshThreads({
          shouldApply: isLatestWorkspaceSwitch,
        });
        if (!isLatestWorkspaceSwitch()) {
          return;
        }
        mark("threads-done");
        measure("void-ws:apply-path:threads", "start", "threads-done");
        console.log(
          `[perf][renderer] refreshThreads IPC round-trip done in ${(performance.now() - t0).toFixed(1)}ms`
        );
        if (threadId) {
          await loadMessages(threadId, onMessagesLoaded);
          if (!isLatestWorkspaceSwitch()) {
            return;
          }
          restoreInFlightThreadUiIfNeeded(threadId);
          mark("messages-done");
          measure(
            "void-ws:apply-path:messages",
            "threads-done",
            "messages-done"
          );
          console.log(
            `[perf][renderer] loadMessages done in ${(performance.now() - t0).toFixed(1)}ms`
          );
        }
      })();
    },
    [
      workspace,
      cacheThreadStateForWorkspace,
      resetWorkspaceEphemeralState,
      restoreThreadStateForWorkspace,
      resetThreadState,
      setWorkspace,
      refreshThreads,
      loadMessages,
      onMessagesLoaded,
      restoreInFlightThreadUiIfNeeded,
    ]
  );

  const openWorkspaceByPath = useCallback(
    async (path: string): Promise<boolean> => {
      if (!shell) {
        setWorkspacePickerOpen(true);
        return false;
      }
      const r = (await shell.invoke("workspace:openPath", path)) as {
        ok: boolean;
        path?: string;
        error?: string;
      };
      if (r.ok && r.path) {
        // 主进程解析后的根路径与当前 workspace 相同时勿再 applyWorkspacePath，否则会 clearWorkspaceConversationState
        // 把消息清空（侧栏 threadWorkspaceRoot 与 workspace 字符串略不一致时易误触发）。
        if (
          workspace &&
          normWorkspaceRootKey(r.path) === normWorkspaceRootKey(workspace)
        ) {
          if (import.meta.env.DEV) {
            console.log(
              "[perf] openWorkspaceByPath: skip apply (resolved path matches current workspace)"
            );
          }
          return true;
        }
        await applyWorkspacePath(r.path);
        return true;
      }
      setWorkspacePickerOpen(true);
      return false;
    },
    [shell, applyWorkspacePath, workspace, setWorkspacePickerOpen]
  );

  return {
    applyWorkspacePath,
    clearWorkspaceConversationState,
    onMessagesLoaded,
    openWorkspaceByPath,
    resetWorkspaceEphemeralState,
  };
}

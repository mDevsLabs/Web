import type { editor as MonacoEditorNS } from "monaco-editor";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
} from "react";
import { agentChangeKeyFromDiff } from "../agentChatSegments";
import {
  normalizeWorkspaceRelPath,
  workspaceRelPathsEqual,
} from "../agentFileChangesFromGit";
import { diffCreatesNewFile } from "../appDiffUtils";
import type { AgentFilePreviewState } from "../hooks/useAgentFileReview";
import type { AgentConversationFileOpenOptions } from "../hooks/useFileOperations";
import type { TFunction } from "../i18n";
import type { ShellLayoutMode } from "./shellLayoutStorage";

export type UseMainWorkspaceFilePreviewActionsParams = {
  shell: Window["maiShell"] | undefined;
  t: TFunction;
  layoutMode: ShellLayoutMode;
  setLayoutMode: Dispatch<SetStateAction<ShellLayoutMode>>;
  currentId: string | null;
  monacoEditorRef: RefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
  revertedFilesRef: RefObject<Set<string>>;
  revertedChangeKeysRef: RefObject<Set<string>>;
  agentFilePreview: AgentFilePreviewState | null;
  setAgentFilePreviewBusyPatch: Dispatch<SetStateAction<string | null>>;
  openAgentSidebarFilePreview: (
    rel: string,
    revealLine?: number,
    revealEndLine?: number,
    options?: AgentConversationFileOpenOptions
  ) => Promise<void>;
  openFileInTab: (
    rel: string,
    revealLine?: number,
    revealEndLine?: number,
    options?: AgentConversationFileOpenOptions
  ) => Promise<void>;
  dismissAgentChangedFile: (relPath: string) => void;
  markAgentConversationChangeReverted: (
    changeKey: string | null,
    relPath?: string
  ) => void;
  flashComposerAttachErr: (msg: string) => void;
  refreshGit: () => Promise<void>;
  refreshWorkspaceDiskSkills: () => void;
};

/**
 * Regroupe les actions d'ouverture de fichiers, de navigation éditeur et d'acceptation/annulation par hunk.
 */
export function useMainWorkspaceFilePreviewActions({
  shell,
  t,
  layoutMode,
  setLayoutMode,
  currentId,
  monacoEditorRef,
  revertedFilesRef,
  revertedChangeKeysRef,
  agentFilePreview,
  setAgentFilePreviewBusyPatch,
  openAgentSidebarFilePreview,
  openFileInTab,
  dismissAgentChangedFile,
  markAgentConversationChangeReverted,
  flashComposerAttachErr,
  refreshGit,
  refreshWorkspaceDiskSkills,
}: UseMainWorkspaceFilePreviewActionsParams) {
  const handleOpenWorkspaceSkillFile = useCallback(
    (rel: string) => {
      setLayoutMode("editor");
      void openFileInTab(rel);
    },
    [setLayoutMode, openFileInTab]
  );

  const handleDeleteWorkspaceSkillDisk = useCallback(
    async (skillMdRel: string): Promise<boolean> => {
      if (!shell) return false;
      try {
        const r = (await shell.invoke(
          "workspace:deleteSkillFromDisk",
          skillMdRel
        )) as { ok?: boolean };
        if (r?.ok) refreshWorkspaceDiskSkills();
        return !!r?.ok;
      } catch {
        return false;
      }
    },
    [shell, refreshWorkspaceDiskSkills]
  );

  const onAgentConversationOpenFile = useCallback(
    async (
      rel: string,
      revealLine?: number,
      revealEndLine?: number,
      options?: AgentConversationFileOpenOptions
    ) => {
      const normalizedRel = normalizeWorkspaceRelPath(rel);
      const pathReverted = normalizedRel
        ? [...revertedFilesRef.current].some((path) =>
            workspaceRelPathsEqual(path, normalizedRel)
          )
        : false;
      if (pathReverted) {
        return;
      }
      const changeKey =
        typeof options?.diff === "string" && options.diff.trim()
          ? agentChangeKeyFromDiff(options.diff)
          : "";
      if (changeKey && revertedChangeKeysRef.current.has(changeKey)) {
        return;
      }
      if (layoutMode === "agent") {
        await openAgentSidebarFilePreview(
          rel,
          revealLine,
          revealEndLine,
          options
        );
        return;
      }
      await openFileInTab(rel, revealLine, revealEndLine);
    },
    [
      layoutMode,
      openAgentSidebarFilePreview,
      openFileInTab,
      revertedFilesRef,
      revertedChangeKeysRef,
    ]
  );

  const onAcceptAgentFilePreviewHunk = useCallback(
    async (patch: string) => {
      if (!shell || !currentId || !agentFilePreview || !patch.trim()) {
        return;
      }
      setAgentFilePreviewBusyPatch(patch);
      try {
        const result = (await shell.invoke("agent:acceptFileHunk", {
          chunk: patch,
          relPath: agentFilePreview.relPath,
          threadId: currentId,
        })) as { ok?: boolean; cleared?: boolean; error?: string };
        if (!result?.ok) {
          flashComposerAttachErr(
            result?.error ?? "Unable to accept this change."
          );
          return;
        }
        if (result.cleared) {
          dismissAgentChangedFile(agentFilePreview.relPath);
        }
        await openAgentSidebarFilePreview(
          agentFilePreview.relPath,
          agentFilePreview.revealLine,
          agentFilePreview.revealEndLine
        );
      } finally {
        setAgentFilePreviewBusyPatch(null);
      }
    },
    [
      agentFilePreview,
      currentId,
      dismissAgentChangedFile,
      flashComposerAttachErr,
      openAgentSidebarFilePreview,
      setAgentFilePreviewBusyPatch,
      shell,
    ]
  );

  const onRevertAgentFilePreviewHunk = useCallback(
    async (patch: string) => {
      if (!shell || !currentId || !agentFilePreview || !patch.trim()) {
        return;
      }
      if (diffCreatesNewFile(agentFilePreview.diff)) {
        const ok = window.confirm(
          t("app.filePreviewRevertNewFileConfirm", {
            path: agentFilePreview.relPath,
          })
        );
        if (!ok) {
          return;
        }
      }
      setAgentFilePreviewBusyPatch(patch);
      try {
        const result = (await shell.invoke("agent:revertFileHunk", {
          chunk: patch,
          relPath: agentFilePreview.relPath,
          threadId: currentId,
        })) as { ok?: boolean; cleared?: boolean; error?: string };
        if (!result?.ok) {
          flashComposerAttachErr(
            result?.error ?? "Unable to revert this change."
          );
          return;
        }
        const revertedPatchKey = agentChangeKeyFromDiff(patch);
        const previewDiffKey = agentChangeKeyFromDiff(agentFilePreview.diff);
        const revertedRelPath = result.cleared
          ? agentFilePreview.relPath
          : undefined;
        markAgentConversationChangeReverted(revertedPatchKey, revertedRelPath);
        if (previewDiffKey && previewDiffKey !== revertedPatchKey) {
          markAgentConversationChangeReverted(previewDiffKey, revertedRelPath);
        }
        if (result.cleared) {
          dismissAgentChangedFile(agentFilePreview.relPath);
        }
        await refreshGit();
        await openAgentSidebarFilePreview(
          agentFilePreview.relPath,
          agentFilePreview.revealLine,
          agentFilePreview.revealEndLine
        );
      } finally {
        setAgentFilePreviewBusyPatch(null);
      }
    },
    [
      agentFilePreview,
      currentId,
      dismissAgentChangedFile,
      flashComposerAttachErr,
      markAgentConversationChangeReverted,
      openAgentSidebarFilePreview,
      refreshGit,
      setAgentFilePreviewBusyPatch,
      shell,
      t,
    ]
  );

  const onExplorerOpenFile = useCallback(
    async (
      rel: string,
      revealLine?: number,
      revealEndLine?: number,
      options?: AgentConversationFileOpenOptions
    ) => {
      if (layoutMode === "agent") {
        await openAgentSidebarFilePreview(
          rel,
          revealLine,
          revealEndLine,
          options
        );
        return;
      }
      await openFileInTab(rel, revealLine, revealEndLine, options);
    },
    [layoutMode, openAgentSidebarFilePreview, openFileInTab]
  );

  /** 勿内联箭头传入 useComposerAtMention，否则每轮 render 新引用会拖垮 handleAtKeyDown → sharedComposerProps */
  const onAtMentionFileChipPreview = useCallback(
    (relPath: string) => {
      void onExplorerOpenFile(relPath);
    },
    [onExplorerOpenFile]
  );

  const composerExplorerOpenRel = useCallback(
    (rel: string) => {
      void onExplorerOpenFile(rel);
    },
    [onExplorerOpenFile]
  );

  const goToLineInEditor = useCallback(
    (line: number) => {
      const ed = monacoEditorRef.current;
      if (!ed || !Number.isFinite(line) || line < 1) {
        return;
      }
      try {
        const model = ed.getModel();
        const lc = model?.getLineCount() ?? line;
        const ln = Math.max(1, Math.min(Math.floor(line), lc));
        ed.setPosition({ column: 1, lineNumber: ln });
        ed.revealLineInCenter(ln);
      } catch {
        /* ignore */
      }
    },
    [monacoEditorRef]
  );

  return {
    composerExplorerOpenRel,
    goToLineInEditor,
    handleDeleteWorkspaceSkillDisk,
    handleOpenWorkspaceSkillFile,
    onAcceptAgentFilePreviewHunk,
    onAgentConversationOpenFile,
    onAtMentionFileChipPreview,
    onExplorerOpenFile,
    onRevertAgentFilePreviewHunk,
  };
}

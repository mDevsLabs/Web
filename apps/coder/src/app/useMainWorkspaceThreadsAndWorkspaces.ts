import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { sameStringArray } from "../appDiffUtils";
import type { EditorTab } from "../EditorTabBar";
import type { TFunction } from "../i18n";
import type { ThreadInfo } from "../threadTypes";
import { normWorkspaceRootKey } from "../workspaceRootKey";
import {
  isAgentWorkspaceCollapsed,
  selectAgentSidebarThreadPaths,
} from "./agentSidebarWorkspaceList";
import type { ShellLayoutMode } from "./shellLayoutStorage";

function workspacePathDisplayName(full: string): string {
  const norm = full.replace(/\\/g, "/");
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? full;
}

function workspacePathParent(full: string): string {
  const norm = full.replace(/\\/g, "/");
  const i = norm.lastIndexOf("/");
  if (i <= 0) {
    return "";
  }
  return norm.slice(0, i);
}

export type UseMainWorkspaceThreadsAndWorkspacesParams = {
  shell: Window["maiShell"] | undefined;
  t: TFunction;
  workspace: string | null;
  folderRecents: string[];
  hiddenAgentWorkspacePaths: string[];
  collapsedAgentWorkspacePaths: string[];
  workspaceAliases: Record<string, string>;
  openTabs: EditorTab[];
  threads: ThreadInfo[];
  threadSearch: string;
  layoutMode: ShellLayoutMode;
  sidebarThreadsByPathKey: Record<string, ThreadInfo[]>;
  getCachedThreadsForWorkspace: (path: string) => ThreadInfo[] | null | undefined;
  refreshAgentSidebarThreads: (paths: string[]) => Promise<void>;
};

/**
 * Calcule les listes dérivées de fils (aujourd'hui, archivés, chrono) et des espaces de travail de la barre latérale Agent.
 */
export function useMainWorkspaceThreadsAndWorkspaces({
  shell,
  t,
  workspace,
  folderRecents,
  hiddenAgentWorkspacePaths,
  collapsedAgentWorkspacePaths,
  workspaceAliases,
  openTabs,
  threads,
  threadSearch,
  layoutMode,
  sidebarThreadsByPathKey,
  getCachedThreadsForWorkspace,
  refreshAgentSidebarThreads,
}: UseMainWorkspaceThreadsAndWorkspacesParams) {
  const [agentWorkspaceOrder, setAgentWorkspaceOrder] = useState<string[]>([]);

  const workspaceBasename = useMemo(() => {
    if (!workspace) {
      return t("app.noWorkspace");
    }
    const norm = workspace.replace(/\\/g, "/");
    const parts = norm.split("/").filter(Boolean);
    return parts[parts.length - 1] ?? workspace;
  }, [workspace, t]);

  const quickOpenRecentFiles = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = openTabs.length - 1; i >= 0; i--) {
      const p = openTabs[i]?.filePath;
      if (p && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
    return out;
  }, [openTabs]);

  const visibleThreads = useMemo(
    () => threads.filter((thread) => thread.hasUserMessages),
    [threads]
  );

  const { todayThreads, archivedThreads } = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    const list = q
      ? visibleThreads.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            (item.subtitleFallback ?? "").toLowerCase().includes(q)
        )
      : visibleThreads;
    const today: ThreadInfo[] = [];
    const archived: ThreadInfo[] = [];
    for (const item of list) {
      if (item.isToday) {
        today.push(item);
      } else {
        archived.push(item);
      }
    }
    return { archivedThreads: archived, todayThreads: today };
  }, [visibleThreads, threadSearch]);

  const threadsChrono = useMemo(
    () =>
      [...visibleThreads].sort(
        (a, b) =>
          b.updatedAt - a.updatedAt ||
          (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
          a.title.localeCompare(b.title)
      ),
    [visibleThreads]
  );

  const agentSidebarWorkspaceCandidates = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const path of folderRecents) {
      if (!path || seen.has(path)) {
        continue;
      }
      seen.add(path);
      ordered.push(path);
    }
    if (workspace && !seen.has(workspace)) {
      ordered.push(workspace);
    }
    return ordered;
  }, [folderRecents, workspace]);

  // useLayoutEffect：commit 后同步执行，避免 useEffect 异步触发导致在两个 paint 帧间
  // 出现额外的 agentSidebarWorkspaces 无效渲染。
  useLayoutEffect(() => {
    setAgentWorkspaceOrder((prev) => {
      const candidateSet = new Set(agentSidebarWorkspaceCandidates);
      const next = prev.filter((path) => candidateSet.has(path));
      for (const path of agentSidebarWorkspaceCandidates) {
        if (!next.includes(path)) {
          next.push(path);
        }
      }
      return sameStringArray(prev, next) ? prev : next;
    });
  }, [agentSidebarWorkspaceCandidates]);

  const agentSidebarThreadPaths = useMemo(
    () =>
      selectAgentSidebarThreadPaths({
        currentWorkspace: workspace,
        hiddenPaths: hiddenAgentWorkspacePaths,
        orderedPaths: agentWorkspaceOrder,
      }),
    [agentWorkspaceOrder, hiddenAgentWorkspacePaths, workspace]
  );

  const agentSidebarThreadFetchPaths = agentSidebarThreadPaths;

  useEffect(() => {
    if (!shell) {
      return;
    }
    if (layoutMode !== "agent") {
      void refreshAgentSidebarThreads([]);
      return;
    }
    void refreshAgentSidebarThreads(agentSidebarThreadFetchPaths);
  }, [
    shell,
    layoutMode,
    agentSidebarThreadFetchPaths,
    refreshAgentSidebarThreads,
  ]);

  const agentSidebarWorkspaces = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return agentSidebarThreadPaths.map((path) => {
      const pathKey = normWorkspaceRootKey(path);
      const sidebarRows =
        sidebarThreadsByPathKey[pathKey] ??
        getCachedThreadsForWorkspace(path) ??
        [];
      const currentRows =
        workspace && pathKey === normWorkspaceRootKey(workspace)
          ? threads
          : null;
      const rowsSource =
        currentRows && currentRows.some((thread) => thread.hasUserMessages)
          ? currentRows
          : sidebarRows;
      const visible = rowsSource.filter((thread) => thread.hasUserMessages);
      const list = q
        ? visible.filter(
            (item) =>
              item.title.toLowerCase().includes(q) ||
              (item.subtitleFallback ?? "").toLowerCase().includes(q)
          )
        : visible;
      const today: ThreadInfo[] = [];
      const archived: ThreadInfo[] = [];
      for (const item of list) {
        if (item.isToday) {
          today.push(item);
        } else {
          archived.push(item);
        }
      }
      return {
        archivedThreads: archived,
        isCollapsed: isAgentWorkspaceCollapsed(
          path,
          collapsedAgentWorkspacePaths
        ),
        isCurrent:
          !!workspace &&
          normWorkspaceRootKey(path) === normWorkspaceRootKey(workspace),
        name: workspaceAliases[path]?.trim() || workspacePathDisplayName(path),
        parent: workspacePathParent(path),
        path,
        threadCount: list.length,
        todayThreads: today,
      };
    });
  }, [
    agentSidebarThreadPaths,
    workspace,
    threads,
    sidebarThreadsByPathKey,
    getCachedThreadsForWorkspace,
    threadSearch,
    workspaceAliases,
    collapsedAgentWorkspacePaths,
  ]);

  return {
    agentSidebarWorkspaces,
    archivedThreads,
    quickOpenRecentFiles,
    threadsChrono,
    todayThreads,
    workspaceBasename,
  };
}

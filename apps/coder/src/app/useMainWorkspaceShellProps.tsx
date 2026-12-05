import {
  type ComponentProps,
  type Dispatch,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  Suspense,
  useMemo,
} from "react";
import type { AgentChatPanelProps } from "../AgentChatPanel";
import type { AgentLeftSidebarProps } from "../AgentLeftSidebar";
import type { AgentRightSidebar } from "../AgentRightSidebar";
import { ChatMarkdown } from "../ChatMarkdown";
import type { ComposerMode } from "../ComposerPlusMenu";
import { DevProfiler } from "../devProfiler";
import type { EditorMainPanelProps } from "../EditorMainPanel";
import type { AppLocale, TFunction } from "../i18n";
import type { ParsedPlan } from "../planParser";
import type { SettingsNavId, SettingsPageProps } from "../SettingsPage";
import type { ThreadInfo } from "../threadTypes";
import { AgentAgentCenterColumn } from "./AgentAgentCenterColumn";
import type {
  ShellCenterRightGroupProps,
  ShellLeftRailGroupProps,
} from "./ShellWorkspaceColumns";
import type { ShellLayoutMode } from "./shellLayoutStorage";
import type { WorkspaceLauncherTool } from "./workspaceLaunchers";

const EditorMainPanel = lazy(() =>
  import("../EditorMainPanel").then((m) => ({ default: m.EditorMainPanel }))
);

export type UseMainWorkspaceShellPropsParams = {
  shell: Window["maiShell"] | undefined;
  t: TFunction;
  layoutMode: ShellLayoutMode;
  leftSidebarOpen: boolean;
  workspace: string | null;
  workspaceBasename: string;
  ipcOk: string;
  hasConversation: boolean;
  awaitingReply: boolean;
  composerMode: ComposerMode;
  setComposerModePersist: (mode: ComposerMode) => void;
  currentThreadTitle: string;
  agentRightSidebarOpen: boolean;
  agentRightSidebarView: "git" | "plan" | "file" | "team" | "browser" | "agents";
  hasAgentPlanSidebarContent: boolean;
  openAgentRightSidebarView: (
    view: "git" | "plan" | "file" | "team" | "browser" | "agents"
  ) => void;
  toggleAgentRightSidebarView: (
    view: "git" | "plan" | "file" | "team" | "browser" | "agents"
  ) => void;
  agentPlanEffectivePlan: ParsedPlan | null;
  agentPlanBuildModelId: string;
  onPlanBuild: (modelId: string) => void;
  agentPlanGoalMarkdown: string;
  agentPlanGoalSummary: string;
  onRefreshDiskSkills: () => void;
  editorLeftSidebarProps: ShellLeftRailGroupProps["editorLeftSidebarProps"];
  agentLeftSidebarProps: AgentLeftSidebarProps;
  agentChatPanelProps: Omit<AgentChatPanelProps, "layout">;
  agentRightSidebarProps: ComponentProps<typeof AgentRightSidebar>;
  editorMainPanelProps: EditorMainPanelProps;
  beginResizeLeft: (e: React.MouseEvent) => void;
  beginResizeRight: (e: React.MouseEvent) => void;
  resetRailWidths: () => void;
  launchWorkspaceWithTool: (tool: WorkspaceLauncherTool) => Promise<void>;
  revealWorkspaceInOs: (path: string) => Promise<void>;
  onPlanNewIdea: (e: KeyboardEvent) => void;
  threadsChrono: ThreadInfo[];
  currentId: string | null;
  onSelectThread: (
    id: string,
    threadListWorkspace?: string | null
  ) => void | Promise<void>;
  confirmDeleteId: string | null;
  onDeleteThread: (
    e: React.MouseEvent,
    id: string,
    threadListWorkspace?: string | null
  ) => void | Promise<void>;
  editorThreadHistoryOpen: boolean;
  setEditorThreadHistoryOpen: Dispatch<SetStateAction<boolean>>;
  editorChatMoreOpen: boolean;
  setEditorChatMoreOpen: Dispatch<SetStateAction<boolean>>;
  editorHistoryMenuRef: RefObject<HTMLDivElement | null>;
  editorMoreMenuRef: RefObject<HTMLDivElement | null>;
  threadSearch: string;
  setThreadSearch: Dispatch<SetStateAction<string>>;
  todayThreads: ThreadInfo[];
  archivedThreads: ThreadInfo[];
  renderThreadItem: (
    th: ThreadInfo,
    threadListWorkspace?: string | null
  ) => ReactNode;
  onNewThread: () => void | Promise<void>;
  setWorkspaceToolsOpen: Dispatch<SetStateAction<boolean>>;
  handleCloseEditorChatMore: () => void;
  handleOpenSettingsGeneral: () => void;
  onAbort: () => Promise<void>;
  composerExplorerOpenRel: (rel: string) => void;
  composerInvokeNewThread: () => void;
  composerInvokeSend: () => void;
  // settings props
  settingsInitialNav: SettingsNavId;
  closeSettingsPage: () => void;
  maiAccount: SettingsPageProps["maiAccount"];
  openMaiAccountModal: () => void;
  defaultModel: string;
  modelProviders: SettingsPageProps["modelProviders"];
  modelEntries: SettingsPageProps["modelEntries"];
  providerIdentity: SettingsPageProps["providerIdentity"];
  onChangeModelProviders: SettingsPageProps["onChangeModelProviders"];
  onChangeModelEntries: SettingsPageProps["onChangeModelEntries"];
  setProviderIdentity: SettingsPageProps["onChangeProviderIdentity"];
  onPickDefaultModel: (id: string) => void | Promise<void>;
  mergedAgentCustomization: SettingsPageProps["agentCustomization"];
  onChangeMergedAgentCustomization: SettingsPageProps["onChangeAgentCustomization"];
  teamSettings: SettingsPageProps["teamSettings"];
  setTeamSettings: SettingsPageProps["onChangeTeamSettings"];
  botIntegrations: SettingsPageProps["botIntegrations"];
  onChangeBotIntegrations: SettingsPageProps["onChangeBotIntegrations"];
  editorSettings: SettingsPageProps["editorSettings"];
  setEditorSettings: SettingsPageProps["onChangeEditorSettings"];
  onPersistLanguage: (loc: AppLocale) => void | Promise<void>;
  mcpServers: SettingsPageProps["mcpServers"];
  setMcpServers: Dispatch<SetStateAction<SettingsPageProps["mcpServers"]>>;
  mcpStatuses: SettingsPageProps["mcpStatuses"];
  onRefreshMcpStatuses: SettingsPageProps["onRefreshMcpStatuses"];
  onStartMcpServer: SettingsPageProps["onStartMcpServer"];
  onStopMcpServer: SettingsPageProps["onStopMcpServer"];
  onRestartMcpServer: SettingsPageProps["onRestartMcpServer"];
  startSkillCreatorFlow: () => void;
  handleOpenWorkspaceSkillFile: (rel: string) => void;
  handleDeleteWorkspaceSkillDisk: (skillMdRel: string) => Promise<boolean>;
  colorMode: SettingsPageProps["colorMode"];
  onChangeColorMode: (
    m: SettingsPageProps["colorMode"],
    origin?: import("../colorMode").ThemeTransitionOrigin
  ) => void | Promise<void>;
  effectiveScheme: "light" | "dark";
  appearanceSettings: SettingsPageProps["appearanceSettings"];
  setAppearanceSettings: SettingsPageProps["onChangeAppearanceSettings"];
  showTransientToast: SettingsPageProps["showTransientToast"];
};

/**
 * Construit le résumé Plan, le panneau central lazy-loadé, les groupes de colonnes et les props Réglages/MCP.
 */
export function useMainWorkspaceShellProps(p: UseMainWorkspaceShellPropsParams) {
  const {
    shell,
    t,
    layoutMode,
    leftSidebarOpen,
    workspace,
    workspaceBasename,
    hasConversation,
    currentThreadTitle,
    agentRightSidebarOpen,
    agentRightSidebarView,
    hasAgentPlanSidebarContent,
    toggleAgentRightSidebarView,
    editorLeftSidebarProps,
    agentLeftSidebarProps,
    agentChatPanelProps,
    agentRightSidebarProps,
    editorMainPanelProps,
    beginResizeLeft,
    beginResizeRight,
    resetRailWidths,
    launchWorkspaceWithTool,
    revealWorkspaceInOs,
    onPlanNewIdea,
    threadsChrono,
    currentId,
    onSelectThread,
    confirmDeleteId,
    onDeleteThread,
    editorThreadHistoryOpen,
    setEditorThreadHistoryOpen,
    editorChatMoreOpen,
    setEditorChatMoreOpen,
    editorHistoryMenuRef,
    editorMoreMenuRef,
    threadSearch,
    setThreadSearch,
    todayThreads,
    archivedThreads,
    renderThreadItem,
    setComposerModePersist,
    onNewThread,
    setWorkspaceToolsOpen,
    handleCloseEditorChatMore,
    handleOpenSettingsGeneral,
    onAbort,
    composerExplorerOpenRel,
    composerInvokeNewThread,
    composerInvokeSend,
    settingsInitialNav,
    closeSettingsPage,
    maiAccount,
    openMaiAccountModal,
    defaultModel,
    modelProviders,
    modelEntries,
    providerIdentity,
    onChangeModelProviders,
    onChangeModelEntries,
    setProviderIdentity,
    onPickDefaultModel,
    mergedAgentCustomization,
    onChangeMergedAgentCustomization,
    teamSettings,
    setTeamSettings,
    botIntegrations,
    onChangeBotIntegrations,
    editorSettings,
    setEditorSettings,
    onPersistLanguage,
    mcpServers,
    setMcpServers,
    mcpStatuses,
    onRefreshMcpStatuses,
    onStartMcpServer,
    onStopMcpServer,
    onRestartMcpServer,
    startSkillCreatorFlow,
    handleOpenWorkspaceSkillFile,
    handleDeleteWorkspaceSkillDisk,
    colorMode,
    onChangeColorMode,
    effectiveScheme,
    appearanceSettings,
    setAppearanceSettings,
    showTransientToast,
  } = p;

  const shellWorkspaceCenterMain = useMemo(() => {
    if (layoutMode === "agent") {
      return (
        <AgentAgentCenterColumn
          agentRightSidebarOpen={agentRightSidebarOpen}
          agentRightSidebarView={agentRightSidebarView}
          chatPanelProps={agentChatPanelProps}
          currentThreadTitle={currentThreadTitle}
          hasAgentPlanSidebarContent={hasAgentPlanSidebarContent}
          hasConversation={hasConversation}
          onLaunchWorkspaceWithTool={(tool) => {
            void launchWorkspaceWithTool(tool);
          }}
          onOpenBrowserWindow={() => {
            void shell?.invoke("browser:openWindow").catch(() => {
              /* ignore */
            });
          }}
          onOpenWorkspaceFolder={revealWorkspaceInOs}
          onPlanNewIdea={onPlanNewIdea}
          t={t}
          toggleAgentRightSidebarView={toggleAgentRightSidebarView}
          workspace={workspace}
          workspaceBasename={workspaceBasename}
        />
      );
    }
    return (
      <Suspense
        fallback={
          <main
            aria-busy="true"
            aria-label={t("app.editorWorkspaceMainAria")}
            className="ref-center ref-center--editor-workspace ref-center--editor-shell"
          >
            <div className="ref-editor-center-split" />
          </main>
        }
      >
        <DevProfiler id="EditorMainPanel">
          <EditorMainPanel {...editorMainPanelProps} />
        </DevProfiler>
      </Suspense>
    );
  }, [
    layoutMode,
    t,
    hasConversation,
    currentThreadTitle,
    workspace,
    workspaceBasename,
    onPlanNewIdea,
    revealWorkspaceInOs,
    hasAgentPlanSidebarContent,
    agentRightSidebarOpen,
    agentRightSidebarView,
    toggleAgentRightSidebarView,
    shell,
    launchWorkspaceWithTool,
    agentChatPanelProps,
    editorMainPanelProps,
  ]);

  const shellLeftRailGroupProps = useMemo(
    (): ShellLeftRailGroupProps => ({
      agentLeftSidebarProps,
      beginResizeLeft,
      editorLeftSidebarProps,
      layoutMode,
      leftSidebarOpen,
      resetRailWidths,
      t,
    }),
    [
      layoutMode,
      leftSidebarOpen,
      t,
      beginResizeLeft,
      resetRailWidths,
      agentLeftSidebarProps,
      editorLeftSidebarProps,
    ]
  );

  const shellCenterRightGroupProps = useMemo(
    (): ShellCenterRightGroupProps => ({
      agentChatPanelProps,
      agentRightSidebarOpen,
      agentRightSidebarProps,
      archivedThreads,
      beginResizeRight,
      centerMain: shellWorkspaceCenterMain,
      confirmDeleteId,
      currentId,
      editorChatMoreOpen,
      editorHistoryMenuRef,
      editorMoreMenuRef,
      editorThreadHistoryOpen,
      handleCloseEditorChatMore,
      handleOpenSettingsGeneral,
      hasConversation,
      layoutMode,
      onDeleteThread,
      onNewThread,
      onPlanNewIdea,
      onSelectThread,
      renderThreadItem,
      resetRailWidths,
      setComposerModePersist,
      setEditorChatMoreOpen,
      setEditorThreadHistoryOpen,
      setThreadSearch,
      setWorkspaceToolsOpen,
      t,
      threadSearch,
      threadsChrono,
      todayThreads,
    }),
    [
      layoutMode,
      agentRightSidebarOpen,
      t,
      shellWorkspaceCenterMain,
      hasConversation,
      onPlanNewIdea,
      agentChatPanelProps,
      agentRightSidebarProps,
      beginResizeRight,
      resetRailWidths,
      threadsChrono,
      currentId,
      onSelectThread,
      confirmDeleteId,
      onDeleteThread,
      editorThreadHistoryOpen,
      setEditorThreadHistoryOpen,
      editorChatMoreOpen,
      setEditorChatMoreOpen,
      editorHistoryMenuRef,
      editorMoreMenuRef,
      threadSearch,
      setThreadSearch,
      todayThreads,
      archivedThreads,
      renderThreadItem,
      setComposerModePersist,
      onNewThread,
      setWorkspaceToolsOpen,
      handleCloseEditorChatMore,
      handleOpenSettingsGeneral,
    ]
  );

  const composerActions = useMemo(
    () => ({
      onAbort,
      onExplorerOpenFile: composerExplorerOpenRel,
      onNewThread: composerInvokeNewThread,
      onSend: composerInvokeSend,
    }),
    [
      composerInvokeSend,
      onAbort,
      composerInvokeNewThread,
      composerExplorerOpenRel,
    ]
  );

  const shellSettingsPageProps = useMemo(
    (): SettingsPageProps => ({
      agentCustomization: mergedAgentCustomization,
      appearanceSettings,
      botIntegrations,
      colorMode,
      defaultModel,
      editorSettings,
      effectiveColorScheme: effectiveScheme,
      initialNav: settingsInitialNav,
      maiAccount,
      mcpServers,
      mcpStatuses,
      modelEntries,
      modelProviders,
      onChangeAgentCustomization: onChangeMergedAgentCustomization,
      onChangeAppearanceSettings: setAppearanceSettings,
      onChangeBotIntegrations,
      onChangeColorMode: (m, origin) => void onChangeColorMode(m, origin),
      onChangeEditorSettings: setEditorSettings,
      onChangeMcpServers: setMcpServers,
      onChangeModelEntries,
      onChangeModelProviders,
      onChangeProviderIdentity: setProviderIdentity,
      onChangeTeamSettings: setTeamSettings,
      onClose: () => void closeSettingsPage(),
      onDeleteWorkspaceSkillDisk: handleDeleteWorkspaceSkillDisk,
      onOpenMaiAccount: openMaiAccountModal,
      onOpenSkillCreator: startSkillCreatorFlow,
      onOpenWorkspaceSkillFile: handleOpenWorkspaceSkillFile,
      onPersistLanguage: (loc) => void onPersistLanguage(loc),
      onPickDefaultModel: (id) => void onPickDefaultModel(id),
      onRefreshDiskSkills: p.onRefreshDiskSkills,
      onRefreshMcpStatuses,
      onRestartMcpServer,
      onStartMcpServer,
      onStopMcpServer,
      providerIdentity,
      shell: shell ?? null,
      showTransientToast,
      teamSettings,
      workspaceOpen: !!workspace,
    }),
    [
      settingsInitialNav,
      closeSettingsPage,
      maiAccount,
      openMaiAccountModal,
      defaultModel,
      modelProviders,
      modelEntries,
      providerIdentity,
      onChangeModelProviders,
      onChangeModelEntries,
      setProviderIdentity,
      onPickDefaultModel,
      mergedAgentCustomization,
      onChangeMergedAgentCustomization,
      teamSettings,
      setTeamSettings,
      botIntegrations,
      onChangeBotIntegrations,
      editorSettings,
      setEditorSettings,
      onPersistLanguage,
      mcpServers,
      setMcpServers,
      mcpStatuses,
      onRefreshMcpStatuses,
      onStartMcpServer,
      onStopMcpServer,
      onRestartMcpServer,
      shell,
      workspace,
      startSkillCreatorFlow,
      handleOpenWorkspaceSkillFile,
      handleDeleteWorkspaceSkillDisk,
      colorMode,
      onChangeColorMode,
      effectiveScheme,
      appearanceSettings,
      setAppearanceSettings,
      showTransientToast,
      p.onRefreshDiskSkills,
    ]
  );

  const composerPlusMcpServers = useMemo(() => {
    const statusById = new Map(
      mcpStatuses.map((status) => [status.id, status])
    );
    return mcpServers.map((server) => {
      const status = statusById.get(server.id);
      return {
        enabled: server.enabled,
        error: status?.error,
        id: server.id,
        name: server.name,
        status: status?.status ?? (server.enabled ? "not_started" : "disabled"),
        toolsCount: status?.tools.length ?? 0,
        transport: server.transport,
      };
    });
  }, [mcpServers, mcpStatuses]);

  return {
    composerActions,
    composerPlusMcpServers,
    shellCenterRightGroupProps,
    shellLeftRailGroupProps,
    shellSettingsPageProps,
  };
}

export function buildAgentPlanSummaryCard({
  awaitingReply,
  agentPlanEffectivePlan,
  composerMode,
  t,
  openAgentRightSidebarView,
  agentPlanBuildModelId,
  modelPickerItemsLength,
  onPlanBuild,
  agentPlanGoalMarkdown,
  agentPlanGoalSummary,
}: {
  awaitingReply: boolean;
  agentPlanEffectivePlan: ParsedPlan | null;
  composerMode: ComposerMode;
  t: TFunction;
  openAgentRightSidebarView: (
    view: "git" | "plan" | "file" | "team" | "browser" | "agents"
  ) => void;
  agentPlanBuildModelId: string;
  modelPickerItemsLength: number;
  onPlanBuild: (modelId: string) => void;
  agentPlanGoalMarkdown: string;
  agentPlanGoalSummary: string;
}): ReactNode {
  if (awaitingReply || !agentPlanEffectivePlan || composerMode !== "plan") {
    return null;
  }
  return (
    <section
      aria-label={t("plan.review.label")}
      className="ref-plan-brief-card"
    >
      <div className="ref-plan-brief-head">
        <div className="ref-plan-brief-title-stack">
          <span className="ref-plan-brief-kicker">
            {t("plan.review.label")}
          </span>
          <strong className="ref-plan-brief-title">
            {agentPlanEffectivePlan.name}
          </strong>
        </div>
        <div className="ref-plan-brief-actions">
          <button
            className="ref-plan-brief-review-btn"
            onClick={() => openAgentRightSidebarView("plan")}
            type="button"
          >
            {t("plan.review.reviewButton")}
          </button>
          <button
            className="ref-agent-plan-build-btn ref-agent-plan-build-btn--summary"
            disabled={
              awaitingReply ||
              !agentPlanEffectivePlan ||
              !agentPlanBuildModelId.trim() ||
              modelPickerItemsLength === 0
            }
            onClick={() => onPlanBuild(agentPlanBuildModelId)}
            type="button"
          >
            {t("plan.review.build")}
          </button>
        </div>
      </div>
      <div className="ref-plan-brief-goal">
        <span className="ref-plan-brief-item-label">
          {t("plan.review.goal")}
        </span>
        <div className="ref-plan-brief-goal-markdown">
          <ChatMarkdown
            content={
              agentPlanGoalMarkdown ||
              agentPlanGoalSummary ||
              agentPlanEffectivePlan.overview ||
              t("plan.review.summaryEmpty")
            }
          />
        </div>
      </div>
    </section>
  );
}

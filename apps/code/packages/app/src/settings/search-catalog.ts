import type { useLanguage } from "@/runtime/i18n/language"
import type { SettingsProjectTab, SettingsRootTab, SettingsServerTab } from "./surface"

type Label = Parameters<ReturnType<typeof useLanguage>["t"]>[0]

// Metadata only: search must not mount settings pages or fetch their catalogs.
type Entry<Tab> = {
  tab: Tab
  label: Label
  target?: string
  keywords?: string
  description?: Label
  section?: Label
  subtab?: "mcps" | "plugins" | "skills" | "lsps"
  available?: "desktop" | "linux" | "browser" | "classic-questions" | "model-roles" | "no-model-roles"
}

export const clientSettings: Entry<SettingsRootTab>[] = [
  { tab: "general", label: "settings.tab.preferences" },
  {
    tab: "general",
    label: "settings.helpFeedback",
    target: "settings-help-feedback",
    keywords: "assistance support aide signaler bug retour avis",
  },
  { tab: "appearance", label: "settings.general.section.appearance" },
  { tab: "notifications", label: "settings.tab.notifications" },
  { tab: "shortcuts", label: "settings.shortcuts.title", keywords: "raccourci clavier touche keybind keyboard hotkey" },
  { tab: "about", label: "settings.tab.about", keywords: "version licence crédits à propos license credits" },
  {
    tab: "general",
    label: "settings.general.row.interfaceMode.title",
    target: "settings-tab-layout",
    keywords: "top side tabs inbox sidebar mode layout vertical horizontal focus pro",
  },
  {
    tab: "general",
    label: "settings.general.row.sharedSidePanel.title",
    description: "settings.general.row.sharedSidePanel.description",
    target: "settings-shared-side-panel",
    section: "settings.general.section.general",
    keywords: "right side panel review sidebar persist keep open sessions switch",
  },
  {
    tab: "general",
    label: "settings.workspaces.default.title",
    target: "settings-workspace-destination",
    description: "settings.workspaces.default.description",
    keywords: "espace travail environnement worktree workspace default destination",
  },
  {
    tab: "general",
    label: "command.permissions.autoaccept.enable",
    target: "settings-auto-accept-permissions",
    description: "settings.permissions.autoAccept.default.description",
    keywords: "permissions approve allow auto accept default",
  },
  {
    tab: "general",
    label: "settings.general.row.followUpBehavior.title",
    target: "settings-follow-up-behavior",
    keywords: "comportement relances file attente orienter queue steer follow up behavior",
  },
  {
    tab: "general",
    label: "settings.general.row.questionSubmitKey.title",
    target: "settings-question-submit-key",
    keywords: "question answer enter shift submit send keyboard newline multiline custom",
    available: "classic-questions",
  },
  {
    tab: "general",
    label: "settings.general.row.pinchZoom.title",
    target: "settings-pinch-zoom",
    available: "desktop",
  },
  {
    tab: "general",
    label: "settings.general.row.spellcheck.title",
    target: "settings-spellcheck",
    keywords: "spelling spell check dictionary",
    available: "desktop",
  },
  {
    tab: "general",
    label: "settings.general.row.smoothScrolling.title",
    target: "settings-smooth-scrolling",
    keywords: "scroll wheel mouse animation smooth",
    available: "linux",
  },
  {
    tab: "general",
    label: "settings.general.row.keepServiceRunning.title",
    target: "settings-keep-service-running",
    keywords: "background service server quit exit close tray stop",
    available: "desktop",
  },
  {
    tab: "general",
    label: "settings.timeline.detail",
    target: "settings-timeline-detail",
    section: "settings.timeline.title",
    keywords: "thinking reasoning tools timeline summary detailed",
  },
  {
    tab: "general",
    label: "settings.timeline.row.backgroundActivity.title",
    description: "settings.timeline.row.backgroundActivity.description",
    target: "settings-background-activity",
    section: "settings.timeline.title",
    keywords: "capsule panel subagent shell background activity position alignment hidden left center right",
  },
  {
    tab: "general",
    label: "settings.timeline.row.width.title",
    description: "settings.timeline.row.width.description",
    target: "settings-timeline-width",
    section: "settings.timeline.title",
    keywords: "column line length measure narrow focused comfortable wide readability",
  },
  {
    tab: "general",
    label: "settings.timeline.row.foldUserMessages.title",
    description: "settings.timeline.row.foldUserMessages.description",
    target: "settings-fold-user-messages",
    section: "settings.timeline.title",
    keywords: "fold collapse long messages prompts read more",
  },
  {
    tab: "general",
    label: "settings.timeline.row.turnDiffs.title",
    description: "settings.timeline.row.turnDiffs.description",
    target: "settings-show-turn-diffs",
    section: "settings.timeline.title",
  },
  {
    tab: "general",
    label: "settings.general.row.showCustomAgents.title",
    target: "settings-show-custom-agents",
    section: "settings.general.section.general",
  },
  // Matches newNavigationAvailable in settings/model.tsx (local and dev builds, and any dev server); that module is
  // too heavy to import here.
  ...(import.meta.env?.VITE_MAI_CODE_CHANNEL === "local" ||
  import.meta.env?.VITE_MAI_CODE_CHANNEL === "dev" ||
  import.meta.env?.DEV
    ? [
        // New navigation's Sidebar section in General, rendered while the experiment is on.
        {
          tab: "general",
          label: "navigation.page.title",
          target: "settings-navigation-mode",
          description: "navigation.page.description",
          keywords: "new navigation sidebar sessions tabs",
        } satisfies Entry<SettingsRootTab>,
        {
          tab: "general",
          label: "navigation.setting.mode.title",
          target: "settings-navigation-mode",
          description: "navigation.setting.mode.description",
          section: "navigation.page.title",
          keywords: "tabs sessions list sidebar layout",
        } satisfies Entry<SettingsRootTab>,
        {
          tab: "general",
          label: "navigation.setting.tabPosition.title",
          target: "settings-navigation-tab-position",
          description: "navigation.setting.tabPosition.description",
          section: "navigation.page.title",
          keywords: "top side tabs vertical horizontal",
        } satisfies Entry<SettingsRootTab>,
        {
          tab: "general",
          label: "navigation.setting.groupBy.title",
          target: "settings-navigation-group-by",
          description: "navigation.setting.groupBy.description",
          section: "navigation.page.title",
          keywords: "group status project server manual sessions",
        } satisfies Entry<SettingsRootTab>,
        {
          tab: "general",
          label: "navigation.setting.rowDetails.title",
          target: "settings-navigation-row-details",
          description: "navigation.setting.rowDetails.description",
          section: "navigation.page.title",
          keywords: "compact detailed rows branch server project",
        } satisfies Entry<SettingsRootTab>,
      ]
    : []),
  {
    tab: "appearance",
    label: "settings.general.row.colorScheme.title",
    target: "settings-color-scheme",
    keywords: "mode sombre mode clair thème système dark mode light mode system",
  },
  { tab: "appearance", label: "settings.general.row.theme.title", target: "settings-theme" },
  {
    tab: "appearance",
    label: "settings.general.row.uiFont.title",
    target: "settings-ui-font",
    keywords: "police interface typographie typeface",
  },
  {
    tab: "appearance",
    label: "settings.general.row.font.title",
    target: "settings-code-font",
    keywords: "police code typographie typeface",
  },
  {
    tab: "appearance",
    label: "settings.general.row.terminalFont.title",
    target: "settings-terminal-font",
    keywords: "police terminal typographie typeface",
  },
  {
    tab: "appearance",
    label: "settings.appearance.row.zoom.title",
    target: "settings-zoom",
    keywords: "scale size text font larger bigger accessibility",
    available: "desktop",
  },
  {
    tab: "appearance",
    label: "settings.appearance.row.reduceMotion.title",
    target: "settings-reduce-motion",
    keywords: "animation accessibility",
  },
  {
    tab: "notifications",
    label: "settings.general.notifications.agent.title",
    target: "settings-notifications-agent",
    section: "settings.general.section.notifications",
    description: "settings.general.notifications.agent.description",
    keywords: "desktop notifications agent",
  },
  {
    tab: "notifications",
    label: "settings.general.notifications.permissions.title",
    target: "settings-notifications-permissions",
    section: "settings.general.section.notifications",
    description: "settings.general.notifications.permissions.description",
    keywords: "desktop notifications permissions",
  },
  {
    tab: "notifications",
    label: "settings.general.notifications.questions.title",
    target: "settings-notifications-questions",
    section: "settings.general.section.notifications",
    description: "settings.general.notifications.questions.description",
    keywords: "desktop notifications questions mcp elicitation input",
  },
  {
    tab: "notifications",
    label: "settings.general.notifications.errors.title",
    target: "settings-notifications-errors",
    section: "settings.general.section.notifications",
    description: "settings.general.notifications.errors.description",
    keywords: "desktop notifications errors",
  },
  {
    tab: "notifications",
    label: "settings.general.sounds.agent.title",
    target: "settings-sounds-agent",
    section: "settings.general.section.sounds",
    description: "settings.general.sounds.agent.description",
    keywords: "sound audio agent",
  },
  {
    tab: "notifications",
    label: "settings.general.sounds.permissions.title",
    target: "settings-sounds-permissions",
    section: "settings.general.section.sounds",
    description: "settings.general.sounds.permissions.description",
    keywords: "sound audio permissions",
  },
  {
    tab: "notifications",
    label: "settings.general.sounds.questions.title",
    target: "settings-sounds-questions",
    section: "settings.general.section.sounds",
    description: "settings.general.sounds.questions.description",
    keywords: "sound audio questions mcp elicitation input",
  },
  {
    tab: "notifications",
    label: "settings.general.sounds.errors.title",
    target: "settings-sounds-errors",
    section: "settings.general.section.sounds",
    description: "settings.general.sounds.errors.description",
    keywords: "sound audio errors",
  },
  {
    tab: "notifications",
    label: "settings.general.sounds.interface.title",
    target: "settings-sounds-interface",
    section: "settings.general.section.sounds",
    description: "settings.general.sounds.interface.description",
    keywords: "sound audio interface effects wordmark logo",
  },
]

// Pages showing the selected server, and rows of its card on the Servers page.
export const serverSettings: Entry<SettingsServerTab | "servers">[] = [
  { tab: "projects", label: "settings.tab.projects" },
  { tab: "workspaces", label: "settings.tab.workspaces", keywords: "workspaces disk usage cleanup delete" },
  { tab: "providers", label: "settings.providers.title", keywords: "connect api key credentials" },
  {
    tab: "models",
    label: "settings.models.title",
    keywords: "modèles models sélecteur visibilité model picker visibility",
  },
  {
    tab: "models",
    label: "settings.models.titleModel.title",
    target: "settings-title-model",
    description: "settings.models.titleModel.description",
    keywords: "title name thread regenerate ai model automatic small",
    available: "no-model-roles",
  },
  {
    tab: "roles",
    label: "settings.roles.title",
    keywords: "subagents agents general explore title model",
    available: "model-roles",
  },
  {
    tab: "roles",
    label: "settings.roles.subagent.general.title",
    target: "settings-subagent-model-general",
    section: "settings.roles.section.subagents",
    description: "settings.roles.subagent.general.description",
    keywords: "subagent general agent model override default session",
    available: "model-roles",
  },
  {
    tab: "roles",
    label: "settings.roles.subagent.explore.title",
    target: "settings-subagent-model-explore",
    section: "settings.roles.section.subagents",
    description: "settings.roles.subagent.explore.description",
    keywords: "subagent explore search agent model override default session",
    available: "model-roles",
  },
  {
    tab: "roles",
    label: "settings.models.titleModel.title",
    target: "settings-title-model",
    section: "settings.roles.section.background",
    description: "settings.models.titleModel.description",
    keywords: "title name thread regenerate ai model automatic small",
    available: "model-roles",
  },
  { tab: "secrets", label: "settings.secrets.title", keywords: "env environment api key secret token" },
  { tab: "extensions", label: "settings.tab.extensions" },
  {
    tab: "extensions",
    subtab: "mcps",
    label: "settings.extensions.tab.mcps",
    keywords: "mcp mcps serveurs model context protocol tools",
  },
  {
    tab: "extensions",
    subtab: "plugins",
    label: "settings.extensions.tab.plugins",
    keywords: "extension extensions gui built-in intégré",
  },
  { tab: "extensions", subtab: "skills", label: "settings.extensions.tab.skills", keywords: "compétences skills" },
  {
    tab: "servers",
    label: "settings.general.row.shell.title",
    target: "settings-shell",
    description: "settings.general.row.shell.description",
    keywords: "bash zsh powershell",
  },
]

export const projectSettings: Entry<SettingsProjectTab>[] = [
  { tab: "general", label: "project.settings.name.title", target: "settings-project-name", keywords: "rename" },
  { tab: "general", label: "dialog.project.edit.icon", target: "settings-project-icon" },
  { tab: "general", label: "dialog.project.edit.color", target: "settings-project-color" },
  {
    tab: "general",
    label: "command.permissions.autoaccept.enable",
    target: "settings-project-auto-accept-permissions",
    keywords: "permissions approve allow auto accept",
  },
  { tab: "workspaces", label: "settings.tab.workspaces", keywords: "workspaces disk usage cleanup delete" },
  { tab: "extensions", label: "settings.tab.extensions" },
  {
    tab: "extensions",
    subtab: "mcps",
    label: "settings.extensions.tab.mcps",
    keywords: "mcp mcps serveurs model context protocol tools",
  },
  { tab: "extensions", subtab: "plugins", label: "settings.extensions.tab.plugins" },
  { tab: "extensions", subtab: "skills", label: "settings.extensions.tab.skills", keywords: "compétences skills" },
  { tab: "extensions", subtab: "lsps", label: "project.settings.extensions.tab.lsps", keywords: "language servers" },
]

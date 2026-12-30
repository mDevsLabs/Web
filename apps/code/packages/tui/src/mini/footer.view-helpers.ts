// Shared types, constants, and keymap layer registrations for RunFooterView.
import type { Accessor } from "solid-js"
import type { ClipboardService } from "../context/clipboard"
import { Keymap } from "../context/keymap"
import { stringWidth } from "../util/string-width"
import type { RunTheme } from "./theme"
import type {
  FooterPromptRoute,
  FooterQueuedPrompt,
  FooterState,
  FooterSubagentState,
  FooterSubagentTab,
  FooterView,
  FormCancel,
  FormReply,
  MiniSettingChange,
  MiniSettings,
  PermissionReply,
  RunAgent,
  RunCommand,
  RunInput,
  RunPrompt,
  RunProvider,
  RunReference,
  RunTuiConfig,
} from "./types"

export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export const EMPTY_BORDER = {
  topLeft: "",
  bottomLeft: "",
  vertical: "",
  topRight: "",
  bottomRight: "",
  horizontal: " ",
  bottomT: "",
  topT: "",
  cross: "",
  leftT: "",
  rightT: "",
}

export type RunFooterViewProps = {
  directory: () => string
  findFiles: (query: string) => Promise<string[]>
  agents: () => RunAgent[]
  references: () => RunReference[]
  commands: () => RunCommand[] | undefined
  providers: () => RunProvider[] | undefined
  currentAgent: () => string
  currentAgentID: () => string | undefined
  currentModel: () => RunInput["model"]
  variants: () => string[]
  currentVariant: () => string | undefined
  state: () => FooterState
  startup?: () => { version: string; detail: string } | undefined
  view?: () => FooterView
  subagent?: () => FooterSubagentState
  queuedPrompts?: () => FooterQueuedPrompt[]
  theme: () => RunTheme
  tuiConfig: RunTuiConfig
  mono: boolean
  miniSettings: () => MiniSettings
  history?: () => RunPrompt[]
  clipboard?: Pick<ClipboardService, "read">
  onSubmit: (input: RunPrompt) => boolean | Promise<boolean>
  onPermissionReply: (input: PermissionReply) => void | Promise<void>
  onFormReply: (input: FormReply) => void | Promise<void>
  onFormCancel: (input: FormCancel) => void | Promise<void>
  onCycle: () => void
  onInterrupt: () => boolean
  onQueuedPromptAction?: (action: "steer" | "queue" | "cancel", inboxID: string) => Promise<void>
  onEditorOpen: (input: { value: string }) => Promise<string | undefined>
  onInputClear: () => void
  onExitRequest?: () => boolean
  onRequestExit?: (fn: (() => boolean) | undefined) => void
  onExit: () => void
  onAgentSelect: (agent: string) => void
  onModelSelect: (model: NonNullable<RunInput["model"]>) => void
  onVariantSelect: (variant: string | undefined) => void
  onRows: (rows: number) => void
  onLayout: (input: { route: FooterPromptRoute; subagentRows: number }) => void
  onStatus: (text: string) => void
  onMiniSettingChange: (change: MiniSettingChange) => void | Promise<void>
  authenticated?: () => boolean
  onSubagentSelect?: (sessionID: string | undefined) => void
  onSubagentInterrupt?: (sessionID: string) => void
}

export function computeFooterStatusText(input: {
  exiting: boolean
  busy: boolean
  armed: boolean
  clearShortcut: string
  interruptLabel: string | undefined
  statusWidth: number
  notice: string
  footerDetails: boolean
  shell: boolean
  stateStatus: string
}): string {
  if (input.exiting || (input.busy && input.armed)) {
    const key = input.exiting ? input.clearShortcut : input.interruptLabel
    const action = input.exiting ? "quitter" : "arrêter"
    if (!key) return input.exiting ? "Sortie prévue" : "Arrêt demandé"
    const phrases = [
      `Appuyez encore sur ${key} pour ${input.exiting ? "quitter" : "interrompre"}`,
      `${key} encore pour ${input.exiting ? "quitter" : "interrompre"}`,
      `${key} encore : ${action}`,
      `${key} ${action}`,
    ]
    return phrases.find((text) => stringWidth(text) <= input.statusWidth) ?? phrases[phrases.length - 1]!
  }

  if (input.notice) return input.notice
  if (!input.footerDetails) return input.shell ? "Shell" : ""
  if (input.busy) {
    if (input.stateStatus === "reconnecting") return "reconnexion"
    const key = input.interruptLabel
    if (!key) return "En cours"
    const label = `${key} arrêt`
    return stringWidth(label) <= input.statusWidth ? label : `${key} fin`
  }
  return input.stateStatus || (input.shell ? "Shell" : "")
}

export function registerFooterViewKeymap(deps: {
  active: Accessor<FooterView>
  route: Accessor<FooterPromptRoute>
  composerVisible: Accessor<boolean>
  tabs: Accessor<FooterSubagentTab[]>
  queuedPrompts: Accessor<FooterQueuedPrompt[]>
  selectedTab: Accessor<FooterSubagentTab | undefined>
  hasSubagentInterrupt: () => boolean
  clearScreen: () => void
  openCommand: () => void
  onCycle: () => void
  openSubagentMenu: () => void
  openQueuedMenu: () => void
  onSubagentInterrupt?: (sessionID: string) => void
}) {
  Keymap.createLayer(() => ({
    commands: [
      {
        id: "app.clear",
        title: "Effacer l’écran",
        group: "Système",
        run: deps.clearScreen,
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.active().type === "prompt" && deps.route().type === "composer" && !deps.composerVisible(),
    commands: [
      {
        id: "command.palette.show",
        title: "Ouvrir la palette de commandes",
        group: "Prompt",
        run: deps.openCommand,
      },
      {
        id: "variant.cycle",
        title: "Changer de variante",
        group: "Modèle",
        run: deps.onCycle,
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.active().type === "prompt" && deps.route().type === "composer" && deps.tabs().length > 0,
    commands: [
      {
        id: "session.child.first",
        title: "Voir les sous-agents",
        group: "Session",
        run: deps.openSubagentMenu,
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.active().type === "prompt" && deps.route().type === "composer" && deps.queuedPrompts().length > 0,
    commands: [
      {
        id: "session.queued_prompts",
        title: "Voir les invites en file",
        group: "Prompt",
        run: deps.openQueuedMenu,
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled:
      deps.active().type === "prompt" &&
      deps.route().type === "subagent" &&
      deps.selectedTab()?.status === "running" &&
      deps.hasSubagentInterrupt(),
    priority: 1,
    commands: [
      {
        id: "composer.subagent.interrupt",
        title: "Interrompre le sous-agent",
        group: "Session",
        run: () => {
          const current = deps.selectedTab()
          if (current?.status !== "running") {
            return
          }

          deps.onSubagentInterrupt?.(current.sessionID)
        },
      },
    ],
  }))
}

import type { Accessor } from "solid-js"
import { RUN_SUBAGENT_PANEL_ROWS } from "./footer.command"
import { type RunTheme } from "./theme"
import type {
  FooterEvent,
  FooterPatch,
  FooterSubagentState,
  FormCancel,
  FormReply,
  MiniSettingChange,
  MiniSettings,
  PermissionReply,
  QueuedPromptAction,
  RunAgent,
  RunInput,
  RunPrompt,
  RunReference,
  RunTuiConfig,
  StreamCommit,
} from "./types"

export type CycleResult = {
  modelLabel?: string
  status?: string
  variant?: string | undefined
  variants?: string[]
}

export type RunFooterOptions = {
  session?: Accessor<{ id: string; title?: string }>
  directory: () => string
  findFiles: (query: string) => Promise<string[]>
  agents: RunAgent[]
  references: RunReference[]
  wrote?: boolean
  startup?: { version: string; detail: string }
  agent: string | undefined
  modelLabel: string
  model: RunInput["model"]
  variant: string | undefined
  first: boolean
  authenticated?: boolean
  history?: RunPrompt[]
  theme: RunTheme
  tuiConfig: RunTuiConfig
  miniSettings: {
    current: MiniSettings
    update?: (change: MiniSettingChange) => Promise<MiniSettings>
  }
  onMonoChange?: (mono: boolean) => void
  onPermissionReply: (input: PermissionReply) => void | Promise<void>
  onFormReply: (input: FormReply) => void | Promise<void>
  onFormCancel: (input: FormCancel) => void | Promise<void>
  onCycleVariant?: () => CycleResult | void
  onAgentSelect?: (agent: string) => void
  onModelSelect?: (model: NonNullable<RunInput["model"]>) => CycleResult | void | Promise<CycleResult | void>
  onVariantSelect?: (variant: string | undefined) => CycleResult | void | Promise<CycleResult | void>
  onInterrupt?: () => void
  onQueuedPromptAction?: (action: QueuedPromptAction, inboxID: string) => Promise<void>
  onEditorOpen: (input: { value: string }) => Promise<string | undefined>
  onSubagentSelect?: (sessionID: string | undefined) => void
  onSubagentInterrupt?: (sessionID: string) => void
  subscribeThemeSignal: (listener: () => void) => () => void
}

export function resolveRunAgent(agents: RunAgent[], current: string | undefined) {
  const selectable = agents.filter((agent) => agent.mode !== "subagent" && !agent.hidden)
  if (current === undefined) return selectable.at(0)
  return selectable.find((agent) => agent.id === current)
}

export const PERMISSION_ROWS = 12
export const FORM_ROWS = 14
export const SUBAGENT_ROWS = RUN_SUBAGENT_PANEL_ROWS
export const NOTICE_DURATION = 3000
export const THEME_REFRESH_DELAYS = [1000, 1000] as const

export function createEmptySubagentState(): FooterSubagentState {
  return {
    tabs: [],
    details: {},
    permissions: [],
    forms: [],
  }
}

export function eventPatch(next: FooterEvent): FooterPatch | undefined {
  if (next.type === "first") {
    return { first: next.first }
  }

  if (next.type === "model") {
    return { model: next.model }
  }

  if (next.type === "turn.send") {
    return {
      phase: "running",
      status: "sending prompt",
      interrupt: 0,
      exit: 0,
    }
  }

  if (next.type === "turn.idle") {
    return {
      phase: "idle",
      status: "",
    }
  }

  if (next.type === "stream.patch") {
    return next.patch
  }

  return undefined
}

// Une commande `!` exécutée par l'utilisateur (`commit.shell`) n'est pas un appel d'outil du modèle : la masquer l'exclurait à tort.
export function toolTranscript(commit: StreamCommit) {
  return (commit.kind === "tool" && !commit.shell) || commit.partID?.startsWith("skill:")
}

/** @internal Exported for queue identity regression tests. */
export function coalesceProgressCommit(previous: StreamCommit, current: StreamCommit): StreamCommit | undefined {
  if (
    previous.phase !== "progress" ||
    current.phase !== "progress" ||
    previous.kind !== current.kind ||
    previous.source !== current.source ||
    previous.messageID !== current.messageID ||
    previous.partID !== current.partID ||
    previous.tool !== current.tool ||
    previous.toolState !== current.toolState
  )
    return
  return { ...current, text: previous.text + current.text }
}

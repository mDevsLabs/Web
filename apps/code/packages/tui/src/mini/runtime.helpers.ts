// Shared types and lifecycle helpers for the `mai mini` runtime orchestrator.
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import type { LocationRef } from "@mdevs/mai-client/promise"
import type { Config } from "../config"
import { newSessionLocation } from "../config/new-session-location"
import { errorMessage } from "../util/error"
import type { createRuntimeLifecycle } from "./runtime.lifecycle"
import type { LocalReplayRow, MiniHost, RunInput, RunPrompt, RunProvider, RunTuiConfig, StreamCommit } from "./types"

export type BootContext = Pick<RunInput, "sdk" | "agent" | "model" | "variant"> & {
  location: LocationRef
}

export type CreateSessionInput = {
  location: LocationRef
  agent: string | undefined
  model: RunInput["model"]
  variant: string | undefined
}

export type CreateSession = (
  sdk: RunInput["sdk"],
  input: CreateSessionInput,
  signal?: AbortSignal,
) => Promise<ResolvedSession>
export type Reconnect = (signal: AbortSignal) => Promise<RunInput["sdk"]>

export type RunRuntimeInput = {
  host: MiniHost
  directory: string
  boot: () => Promise<BootContext>
  resolveSession: (sdk: RunInput["sdk"], signal: AbortSignal) => Promise<ResolvedSession>
  createSession?: CreateSession
  reconnect?: Reconnect
  files: RunInput["files"]
  initialInput?: string
  replay?: boolean
  replayLimit?: number
  demo?: RunInput["demo"]
  tuiConfig?: RunTuiConfig | Promise<RunTuiConfig>
  config?: Pick<Config.Interface, "update">
}

export type RunDeferredInput = {
  host: MiniHost
  sdk: RunInput["sdk"]
  reconnect?: Reconnect
  directory: string
  target: (sdk: RunInput["sdk"], signal: AbortSignal) => Promise<ResolvedSession>
  createSession?: CreateSession
  agent: RunInput["agent"]
  model: RunInput["model"]
  variant: RunInput["variant"]
  files: RunInput["files"]
  initialInput?: string
  replay?: boolean
  replayLimit?: number
  demo?: RunInput["demo"]
  tuiConfig?: RunTuiConfig | Promise<RunTuiConfig>
  config?: Pick<Config.Interface, "update">
}

export type StreamTransportModule = Pick<
  Awaited<typeof import("./stream-v2.transport")>,
  "createSessionTransport" | "formatUnknownError"
>

export type RunRuntimeDeps = {
  createRuntimeLifecycle?: typeof createRuntimeLifecycle
  streamTransport?: Promise<StreamTransportModule>
}

export type StreamState = {
  mod: StreamTransportModule
  handle: Awaited<ReturnType<StreamTransportModule["createSessionTransport"]>>
}

export type RunDemo = ReturnType<typeof import("./demo")["createRunDemo"]>

export type ResolvedSession = {
  sdk?: RunInput["sdk"]
  sessionID: string
  sessionTitle?: string
  location: RunInput["location"]
  model: RunInput["model"]
  variant: string | undefined
  agent?: string | undefined
  resume?: boolean
}

export type RuntimeState = {
  sdk: RunInput["sdk"]
  shown: boolean
  model: RunInput["model"]
  defaultModel: RunInput["model"]
  providers: RunProvider[]
  variants: string[]
  activeVariant: string | undefined
  sessionID: string
  history: RunPrompt[]
  localRows: LocalReplayRow[]
  sessionTitle?: string
  agent: string | undefined
  location: LocationRef
  switching?: Promise<void>
  demo?: RunDemo
  selectSubagent?: (sessionID: string | undefined) => void
  session?: Promise<void>
  stream?: Promise<StreamState>
}

export type ClientAttempt = {
  sdk: RunInput["sdk"]
  generation: number
  signal: AbortSignal
}

export const RESIZE_DELAY = 250
export const LOCAL_REPLAY_ROW_LIMIT = 100

export function variantsFor(providers: RunProvider[], model: RunInput["model"]) {
  if (!model) {
    return []
  }

  return Object.keys(providers.find((item) => item.id === model.providerID)?.models?.[model.modelID]?.variants ?? {})
}

export function formRequestOptions(location: LocationRef | undefined) {
  if (!location) return
  return {
    headers: {
      "x-mai-directory": encodeURIComponent(location.directory),
    },
  }
}

export function formAlreadySettled(error: unknown) {
  return !!error && typeof error === "object" && "_tag" in error && error._tag === "FormAlreadySettledError"
}

export function abortable<A>(task: Promise<A>, signal: AbortSignal): Promise<A | undefined> {
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const abort = () => {
      signal.removeEventListener("abort", abort)
      resolve(undefined)
    }
    signal.addEventListener("abort", abort, { once: true })
    void task.then(
      (value) => {
        signal.removeEventListener("abort", abort)
        resolve(value)
      },
      () => {
        signal.removeEventListener("abort", abort)
        resolve(undefined)
      },
    )
  })
}

export function appendLocalRow(rows: LocalReplayRow[], commit: StreamCommit): LocalReplayRow[] {
  const last = rows.at(-1)
  if (
    last &&
    (commit.kind === "assistant" || commit.kind === "reasoning") &&
    last.commit.kind === commit.kind &&
    last.commit.source === commit.source &&
    last.commit.messageID === commit.messageID &&
    last.commit.partID === commit.partID &&
    last.commit.tool === commit.tool
  ) {
    return [...rows.slice(0, -1), { commit }]
  }
  return [...rows, { commit }].slice(-LOCAL_REPLAY_ROW_LIMIT)
}

type FooterSurface = Awaited<ReturnType<typeof createRuntimeLifecycle>>["footer"]

export async function runUsageCheck(sdk: RunInput["sdk"], location: LocationRef, footer: FooterSurface) {
  footer.event({ type: "stream.patch", patch: { status: "chargement du quota…" } })
  try {
    const result = await sdk.experimental.usage.limits({ location }, formRequestOptions(location))
    const info = result.data
    if (!info?.mai) {
      footer.append({
        kind: "system",
        text: "Aucun compte mAI connecté. Exécutez « mai login » ou tapez /login.",
        phase: "final",
        source: "system",
      })
      footer.event({ type: "stream.patch", patch: { status: "" } })
      return
    }
    const mai = info.mai
    const bar = (percent: number) => {
      const p = Math.min(100, Math.max(0, Math.round(percent)))
      const filled = Math.round((p / 100) * 10)
      return `[${"█".repeat(filled)}${"░".repeat(10 - filled)}] ${p}%`
    }
    const lines = [
      `Quota mAI (${info.workspace.name ?? mai.tier}) :`,
      `  IA      ${bar(mai.ai.percent)}`,
      `  Images  ${bar(mai.images?.percent ?? 0)}`,
      `  Audio   ${bar(mai.speech?.percent ?? 0)}`,
      `  Cloud   ${bar(mai.storage?.percent ?? 0)}`,
    ]
    footer.append({
      kind: "system",
      text: lines.join("\n"),
      phase: "final",
      source: "system",
    })
    footer.event({ type: "stream.patch", patch: { status: "" } })
  } catch (error) {
    footer.append({
      kind: "error",
      text: `Impossible de charger le quota : ${errorMessage(error)}`,
      phase: "final",
      source: "system",
    })
    footer.event({ type: "stream.patch", patch: { status: "" } })
  }
}

export async function runNewSession(input: {
  state: RuntimeState
  footer: FooterSurface
  shell: Awaited<ReturnType<typeof createRuntimeLifecycle>>
  createSession: CreateSession
  tuiConfigTask: Promise<RunTuiConfig>
  directory: string
  signal: AbortSignal
  demo: RunInput["demo"]
  createDemo: () => Promise<RunDemo>
  rememberLocal: (commit: StreamCommit) => void
  onResetFiles: () => void
  log: MiniHost["diagnostics"]["trace"]
}) {
  const { state, footer, shell, log } = input
  try {
    await state.switching?.catch(() => {})
    const created = await input.createSession(
      state.sdk,
      {
        location: newSessionLocation((await input.tuiConfigTask).session.new_location, input.directory, state.location),
        agent: state.agent,
        model: state.model,
        variant: state.activeVariant,
      },
      input.signal,
    )
    if (!created.sessionID) throw new Error("Échec de la création de la session")
    await footer.idle().catch(() => {})
    await state.stream?.then((item) => item.handle.close()).catch(() => {})
    state.stream = undefined
    state.session = undefined
    state.selectSubagent = undefined
    state.shown = false
    state.sessionID = created.sessionID
    state.sessionTitle = created.sessionTitle
    shell.setTitle(state.sessionTitle)
    state.agent = created.agent ?? state.agent
    state.location = created.location
    state.model = created.model
    state.activeVariant = created.variant
    footer.event({ type: "agent", agent: state.agent })
    state.history = []
    state.localRows = []
    input.onResetFiles()
    state.demo = input.demo ? await input.createDemo() : undefined
    log?.write("session.new", {
      sessionID: state.sessionID,
    })
    footer.event({
      type: "stream.subagent",
      state: {
        tabs: [],
        details: {},
        permissions: [],
        forms: [],
      },
    })
    footer.event({ type: "stream.view", view: { type: "prompt" } })
    footer.event({ type: "queued.prompts", prompts: [] })
    footer.event({
      type: "stream.patch",
      patch: {
        phase: "idle",
        usage: undefined,
        first: true,
      },
    })
    footer.append({
      kind: "system",
      text: `new session ${state.sessionID}`,
      phase: "final",
      source: "system",
    })
    await state.demo?.start()
  } catch (error) {
    footer.event({
      type: "stream.patch",
      patch: {
        phase: "idle",
        status: "failed to start new session",
      },
    })
    const commit = {
      kind: "error",
      text: errorMessage(error),
      phase: "start",
      source: "system",
      messageID: SessionMessage.ID.create(),
    } as const
    input.rememberLocal(commit)
    footer.append(commit)
  }
}

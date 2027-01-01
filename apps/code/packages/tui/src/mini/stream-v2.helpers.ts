import type {
  EventSubscribeOutput,
  FormInfo,
  LocationRef,
  MaiCodeClient,
  PermissionRequest,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  SessionMessageUser,
  SessionInboxInfo,
} from "@mdevs/mai-client/promise"
import { Event } from "@mdevs/mai-schema/event"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { type FragmentReconciler } from "./stream-v2.fragment"
import { messagePrompt } from "./session.shared"
import type {
  FooterApi,
  FooterView,
  LocalReplayRow,
  MiniPermissionRequest,
  MiniFormRequest,
  FooterQueuedPrompt,
  RunFilePart,
  RunInput,
  RunDelivery,
  RunPrompt,
  RunPromptPart,
  StreamCommit,
} from "./types"

export type Trace = {
  write(type: string, data?: unknown): void
}

export type StreamInput = {
  sdk: MaiCodeClient
  reconnect?: (signal: AbortSignal) => Promise<MaiCodeClient>
  onClient?: (sdk: MaiCodeClient) => void
  readTextFile?: (url: string) => Promise<string>
  location?: LocationRef
  sessionID: string
  thinking: boolean
  tools?: boolean
  replay?: boolean
  replayLimit?: number
  footer: FooterApi
  onCommit?: (commit: StreamCommit) => void
  onSessionTitle?: (title: string) => void
  trace?: Trace
  signal?: AbortSignal
  onCatalogRefresh?: (signal?: AbortSignal) => unknown | Promise<unknown>
  contextLimit?: (model: NonNullable<RunInput["model"]>) => number | undefined
}

export type SessionTurnInput = {
  agent: string | undefined
  model: RunInput["model"]
  variant: string | undefined
  prompt: RunPrompt
  files: RunFilePart[]
  includeFiles: boolean
  signal?: AbortSignal
}

export type SessionResizeReplayInput = {
  localRows: () => LocalReplayRow[]
  reset: () => Promise<void>
}

export type SessionTransport = {
  runPromptTurn(input: SessionTurnInput, admitted?: () => void): Promise<void>
  admitPromptTurn(input: SessionTurnInput, delivery: RunDelivery): Promise<void>
  waitForIdle(): Promise<void>
  interruptActiveTurn(): Promise<void>
  selectSubagent(sessionID: string | undefined): void
  replayOnResize(input: SessionResizeReplayInput): Promise<boolean>
  close(): Promise<void>
  settleForm?(sessionID: string, formID: string): void
}

export type Wait = {
  messageID: string
  failureMessageID: string
  promoted: boolean
  promotionObserved: boolean
  interrupted: boolean
  failureRendered: boolean
  terminalError?: Error
}

// One active session.shell call. The HTTP response is the completion signal;
// id correlates the live shell events once shell.started is observed, and
// abort cancels the blocking request when the user interrupts the turn.
export type ShellWait = {
  eventID: string
  messageID: string
  id?: string
  resolve: () => void
  abort: () => void
}

export type RunV2Event = EventSubscribeOutput
export type PromptFilePart = Extract<RunPromptPart, { type: "file" }>

export type Attempt = {
  client: MaiCodeClient
  signal: AbortSignal
  generation: number
}

export type ReplayBuffer = {
  attempt: Attempt
  events: RunV2Event[]
}

export type ToolState = {
  part: SessionMessageAssistantTool
  output: string
  version: number
  started: boolean
}

export type PendingPrompt = FooterQueuedPrompt & { files: SessionMessageUser["files"] }

export type State = {
  permissions: MiniPermissionRequest[]
  forms: MiniFormRequest[]
  globalForms: MiniFormRequest[]
  view: FooterView
  messageIDs: Set<string>
  // Delivery can arrive before the admission response supplies the user content.
  promotedMessages: Set<string>
  imageIDs: Set<string>
  fragments: FragmentReconciler
  tools: Map<string, ToolState>
  toolSources: Map<string, SessionMessageAssistantTool>
  finishedTools: Set<string>
  toolMessages: Set<string>
  quietText: Map<string, Array<{ partID: string; text: string }>>
  skillMessages: Set<string>
  shellCommands: Map<string, string>
  shellStarted: Set<string>
  shellEnded: Set<string>
  shellWait?: ShellWait
  wait?: Wait
  connected: boolean
  closed: boolean
  initial: boolean
  rootActive: boolean
  /** Bumped on every root execution lifecycle event; guards paints against stale acks. */
  executionEpoch: number
  buffered?: ReplayBuffer
  errors: Set<string>
  pending: Map<string, PendingPrompt>
  admitted: Set<string>
  stepModel: RunInput["model"]
  activeCompaction?: string
}

export function formatUnknownError(error: unknown): string {
  if (typeof error === "string") return error
  if (error instanceof Error) return error.message || error.name
  if (error && typeof error === "object") {
    const message = "message" in error ? error.message : undefined
    if (typeof message === "string" && message.trim()) return message
    const tag = "_tag" in error ? error._tag : undefined
    if (typeof tag === "string" && tag.trim()) return tag
  }
  return "unknown error"
}

export function sessionID(event: RunV2Event) {
  if (event.type === "form.created") return event.data.form.sessionID
  return "sessionID" in event.data && typeof event.data.sessionID === "string" ? event.data.sessionID : undefined
}

export function sameLocation(left: LocationRef | undefined, right: LocationRef | undefined) {
  return !!left && !!right && left.directory === right.directory
}

export function globalForm(form: FormInfo, location: LocationRef): MiniFormRequest {
  return { ...form, location: { directory: location.directory } }
}

export function errorMessage(error: { message?: string; _tag?: string }) {
  return error.message || error._tag || "Échec de l'exécution de la session"
}

export function pendingPrompt(item: SessionInboxInfo): PendingPrompt | undefined {
  if (item.type !== "user") return undefined
  return {
    messageID: item.id,
    prompt: { messageID: item.id, ...messagePrompt(item.payload) },
    files: item.payload.files,
    delivery: item.delivery,
    ...(item.payload.skills?.length
      ? { skills: item.payload.skills.map((skill) => ({ id: skill.id, name: skill.name })) }
      : {}),
  }
}

export function wait(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, delay)
    signal.addEventListener("abort", done, { once: true })
    function done() {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
  })
}

export function nextEvent(stream: AsyncIterator<RunV2Event>, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error("Event stream aborted"))
  return new Promise<IteratorResult<RunV2Event>>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort)
      reject(signal.reason ?? new Error("Event stream aborted"))
    }
    signal.addEventListener("abort", abort, { once: true })
    void stream.next().then(
      (next) => {
        signal.removeEventListener("abort", abort)
        resolve(next)
      },
      (error) => {
        signal.removeEventListener("abort", abort)
        reject(error)
      },
    )
  })
}

export async function prepareInitialFile(file: RunFilePart, readTextFile?: StreamInput["readTextFile"]) {
  if (file.mime !== "text/plain") return { type: "file" as const, file: { uri: file.url, name: file.filename } }
  const content = file.url.startsWith("data:")
    ? Buffer.from(file.url.slice(file.url.indexOf(",") + 1), "base64").toString("utf8")
    : await (readTextFile?.(file.url) ?? Promise.reject(new Error("Local text file acquisition is unavailable")))
  return { type: "text" as const, text: `<file name="${file.filename}">\n${content}\n</file>` }
}

export function promptFileMention(part: PromptFilePart) {
  if (!part.source?.text) return
  return {
    start: part.source.text.start,
    end: part.source.text.end,
    text: part.source.text.value,
  }
}

export function promptFiles(next: SessionTurnInput) {
  return next.prompt.parts.flatMap((part) =>
    part.type === "file"
      ? [
          {
            uri: part.url,
            name: part.filename,
            ...(part.description === undefined ? {} : { description: part.description }),
            mention: promptFileMention(part),
          },
        ]
      : [],
  )
}

export async function prepareAttachments(
  next: SessionTurnInput,
  mode: "command" | "prompt",
  readTextFile?: StreamInput["readTextFile"],
) {
  const initial = next.includeFiles ? next.files : []
  if (mode === "command") {
    return {
      text: [],
      files: [...initial.map((file) => ({ uri: file.url, name: file.filename })), ...promptFiles(next)],
    }
  }
  const prepared = await Promise.all(initial.map((file) => prepareInitialFile(file, readTextFile)))
  return {
    text: prepared.flatMap((file) => (file.type === "text" ? [file.text] : [])),
    files: [...prepared.flatMap((file) => (file.type === "file" ? [file.file] : [])), ...promptFiles(next)],
  }
}

export function promptAgents(next: SessionTurnInput) {
  return next.prompt.parts.flatMap((part) =>
    part.type === "agent"
      ? [
          {
            name: part.name,
            mention: part.source
              ? { start: part.source.start, end: part.source.end, text: part.source.value }
              : undefined,
          },
        ]
      : [],
  )
}

export function promptSkills(next: SessionTurnInput) {
  return next.prompt.parts.flatMap((part) =>
    part.type === "skill"
      ? [
          {
            id: part.id,
            mention: part.source
              ? { start: part.source.start, end: part.source.end, text: part.source.value }
              : undefined,
          },
        ]
      : [],
  )
}

export function streamPartKey(messageID: string, partID: string) {
  return `${messageID}\u0000${partID}`
}

export function permissionSourceKey(messageID: string, id: string) {
  return streamPartKey(messageID, id)
}

export function permissionTool(request: PermissionRequest, tools: Map<string, SessionMessageAssistantTool>) {
  if (request.source?.type !== "tool") return request
  const tool = tools.get(permissionSourceKey(request.source.messageID, request.source.id))
  return tool ? { ...request, tool } : request
}

// Direct shell calls use one "start" commit rendering `$ command` and one "progress"
// commit rendering the merged output (see toolEntryBody in tool.ts).
export function shellCommit(
  id: string,
  command: string,
  next: Pick<StreamCommit, "text" | "phase" | "toolState" | "toolError">,
): StreamCommit {
  return {
    kind: "tool",
    source: "tool",
    partID: `shell:${id}`,
    tool: "shell",
    shell: { command },
    ...next,
  }
}

export function shellTerminal(
  id: string,
  command: string,
  shell: { status: string; exit?: number | string },
  output: { output: string; cursor: number; size: number; truncated: boolean },
) {
  const incomplete = output.truncated || output.cursor < output.size
  const text = `${output.output}${incomplete ? `${output.output.endsWith("\n") || !output.output ? "" : "\n"}[output truncated]` : ""}`
  const error =
    shell.status === "exited" && shell.exit === 0
      ? undefined
      : shell.status === "exited"
        ? `Shell exited with code ${shell.exit ?? "unknown"}`
        : `Shell ${shell.status}`
  if (!error) return [shellCommit(id, command, { text, phase: "progress", toolState: "completed" })]
  return [
    ...(text ? [shellCommit(id, command, { text, phase: "progress", toolState: "running" })] : []),
    shellCommit(id, command, { text: error, phase: "final", toolState: "error", toolError: error }),
  ]
}

export function messageIDFromEvent(id: string) {
  return SessionMessage.ID.fromEvent(Event.ID.make(id))
}

export function eventIDFromMessage(id: SessionMessage.ID) {
  return Event.ID.make(id.replace(/^msg_/, "evt_"))
}

export const catalogEvents = new Set([
  "provider.updated",
  "model.updated",
  "integration.updated",
  "credential.switched",
  "agent.updated",
  "command.updated",
  "skill.updated",
  "reference.updated",
])

// Bookkeeping rows (idle, switches, system) render nothing, so they don't count toward the replay limit.
export const replayedTypes = new Set<SessionMessageInfo["type"]>(["user", "assistant", "compaction", "skill", "shell"])

// session.shell resolves after the command settled server-side; the matching
// live shell.ended event usually lands within the same tick, but hold the turn
// briefly so the output commit renders inside it.
export const SHELL_OUTPUT_GRACE_MS = 1500

export function skillCommit(messageID: string, name: string, skillID = messageID): StreamCommit {
  return {
    kind: "system",
    source: "system",
    messageID,
    partID: `skill:${skillID}`,
    text: `→ Skill "${name}"`,
    phase: "start",
  }
}

export function skillCommits(messageID: string, skills: FooterQueuedPrompt["skills"] = []) {
  return Array.from(new Map(skills.map((skill) => [skill.id, skill])).values(), (skill) =>
    skillCommit(messageID, skill.name, skill.id),
  )
}

export function compactionCommit(messageID: string): StreamCommit {
  return {
    kind: "system",
    source: "system",
    messageID,
    partID: "compaction:header",
    text: "Compaction",
    phase: "start",
    compaction: true,
  }
}

export function compactionSummary(messageID: string, text: string, phase: "progress" | "final"): StreamCommit {
  return {
    kind: "assistant",
    source: "assistant",
    messageID,
    partID: "compaction:summary",
    text,
    phase,
  }
}

export function compactionError(messageID: string, text: string): StreamCommit {
  return {
    kind: "error",
    source: "system",
    messageID,
    partID: "compaction:error",
    text,
    phase: "start",
  }
}

export async function resolveSelectedModel(
  input: StreamInput,
  sdk: MaiCodeClient,
  next: Pick<SessionTurnInput, "model" | "variant" | "signal">,
) {
  if (next.model) return { providerID: next.model.providerID, id: next.model.modelID, variant: next.variant }
  if (!next.variant) return

  const session = await sdk.session
    .get({ sessionID: input.sessionID }, { signal: next.signal })
    .then((response) => response.model)
  if (session) return { ...session, variant: next.variant }

  const fallback = await sdk.model
    .default(
      input.location
        ? {
            location: {
              directory: input.location.directory,
            },
          }
        : undefined,
      { signal: next.signal },
    )
    .then((response) => response.data)
  if (!fallback) return
  return { providerID: fallback.providerID, id: fallback.id, variant: next.variant }
}

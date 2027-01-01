// Frame builders, transcript projection, and event reducer for child subagent sessions.
import type {
  EventSubscribeOutput,
  PermissionRequest,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  SessionMessageUser,
} from "@mdevs/mai-client/promise"
import { Locale } from "../util/locale"
import { isRecord } from "../util/record"
import { toolDisplayContent } from "../util/tool-display"
import { fragmentRef, type FragmentReconciler } from "./stream-v2.fragment"
import { toolImageCommits, userImageCommits } from "./stream-v2.image"
import { normalizeTool, toolOutputText, toolView } from "./tool"
import type { FooterSubagentTab, MiniFormRequest, MiniPermissionRequest, StreamCommit } from "./types"

export const CHILD_FRAME_LIMIT = 80
export const FALLBACK_LABEL = "Subagent"

export type V2Event = EventSubscribeOutput

export type Frame = {
  key: string
  commit: StreamCommit
}

export type ToolTrack = {
  part: SessionMessageAssistantTool
}

export type ChildState = {
  sessionID: string
  label: string
  description: string
  status: FooterSubagentTab["status"]
  title?: string
  lastUpdatedAt: number
  frames: Frame[]
  fragments: FragmentReconciler
  tools: Map<string, ToolTrack>
  toolSources: Map<string, SessionMessageAssistantTool>
  finishedTools: Set<string>
  permissions: MiniPermissionRequest[]
  forms: MiniFormRequest[]
  messageIDs: Set<string>
  prompts: Map<string, Pick<SessionMessageUser, "text" | "files">>
  hydrated: boolean
  detailStale: boolean
  blockersHydrated: boolean
}

export function toolCommit(
  input: SessionMessageAssistantTool,
  messageID: string,
  phase: "start" | "progress" | "final",
  value?: string,
  directory?: string,
  version = 0,
): StreamCommit {
  const part = normalizeTool(input)
  const status = part.state.status
  const output = status === "streaming" ? "" : toolOutputText(part.name, toolDisplayContent(part.state))
  const partial = status === "error" && phase === "progress" && value !== undefined
  const text =
    status === "running" || partial
      ? (value ?? (part.name === "subagent" ? "running subagent" : `running ${part.name}`))
      : status === "completed"
        ? (value ?? output)
        : status === "error"
          ? part.state.error.message
          : ""
  return {
    kind: "tool",
    source: "tool",
    text,
    phase,
    messageID,
    partID: `prt_${part.id}${version > 0 ? `:snapshot:${version}` : ""}`,
    tool: part.name,
    directory,
    part,
    toolState: status === "error" && !partial ? "error" : status === "completed" ? "completed" : "running",
    toolError: status === "error" && !partial ? part.state.error.message : undefined,
  }
}

export function toolFinalPhase(part: SessionMessageAssistantTool) {
  const tool = normalizeTool(part)
  if (tool.state.status !== "completed") return "final" as const
  return toolView(tool.name).output && toolOutputText(tool.name, tool.state.content)
    ? ("progress" as const)
    : ("final" as const)
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined
}

export function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const next = value.trim()
  return next || undefined
}

export function sourceKey(messageID: string, id: string) {
  return `${messageID}\u0000${id}`
}

export function permissionTool(request: PermissionRequest, tools: Map<string, SessionMessageAssistantTool>) {
  if (request.source?.type !== "tool") return request
  const tool = tools.get(sourceKey(request.source.messageID, request.source.id))
  return tool ? { ...request, tool } : request
}

export function blockerCategory(event: V2Event): "permission" | "form" | undefined {
  if (event.type === "permission.asked" || event.type === "permission.replied") return "permission"
  if (event.type === "form.created" || event.type === "form.replied" || event.type === "form.cancelled") return "form"
}

export function childSessionID(metadata: Record<string, unknown> | undefined) {
  const sessionID = text(metadata?.sessionID)
  if (!sessionID?.startsWith("ses")) return undefined
  const status = metadata?.status
  if (status !== "running" && status !== "completed") return undefined
  return { sessionID, running: status === "running" }
}

export function tab(child: ChildState): FooterSubagentTab {
  return {
    sessionID: child.sessionID,
    label: child.label,
    description: child.description || child.title || "",
    status: child.status,
    title: child.title,
  }
}

export function touchChild(child: ChildState, timestamp?: number) {
  child.lastUpdatedAt = Math.max(child.lastUpdatedAt, timestamp ?? Date.now())
}

export function setChildFrame(child: ChildState, key: string, commit: StreamCommit) {
  const index = child.frames.findIndex((item) => item.key === key)
  if (index === -1) {
    child.frames.push({ key, commit })
    if (child.frames.length > CHILD_FRAME_LIMIT) child.frames.splice(0, child.frames.length - CHILD_FRAME_LIMIT)
    return
  }
  child.frames[index] = { key, commit }
}

export function applyChildMeta(child: ChildState, meta: Record<string, unknown> | undefined) {
  if (!meta) return
  const agent = text(meta.agent)
  if (agent) child.label = Locale.titlecase(agent)
  const description = text(meta.description)
  if (description) child.description = description
}

function pushUserFrame(child: ChildState, messageID: string, prompt: Pick<SessionMessageUser, "text" | "files">) {
  if (child.messageIDs.has(messageID)) return false
  child.messageIDs.add(messageID)
  if (prompt.text.trim())
    setChildFrame(child, `user:${messageID}`, {
      kind: "user",
      source: "system",
      text: prompt.text,
      phase: "start",
      messageID,
    })
  for (const commit of userImageCommits(messageID, prompt.files))
    setChildFrame(child, sourceKey(messageID, commit.partID), commit)
  return true
}

function applyChildTool(
  child: ChildState,
  item: SessionMessageAssistantTool,
  messageID: string,
  directory: string | undefined,
) {
  const part = normalizeTool(item)
  const key = sourceKey(messageID, part.id)
  const frame = `tool:${key}`
  child.toolSources.set(key, part)
  if (part.state.status === "streaming") {
    child.tools.set(key, { part })
    return
  }
  const current = child.tools.get(key)
  const output = toolOutputText(part.name, toolDisplayContent(part.state))
  if (part.state.status === "running") {
    const ready = part.name !== "websearch" || typeof part.state.metadata.provider === "string"
    const awaitingProvider =
      current?.part.name === "websearch" &&
      current.part.state.status === "running" &&
      typeof current.part.state.metadata.provider !== "string"
    if (ready && (!current || current.part.state.status === "streaming" || awaitingProvider))
      setChildFrame(child, frame, toolCommit(part, messageID, "start", undefined, directory))
    if (output) setChildFrame(child, frame, toolCommit(part, messageID, "progress", output, directory))
    child.tools.set(key, { part })
    return
  }
  child.finishedTools.add(key)
  child.tools.delete(key)
  const partial = part.state.status === "error" && output
  if (partial) setChildFrame(child, frame, toolCommit(part, messageID, "progress", output, directory))
  setChildFrame(
    child,
    partial ? `${frame}:final` : frame,
    toolCommit(part, messageID, toolFinalPhase(part), undefined, directory),
  )
  for (const commit of toolImageCommits(part, messageID))
    setChildFrame(child, sourceKey(messageID, commit.partID), commit)
}

export function rebuildChildFrames(
  child: ChildState,
  messages: SessionMessageInfo[],
  opts: { thinking: boolean; directory?: string },
) {
  child.frames = []
  child.fragments.clear()
  child.finishedTools.clear()
  child.toolSources.clear()
  child.messageIDs.clear()
  for (const message of messages) {
    if (message.type === "user") {
      child.prompts.delete(message.id)
      pushUserFrame(child, message.id, message)
      continue
    }
    if (message.type !== "assistant") continue
    child.messageIDs.add(message.id)
    let textOrdinal = 0
    let reasoningOrdinal = 0
    for (const item of message.content) {
      if (item.type === "text") {
        const fragment = fragmentRef(message.id, "text", textOrdinal++)
        const update = child.fragments.project(fragment, item.text, true)
        setChildFrame(child, update.key, {
          kind: "assistant",
          source: "assistant",
          text: item.text,
          phase: "progress",
          messageID: message.id,
          partID: fragment.partID,
        })
        continue
      }
      if (item.type === "reasoning") {
        const fragment = fragmentRef(message.id, "reasoning", reasoningOrdinal++)
        const update = child.fragments.project(fragment, item.text, true)
        if (opts.thinking)
          setChildFrame(child, update.key, {
            kind: "reasoning",
            source: "reasoning",
            text: `Thinking: ${item.text}`,
            phase: "progress",
            messageID: message.id,
            partID: fragment.partID,
          })
        continue
      }
      applyChildTool(child, item, message.id, opts.directory)
    }
    if (message.error) {
      setChildFrame(child, `error:${message.id}`, {
        kind: "error",
        source: "system",
        text: message.error.message,
        phase: "start",
        messageID: message.id,
      })
    }
  }
}

export function reduceChildEvent(
  child: ChildState,
  event: V2Event,
  deps: {
    thinking: boolean
    directory?: string
    emit: () => void
    notifyDetail: (child: ChildState) => void
  },
) {
  if (event.type === "session.inbox.enqueued") {
    if (event.data.item.type === "user") child.prompts.set(event.data.inboxID, event.data.item.payload)
    return
  }
  if (event.type === "session.inbox.delivered") {
    const prompt = child.prompts.get(event.data.inboxID)
    if (prompt === undefined) return
    child.prompts.delete(event.data.inboxID)
    if (pushUserFrame(child, event.data.inboxID, prompt)) {
      touchChild(child, event.created)
      deps.notifyDetail(child)
    }
    return
  }
  if (event.type === "session.inbox.cancelled") {
    child.prompts.delete(event.data.inboxID)
    return
  }
  if (event.type === "session.step.started") {
    touchChild(child, event.created)
    if (child.label === FALLBACK_LABEL && event.data.agent) child.label = Locale.titlecase(event.data.agent)
    if (child.status !== "running") child.status = "running"
    deps.emit()
    return
  }
  if (event.type === "session.text.started") {
    return
  }
  if (event.type === "session.text.delta") {
    const update = child.fragments.delta(
      fragmentRef(event.data.assistantMessageID, "text", event.data.ordinal),
      event.data.delta,
    )
    if (!update) return
    setChildFrame(child, update.key, {
      kind: "assistant",
      source: "assistant",
      text: update.text,
      phase: "progress",
      messageID: event.data.assistantMessageID,
      partID: update.partID,
    })
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.text.ended") {
    const update = child.fragments.end(
      fragmentRef(event.data.assistantMessageID, "text", event.data.ordinal),
      event.data.text,
    )
    setChildFrame(child, update.key, {
      kind: "assistant",
      source: "assistant",
      text: event.data.text,
      phase: "progress",
      messageID: event.data.assistantMessageID,
      partID: update.partID,
    })
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.reasoning.started") {
    return
  }
  if (event.type === "session.reasoning.delta") {
    const update = child.fragments.delta(
      fragmentRef(event.data.assistantMessageID, "reasoning", event.data.ordinal),
      event.data.delta,
    )
    if (!update) return
    if (!deps.thinking) return
    setChildFrame(child, update.key, {
      kind: "reasoning",
      source: "reasoning",
      text: `Thinking: ${update.text}`,
      phase: "progress",
      messageID: event.data.assistantMessageID,
      partID: update.partID,
    })
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.reasoning.ended") {
    const update = child.fragments.end(
      fragmentRef(event.data.assistantMessageID, "reasoning", event.data.ordinal),
      event.data.text,
    )
    if (!deps.thinking) return
    setChildFrame(child, update.key, {
      kind: "reasoning",
      source: "reasoning",
      text: `Thinking: ${event.data.text}`,
      phase: "progress",
      messageID: event.data.assistantMessageID,
      partID: update.partID,
    })
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.tool.input.started") {
    if (child.finishedTools.has(sourceKey(event.data.assistantMessageID, event.data.id))) return
    applyChildTool(
      child,
      {
        type: "tool",
        id: event.data.id,
        name: event.data.name,
        state: { status: "streaming", input: "" },
        time: { created: event.created },
      },
      event.data.assistantMessageID,
      deps.directory,
    )
    return
  }
  if (event.type === "session.tool.input.delta" || event.type === "session.tool.input.ended") {
    const current = child.tools.get(sourceKey(event.data.assistantMessageID, event.data.id))
    if (current?.part.state.status !== "streaming") return
    applyChildTool(
      child,
      {
        ...current.part,
        state: {
          status: "streaming",
          input:
            event.type === "session.tool.input.ended" ? event.data.text : current.part.state.input + event.data.delta,
        },
      },
      event.data.assistantMessageID,
      deps.directory,
    )
    return
  }
  if (event.type === "session.tool.called") {
    const key = sourceKey(event.data.assistantMessageID, event.data.id)
    if (child.finishedTools.has(key)) return
    const current = child.tools.get(key)
    applyChildTool(
      child,
      {
        type: "tool",
        id: event.data.id,
        name: current?.part.name ?? "tool",
        executed: event.data.executed,
        native: event.data.native,
        state: { status: "running", input: event.data.input, metadata: {} },
        time: { created: current?.part.time.created ?? event.created, ran: event.created },
      },
      event.data.assistantMessageID,
      deps.directory,
    )
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.tool.progress") {
    const key = sourceKey(event.data.assistantMessageID, event.data.id)
    if (child.finishedTools.has(key)) return
    const current = child.tools.get(key)
    const part = current?.part
    applyChildTool(
      child,
      {
        type: "tool",
        id: event.data.id,
        name: part?.name ?? "tool",
        executed: part?.executed,
        native: part?.native,
        state: {
          status: "running",
          input: part && part.state.status !== "streaming" ? part.state.input : {},
          metadata: event.data.metadata,
        },
        time: {
          created: part?.time.created ?? event.created,
          ran: part?.time.ran ?? event.created,
        },
      },
      event.data.assistantMessageID,
      deps.directory,
    )
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.tool.success" || event.type === "session.tool.failed") {
    const key = sourceKey(event.data.assistantMessageID, event.data.id)
    if (child.finishedTools.has(key)) return
    const current = child.tools.get(key)
    const part = current?.part
    const failed = event.type === "session.tool.failed"
    applyChildTool(
      child,
      {
        type: "tool",
        id: event.data.id,
        name: part?.name ?? "tool",
        executed: event.data.executed,
        native: event.data.native ? { ...part?.native, ...event.data.native } : part?.native,
        state: failed
          ? {
              status: "error",
              input: part && part.state.status !== "streaming" ? part.state.input : {},
              metadata: event.data.metadata,
              content: event.data.content,
              error: event.data.error,
            }
          : {
              status: "completed",
              input: part && part.state.status !== "streaming" ? part.state.input : {},
              metadata: event.data.metadata,
              content: event.data.content,
            },
        time: {
          created: part?.time.created ?? event.created,
          ran: part?.time.ran,
          completed: event.created,
        },
      },
      event.data.assistantMessageID,
      deps.directory,
    )
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "permission.asked") {
    if (!child.permissions.some((item) => item.id === event.data.id))
      child.permissions.push(permissionTool(event.data, child.toolSources))
    deps.emit()
    return
  }
  if (event.type === "permission.replied") {
    child.permissions = child.permissions.filter((item) => item.id !== event.data.requestID)
    deps.emit()
    return
  }
  if (event.type === "form.created") {
    if (!child.forms.some((item) => item.id === event.data.form.id)) child.forms.push(event.data.form)
    deps.emit()
    return
  }
  if (event.type === "form.replied" || event.type === "form.cancelled") {
    child.forms = child.forms.filter((item) => item.id !== event.data.id)
    deps.emit()
    return
  }
  if (event.type === "session.step.ended") return
  if (event.type === "session.step.failed") {
    setChildFrame(child, `error:${event.data.assistantMessageID}`, {
      kind: "error",
      source: "system",
      text: event.data.error.message,
      phase: "start",
      messageID: event.data.assistantMessageID,
    })
    touchChild(child, event.created)
    deps.notifyDetail(child)
    return
  }
  if (event.type === "session.execution.started") {
    child.status = "running"
    touchChild(child, event.created)
    deps.emit()
    return
  }
  if (
    event.type === "session.execution.succeeded" ||
    event.type === "session.execution.failed" ||
    event.type === "session.execution.interrupted"
  ) {
    child.status =
      event.type === "session.execution.succeeded"
        ? "completed"
        : event.type === "session.execution.interrupted"
          ? "cancelled"
          : "error"
    touchChild(child, event.created)
    deps.emit()
  }
}

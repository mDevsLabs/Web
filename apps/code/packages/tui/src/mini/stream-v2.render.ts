// Message, user, image, and tool commit projection helpers for the mini v2 transport.
import type { SessionMessageAssistantTool, SessionMessageInfo, SessionMessageUser } from "@mdevs/mai-client/promise"
import { toolDisplayContent } from "../util/tool-display"
import { fragmentRef } from "./stream-v2.fragment"
import {
  compactionCommit,
  compactionError,
  compactionSummary,
  errorMessage,
  permissionSourceKey,
  shellCommit,
  shellTerminal,
  skillCommit,
  skillCommits,
  streamPartKey,
  type State,
  type StreamInput,
  type Wait,
} from "./stream-v2.helpers"
import { toolImageCommits, userImageCommits, type ImageCommit } from "./stream-v2.image"
import { toolCommit, toolFinalPhase } from "./stream-v2.subagent"
import { normalizeTool, toolOutputText } from "./tool"
import type { FooterPatch, FooterQueuedPrompt, StreamCommit } from "./types"

export function createStreamRenderer(deps: {
  input: StreamInput
  state: State
  write: (commits: StreamCommit[], patch?: Pick<FooterPatch, "phase" | "status" | "usage">) => void
  syncPending: () => void
  promoteWait: (wait: Wait, observed: boolean, messageID?: string) => void
  showTools: () => boolean
}) {
  const { input, state, write, syncPending, promoteWait, showTools } = deps

  const freshImages = (commits: ImageCommit[], render = true) =>
    commits.filter((commit) => {
      const key = streamPartKey(commit.messageID, commit.partID)
      if (state.imageIDs.has(key)) return false
      state.imageIDs.add(key)
      return render
    })

  const renderUser = (
    messageID: string,
    text: string,
    files: SessionMessageUser["files"],
    skills: FooterQueuedPrompt["skills"],
    render = true,
  ) => {
    const visible = state.messageIDs.has(messageID)
    state.messageIDs.add(messageID)
    const images = freshImages(userImageCommits(messageID, files), render)
    if (!render) return
    write([
      ...(!visible && showTools() ? skillCommits(messageID, skills) : []),
      ...(!visible && text.trim()
        ? [{ kind: "user", source: "system", text, phase: "start", messageID } as const]
        : []),
      ...images,
    ])
  }

  const sourcePending = (key: string) =>
    state.permissions.some(
      (request) =>
        request.source?.type === "tool" && permissionSourceKey(request.source.messageID, request.source.id) === key,
    )

  const pruneToolSources = () => {
    for (const key of state.toolSources.keys()) {
      if (!state.tools.has(key) && !sourcePending(key)) state.toolSources.delete(key)
    }
  }

  const rememberToolMessage = (messageID: string) => {
    state.toolMessages.add(messageID)
    state.quietText.delete(messageID)
  }

  const bufferQuietText = (messageID: string, partID: string, text: string, replace: boolean) => {
    if (!text || state.toolMessages.has(messageID)) return
    const parts = state.quietText.get(messageID) ?? []
    const current = parts.find((part) => part.partID === partID)
    if (current) {
      current.text = replace ? text : current.text + text
      return
    }
    parts.push({ partID, text })
    state.quietText.set(messageID, parts)
  }

  const flushQuietText = (messageID: string) => {
    const parts = state.quietText.get(messageID)
    state.quietText.delete(messageID)
    if (!parts || state.toolMessages.has(messageID)) return
    write(
      parts
        .filter((part) => part.text)
        .map((part) => ({
          kind: "assistant" as const,
          source: "assistant" as const,
          text: part.text,
          phase: "progress" as const,
          messageID,
          partID: part.partID,
        })),
    )
  }

  const renderTool = (messageID: string, item: SessionMessageAssistantTool, render = true) => {
    if (!showTools()) {
      rememberToolMessage(messageID)
      render = false
    }
    const part = normalizeTool(item)
    const key = permissionSourceKey(messageID, part.id)
    if (state.finishedTools.has(key)) {
      if (sourcePending(key)) state.toolSources.set(key, part)
      else state.toolSources.delete(key)
      return
    }
    state.toolSources.set(key, part)
    if (part.state.status === "streaming") {
      state.tools.set(key, { part, output: "", version: 0, started: false })
      return
    }
    const current = state.tools.get(key)
    const output = toolOutputText(part.name, toolDisplayContent(part.state))
    const prefix = current ? output.startsWith(current.output) : false
    const version = current && !prefix ? current.version + 1 : (current?.version ?? 0)
    const delta = current && prefix ? output.slice(current.output.length) : output
    if (part.state.status === "running") {
      const started = current?.started === true
      const ready = part.name !== "websearch" || typeof part.state.metadata.provider === "string"
      if (render && !started && ready)
        write([toolCommit(part, messageID, "start", undefined, input.location?.directory, version)], {
          phase: "running",
          status: `running ${part.name}`,
        })
      if (render && delta) write([toolCommit(part, messageID, "progress", delta, input.location?.directory, version)])
      state.tools.set(key, { part, output, version, started: started || (render && ready) })
      return
    }
    if (render && !current?.started)
      write([toolCommit(part, messageID, "start", undefined, input.location?.directory, version)])
    state.finishedTools.add(key)
    state.tools.delete(key)
    if (!sourcePending(key)) state.toolSources.delete(key)
    const images = freshImages(toolImageCommits(part, messageID), render)
    if (!render) return
    const phase = toolFinalPhase(part)
    if (part.state.status === "error" && delta)
      write([toolCommit(part, messageID, "progress", delta, input.location?.directory, version)])
    write([
      toolCommit(part, messageID, phase, phase === "progress" ? delta : undefined, input.location?.directory, version),
      ...images,
    ])
  }

  const renderMessage = (message: SessionMessageInfo, render: boolean) => {
    if (message.type === "user") {
      const waiting = state.wait?.messageID === message.id
      const admitted = state.admitted.delete(message.id)
      if (state.wait && (admitted || (waiting && state.wait.failureMessageID === message.id)))
        promoteWait(state.wait, false, message.id)
      if (state.pending.delete(message.id)) syncPending()
      state.promotedMessages.add(message.id)
      renderUser(message.id, message.text, message.files, message.skills, render)
      return
    }
    if (message.type === "skill") {
      if (state.wait?.messageID === message.id) promoteWait(state.wait, false)
      if (!render || !showTools() || state.skillMessages.has(message.id)) {
        state.skillMessages.add(message.id)
        return
      }
      state.skillMessages.add(message.id)
      write([skillCommit(message.id, message.name)])
      return
    }
    if (message.type === "shell") {
      state.shellCommands.set(message.shellID, message.command)
      if (state.shellWait?.messageID === message.id) state.shellWait.id = message.shellID
      const completed = message.time.completed !== undefined
      if (!render) {
        // Suppressed history: mark settled shells rendered so live redelivery
        // stays silent. A still-running shell stays unmarked and renders in
        // full when its live shell.ended event arrives.
        if (completed) {
          state.shellStarted.add(message.shellID)
          state.shellEnded.add(message.shellID)
        }
        return
      }
      if (!state.shellStarted.has(message.shellID)) {
        state.shellStarted.add(message.shellID)
        write([
          shellCommit(message.shellID, message.command, {
            text: "running shell",
            phase: "start",
            toolState: "running",
          }),
        ])
      }
      if (completed && message.output && !state.shellEnded.has(message.shellID)) {
        state.shellEnded.add(message.shellID)
        write(shellTerminal(message.shellID, message.command, message, message.output))
      }
      if (completed && state.shellWait?.id === message.shellID) state.shellWait.resolve()
      return
    }
    if (message.type === "compaction") {
      const visible = state.messageIDs.has(message.id)
      state.messageIDs.add(message.id)
      if (message.status === "running") state.activeCompaction = message.id
      if (message.status !== "running" && state.activeCompaction === message.id) state.activeCompaction = undefined
      if (visible) return
      if (message.status === "failed") {
        if (render && message.error.type !== "aborted")
          write([compactionCommit(message.id), compactionError(message.id, message.error.message)])
        return
      }
      const fragment = { messageID: message.id, partID: "compaction:summary" }
      const show = render || message.status === "running"
      state.fragments.project(fragment, message.summary, show)
      if (!show) return
      write([
        compactionCommit(message.id),
        ...(message.summary ? [compactionSummary(message.id, message.summary, "progress")] : []),
        ...(message.status === "completed" ? [compactionSummary(message.id, "", "final")] : []),
      ])
      return
    }
    if (message.type !== "assistant") return
    state.messageIDs.add(message.id)
    const hasTools = message.content.some((item) => item.type === "tool")
    if (hasTools) rememberToolMessage(message.id)
    let textOrdinal = 0
    let reasoningOrdinal = 0
    for (const item of message.content) {
      if (item.type === "text") {
        const fragment = fragmentRef(message.id, "text", textOrdinal++)
        const visible = render && (showTools() || !hasTools)
        const update = state.fragments.project(fragment, item.text, visible)
        if (visible && item.text.length > update.previous.length)
          write([
            {
              kind: "assistant",
              source: "assistant",
              text: item.text.slice(update.previous.length),
              phase: "progress",
              messageID: message.id,
              partID: fragment.partID,
            },
          ])
        continue
      }
      if (item.type === "reasoning") {
        const fragment = fragmentRef(message.id, "reasoning", reasoningOrdinal++)
        const update = state.fragments.project(fragment, item.text, render)
        if (render && input.thinking && item.text.length > update.previous.length)
          write([
            {
              kind: "reasoning",
              source: "reasoning",
              text: update.previous.length === 0 ? `Thinking: ${item.text}` : item.text.slice(update.previous.length),
              phase: "progress",
              messageID: message.id,
              partID: fragment.partID,
            },
          ])
        continue
      }
      renderTool(message.id, item, render)
    }
    if (message.error && !state.errors.has(message.id)) {
      state.errors.add(message.id)
      if (!render) return
      if (state.wait) state.wait.failureRendered = true
      write([
        {
          kind: "error",
          source: "system",
          text: errorMessage(message.error),
          phase: "start",
          messageID: message.id,
        },
      ])
    }
  }

  return {
    freshImages,
    renderUser,
    sourcePending,
    pruneToolSources,
    rememberToolMessage,
    bufferQuietText,
    flushQuietText,
    renderTool,
    renderMessage,
  }
}

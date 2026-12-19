import type { SessionMessageAssistantTool, SessionMessageUser, SessionInboxInfo } from "@mdevs/mai-client/promise"
import { fragmentRef } from "./stream-v2.fragment"
import { type ImageCommit } from "./stream-v2.image"
import { createSubagentTracker } from "./stream-v2.subagent"
import type { FooterPatch, StreamCommit } from "./types"

import {
  sessionID,
  sameLocation,
  globalForm,
  streamPartKey,
  permissionTool,
  shellCommit,
  shellTerminal,
  messageIDFromEvent,
  catalogEvents,
  skillCommit,
  compactionCommit,
  compactionSummary,
  compactionError,
  errorMessage,
  type PendingPrompt,
  type StreamInput,
  type Attempt,
  type State,
  type RunV2Event,
  type Wait,
} from "./stream-v2.helpers"

export type StreamApplyContext = {
  input: StreamInput
  state: State
  current: (attempt: Attempt) => boolean
  subagents: ReturnType<typeof createSubagentTracker>
  paintIdle: (status: string) => void
  write: (commits: StreamCommit[], patch?: Pick<FooterPatch, "phase" | "status" | "usage">) => void
  syncPending: () => void
  freshImages: (commits: ImageCommit[], render?: boolean) => ImageCommit[]
  renderUser: (
    messageID: string,
    text: string,
    files: SessionMessageUser["files"],
    skills: PendingPrompt["skills"],
    render?: boolean,
  ) => void
  mergePending: (item: SessionInboxInfo) => void
  promoteWait: (wait: Wait, observed: boolean, messageID?: string) => void
  syncBlockers: () => void
  pruneToolSources: () => void
  showTools: () => boolean
  rememberToolMessage: (messageID: string) => void
  bufferQuietText: (messageID: string, partID: string, text: string, replace: boolean) => void
  flushQuietText: (messageID: string) => void
  renderTool: (messageID: string, item: SessionMessageAssistantTool, render?: boolean) => void
  refreshCatalog: (attempt: Attempt) => Promise<void> | void
}

export function createStreamEventApplier(ctx: StreamApplyContext) {
  const {
    input,
    state,
    current,
    subagents,
    paintIdle,
    write,
    syncPending,
    renderUser,
    mergePending,
    promoteWait,
    syncBlockers,
    pruneToolSources,
    showTools,
    bufferQuietText,
    flushQuietText,
    renderTool,
    refreshCatalog,
  } = ctx

  const apply = (attempt: Attempt, event: RunV2Event) => {
    if (!current(attempt)) return
    const client = attempt.client
    if (catalogEvents.has(event.type)) {
      if (input.location && event.location && event.location.directory !== input.location.directory) return
      void refreshCatalog(attempt)
      return
    }
    const source = sessionID(event)
    if (
      source === "global" &&
      (event.type === "form.created" || event.type === "form.replied" || event.type === "form.cancelled")
    ) {
      if (!sameLocation(event.location, input.location)) return
      if (event.type === "form.created") {
        if (!state.globalForms.some((item) => item.id === event.data.form.id))
          state.globalForms.push(globalForm(event.data.form, event.location!))
      } else {
        state.globalForms = state.globalForms.filter((item) => item.id !== event.data.id)
      }
      syncBlockers()
      return
    }
    if (source !== input.sessionID) {
      if (source) subagents.foreign(client, source, event, attempt.signal)
      return
    }
    input.trace?.write("recv.event", event)
    subagents.main(client, event, attempt.signal)
    if (event.type === "session.renamed") {
      input.onSessionTitle?.(event.data.title)
      return
    }
    if (event.type === "session.inbox.enqueued") {
      if (event.data.item.type !== "user") return
      mergePending({
        id: event.data.inboxID,
        sessionID: event.data.sessionID,
        time: { created: event.created },
        ...event.data.item,
      })
      return
    }
    if (event.type === "session.inbox.delivered") {
      if (state.wait) promoteWait(state.wait, true, event.data.inboxID)
      state.admitted.delete(event.data.inboxID)
      state.promotedMessages.add(event.data.inboxID)
      const pending = state.pending.get(event.data.inboxID)
      state.pending.delete(event.data.inboxID)
      syncPending()
      if (pending) renderUser(pending.messageID, pending.prompt.text, pending.files, pending.skills)
      write([], { phase: "running", status: "waiting for assistant" })
      return
    }
    if (event.type === "session.inbox.delivery.changed") {
      const pending = state.pending.get(event.data.inboxID)
      if (!pending) return
      state.pending.set(event.data.inboxID, { ...pending, delivery: event.data.delivery })
      syncPending()
      return
    }
    if (event.type === "session.inbox.cancelled") {
      state.admitted.delete(event.data.inboxID)
      if (state.pending.delete(event.data.inboxID)) syncPending()
      return
    }
    if (event.type === "session.step.started") {
      state.stepModel = { providerID: event.data.model.providerID, modelID: event.data.model.id }
      write([], { phase: "running", status: "assistant responding" })
      return
    }
    if (event.type === "session.skill.activated") {
      const messageID = messageIDFromEvent(event.id)
      if (state.wait?.messageID === messageID) promoteWait(state.wait, true)
      if (state.skillMessages.has(messageID)) return
      state.skillMessages.add(messageID)
      if (showTools()) write([skillCommit(messageID, event.data.name)])
      return
    }
    if (event.type === "session.compaction.started") {
      const messageID = event.data.inputID ?? messageIDFromEvent(event.id)
      state.activeCompaction = messageID
      if (state.messageIDs.has(messageID)) return
      state.messageIDs.add(messageID)
      write([compactionCommit(messageID)], { phase: "running", status: "compacting session" })
      return
    }
    if (event.type === "session.compaction.delta") {
      if (!state.activeCompaction) return
      const fragment = { messageID: state.activeCompaction, partID: "compaction:summary" }
      if (!state.fragments.delta(fragment, event.data.text)) return
      write([compactionSummary(state.activeCompaction, event.data.text, "progress")])
      return
    }
    if (event.type === "session.compaction.ended") {
      if (!state.activeCompaction) return
      const messageID = state.activeCompaction
      state.activeCompaction = undefined
      const update = state.fragments.end({ messageID, partID: "compaction:summary" }, event.data.text)
      write([
        ...(event.data.text.length > update.previous.length
          ? [compactionSummary(messageID, event.data.text.slice(update.previous.length), "progress")]
          : []),
        compactionSummary(messageID, "", "final"),
      ])
      return
    }
    if (event.type === "session.compaction.failed") {
      if (!state.activeCompaction) return
      const messageID = state.activeCompaction
      state.activeCompaction = undefined
      if (event.data.error.type === "aborted") {
        write([compactionSummary(messageID, "", "final")])
        return
      }
      write([compactionSummary(messageID, "", "final"), compactionError(messageID, event.data.error.message)])
      return
    }
    if (event.type === "session.shell.started") {
      state.shellCommands.set(event.data.shell.id, event.data.shell.command)
      const wait = state.shellWait
      if (wait?.eventID === event.id) wait.id = event.data.shell.id
      if (state.shellStarted.has(event.data.shell.id)) return
      state.shellStarted.add(event.data.shell.id)
      write(
        [
          shellCommit(event.data.shell.id, event.data.shell.command, {
            text: "running shell",
            phase: "start",
            toolState: "running",
          }),
        ],
        {
          phase: "running",
          status: "running shell",
        },
      )
      return
    }
    if (event.type === "session.shell.ended") {
      const command = state.shellCommands.get(event.data.shell.id) ?? event.data.shell.command
      const commits: StreamCommit[] = []
      if (!state.shellStarted.has(event.data.shell.id)) {
        state.shellStarted.add(event.data.shell.id)
        if (command)
          commits.push(
            shellCommit(event.data.shell.id, command, { text: "running shell", phase: "start", toolState: "running" }),
          )
      }
      if (!state.shellEnded.has(event.data.shell.id)) {
        state.shellEnded.add(event.data.shell.id)
        commits.push(...shellTerminal(event.data.shell.id, command, event.data.shell, event.data.output))
      }
      const wait = state.shellWait
      const owned = wait?.id === event.data.shell.id
      write(commits, owned || state.wait || state.shellWait ? undefined : { phase: "idle", status: "" })
      if (owned) wait.resolve()
      return
    }
    if (event.type === "session.text.started") {
      return
    }
    if (event.type === "session.text.delta") {
      const fragment = fragmentRef(event.data.assistantMessageID, "text", event.data.ordinal)
      if (!state.fragments.delta(fragment, event.data.delta)) return
      if (!showTools()) {
        bufferQuietText(event.data.assistantMessageID, fragment.partID, event.data.delta, false)
        return
      }
      write([
        {
          kind: "assistant",
          source: "assistant",
          text: event.data.delta,
          phase: "progress",
          messageID: event.data.assistantMessageID,
          partID: fragment.partID,
        },
      ])
      return
    }
    if (event.type === "session.text.ended") {
      const update = state.fragments.end(
        fragmentRef(event.data.assistantMessageID, "text", event.data.ordinal),
        event.data.text,
      )
      if (!showTools()) {
        bufferQuietText(event.data.assistantMessageID, update.partID, event.data.text, true)
        return
      }
      if (event.data.text.length > update.previous.length)
        write([
          {
            kind: "assistant",
            source: "assistant",
            text: event.data.text.slice(update.previous.length),
            phase: "progress",
            messageID: event.data.assistantMessageID,
            partID: update.partID,
          },
        ])
      return
    }
    if (event.type === "session.reasoning.started") {
      return
    }
    if (event.type === "session.reasoning.delta") {
      const update = state.fragments.delta(
        fragmentRef(event.data.assistantMessageID, "reasoning", event.data.ordinal),
        event.data.delta,
      )
      if (!update) return
      if (input.thinking)
        write([
          {
            kind: "reasoning",
            source: "reasoning",
            text: update.previous ? event.data.delta : `Thinking: ${event.data.delta}`,
            phase: "progress",
            messageID: event.data.assistantMessageID,
            partID: update.partID,
          },
        ])
      return
    }
    if (event.type === "session.reasoning.ended") {
      const update = state.fragments.end(
        fragmentRef(event.data.assistantMessageID, "reasoning", event.data.ordinal),
        event.data.text,
      )
      if (input.thinking && event.data.text.length > update.previous.length)
        write([
          {
            kind: "reasoning",
            source: "reasoning",
            text: update.previous ? event.data.text.slice(update.previous.length) : `Thinking: ${event.data.text}`,
            phase: "progress",
            messageID: event.data.assistantMessageID,
            partID: update.partID,
          },
        ])
      return
    }
    if (event.type === "session.tool.input.started") {
      renderTool(event.data.assistantMessageID, {
        type: "tool",
        id: event.data.id,
        name: event.data.name,
        state: { status: "streaming", input: "" },
        time: { created: event.created },
      })
      return
    }
    if (event.type === "session.tool.input.delta" || event.type === "session.tool.input.ended") {
      const current = state.tools.get(streamPartKey(event.data.assistantMessageID, event.data.id))
      if (current?.part.state.status !== "streaming") return
      renderTool(event.data.assistantMessageID, {
        ...current.part,
        state: {
          status: "streaming",
          input:
            event.type === "session.tool.input.ended" ? event.data.text : current.part.state.input + event.data.delta,
        },
      })
      return
    }
    if (event.type === "session.tool.called") {
      const key = streamPartKey(event.data.assistantMessageID, event.data.id)
      if (state.finishedTools.has(key)) return
      const current = state.tools.get(key)
      const item: SessionMessageAssistantTool = {
        type: "tool",
        id: event.data.id,
        name: current?.part.name ?? "tool",
        executed: event.data.executed,
        native: event.data.native,
        state: { status: "running", input: event.data.input, metadata: {} },
        time: { created: current?.part.time.created ?? event.created, ran: event.created },
      }
      renderTool(event.data.assistantMessageID, item)
      return
    }
    if (event.type === "session.tool.progress") {
      const key = streamPartKey(event.data.assistantMessageID, event.data.id)
      if (state.finishedTools.has(key)) return
      const current = state.tools.get(key)
      const part = current?.part
      renderTool(event.data.assistantMessageID, {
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
        time: { created: part?.time.created ?? event.created, ran: part?.time.ran ?? event.created },
      })
      return
    }
    if (event.type === "session.tool.success" || event.type === "session.tool.failed") {
      const current = state.tools.get(streamPartKey(event.data.assistantMessageID, event.data.id))
      const part = current?.part
      const failed = event.type === "session.tool.failed"
      const item: SessionMessageAssistantTool = {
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
        time: { created: part?.time.created ?? event.created, ran: part?.time.ran, completed: event.created },
      }
      renderTool(event.data.assistantMessageID, item)
      return
    }
    if (event.type === "permission.asked") {
      if (!state.permissions.some((item) => item.id === event.data.id))
        state.permissions.push(permissionTool(event.data, state.toolSources))
      syncBlockers()
      return
    }
    if (event.type === "permission.replied") {
      state.permissions = state.permissions.filter((item) => item.id !== event.data.requestID)
      pruneToolSources()
      syncBlockers()
      return
    }
    if (event.type === "form.created") {
      if (!state.forms.some((item) => item.id === event.data.form.id)) state.forms.push(event.data.form)
      syncBlockers()
      return
    }
    if (event.type === "form.replied" || event.type === "form.cancelled") {
      state.forms = state.forms.filter((item) => item.id !== event.data.id)
      syncBlockers()
      return
    }
    if (event.type === "session.step.ended") {
      const total =
        event.data.tokens.input +
        event.data.tokens.output +
        event.data.tokens.reasoning +
        event.data.tokens.cache.read +
        event.data.tokens.cache.write
      const limit = state.stepModel ? input.contextLimit?.(state.stepModel) : undefined
      state.stepModel = undefined
      if (!showTools()) flushQuietText(event.data.assistantMessageID)
      write([], {
        usage:
          total > 0 || event.data.cost
            ? {
                tokens: total,
                percent: limit ? Math.round((total / limit) * 100) : undefined,
                cost: event.data.cost || undefined,
              }
            : undefined,
      })
      return
    }
    if (event.type === "session.step.failed") {
      state.stepModel = undefined
      if (!showTools()) flushQuietText(event.data.assistantMessageID)
      const rendered = state.errors.has(event.data.assistantMessageID)
      state.errors.add(event.data.assistantMessageID)
      if (state.wait) state.wait.failureRendered = true
      if (rendered) return
      write([
        {
          kind: "error",
          source: "system",
          text: errorMessage(event.data.error),
          phase: "start",
          messageID: event.data.assistantMessageID,
        },
      ])
      return
    }
    if (event.type === "session.execution.started") {
      state.executionEpoch++
      state.rootActive = true
      write([], { phase: "running" })
      return
    }
    if (
      event.type === "session.execution.succeeded" ||
      event.type === "session.execution.failed" ||
      event.type === "session.execution.interrupted"
    ) {
      state.executionEpoch++
      if (!showTools()) for (const messageID of [...state.quietText.keys()]) flushQuietText(messageID)
      paintIdle("")
      const current = state.wait
      if (!current) return
      if (current.interrupted && event.type === "session.execution.interrupted" && event.data.reason === "user") {
        return
      }
      if (event.type === "session.execution.failed") {
        if (!current.failureRendered) current.terminalError = new Error(errorMessage(event.data.error))
        return
      }
      if (event.type === "session.execution.interrupted") {
        current.terminalError = new Error(`Session interrupted: ${event.data.reason}`)
      }
    }
  }

  return apply
}

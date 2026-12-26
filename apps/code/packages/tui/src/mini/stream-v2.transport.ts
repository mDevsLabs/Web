import type {
  MaiCodeClient,
  PermissionRequest,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  SessionMessageUser,
  SessionInboxInfo,
} from "@mdevs/mai-client/promise"
import { ClientError } from "@mdevs/mai-client/promise"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { blockerStatus, pickBlockerView } from "./session-data"
import { writeSessionOutput } from "./stream"
import { createFragmentReconciler, fragmentRef } from "./stream-v2.fragment"
import { toolImageCommits, userImageCommits, type ImageCommit } from "./stream-v2.image"
import { createSubagentTracker, toolCommit, toolFinalPhase } from "./stream-v2.subagent"
import { normalizeTool, toolOutputText } from "./tool"
import { toolDisplayContent } from "../util/tool-display"
import type { FooterPatch, FooterQueuedPrompt, RunDelivery, StreamCommit } from "./types"

import {
  formatUnknownError,
  globalForm,
  errorMessage,
  pendingPrompt,
  wait,
  nextEvent,
  prepareAttachments,
  promptAgents,
  promptSkills,
  streamPartKey,
  permissionSourceKey,
  permissionTool,
  shellCommit,
  shellTerminal,
  eventIDFromMessage,
  replayedTypes,
  SHELL_OUTPUT_GRACE_MS,
  skillCommit,
  skillCommits,
  compactionCommit,
  compactionSummary,
  compactionError,
  resolveSelectedModel,
  type StreamInput,
  type SessionTurnInput,
  type SessionResizeReplayInput,
  type SessionTransport,
  type Wait,
  type ShellWait,
  type RunV2Event,
  type Attempt,
  type State,
} from "./stream-v2.helpers"
import { createStreamEventApplier } from "./stream-v2.events"

export {
  formatUnknownError,
  type SessionTurnInput,
  type SessionResizeReplayInput,
  type SessionTransport,
} from "./stream-v2.helpers"

export async function createSessionTransport(input: StreamInput): Promise<SessionTransport> {
  const controller = new AbortController()
  let sdk = input.sdk
  let generation = 0
  let activeAttempt: Attempt | undefined
  let settlementClient: MaiCodeClient | undefined
  input.signal?.addEventListener("abort", () => controller.abort(), { once: true })
  const state: State = {
    permissions: [],
    forms: [],
    globalForms: [],
    view: { type: "prompt" },
    messageIDs: new Set(),
    promotedMessages: new Set(),
    imageIDs: new Set(),
    fragments: createFragmentReconciler(),
    tools: new Map(),
    toolSources: new Map(),
    finishedTools: new Set(),
    toolMessages: new Set(),
    quietText: new Map(),
    skillMessages: new Set(),
    shellCommands: new Map(),
    shellStarted: new Set(),
    shellEnded: new Set(),
    connected: false,
    closed: false,
    initial: true,
    rootActive: false,
    executionEpoch: 0,
    errors: new Set(),
    pending: new Map(),
    admitted: new Set(),
    stepModel: undefined,
  }
  let readyResolve!: () => void
  let readyReject!: (error: unknown) => void
  const ready = new Promise<void>((resolve, reject) => {
    readyResolve = resolve
    readyReject = reject
  })
  const abortReady = () => readyReject(new Error("Mini closed before the event stream connected"))
  controller.signal.addEventListener("abort", abortReady, { once: true })
  const offFooterClose = input.footer.onClose(() => controller.abort())
  const waitUntilConnected = async (signal?: AbortSignal) => {
    const abort = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    while (!state.connected) {
      if (state.closed || controller.signal.aborted || input.footer.isClosed || signal?.aborted)
        throw new Error("Event stream aborted")
      await wait(25, abort)
    }
  }
  const current = (attempt: Attempt) =>
    !state.closed &&
    !controller.signal.aborted &&
    !attempt.signal.aborted &&
    attempt.generation === generation &&
    attempt.client === sdk

  const subagents = createSubagentTracker({
    sessionID: input.sessionID,
    thinking: input.thinking,
    directory: input.location?.directory,
    signal: controller.signal,
    emit: () => {
      if (state.closed || input.footer.isClosed) return
      const snapshot = subagents.snapshot()
      writeSessionOutput(
        { footer: input.footer, trace: input.trace },
        { commits: [], updates: [{ type: "stream.subagent", state: snapshot }] },
      )
      syncBlockers()
    },
  })
  controller.signal.addEventListener("abort", () => subagents.close(), { once: true })

  // The one "go idle" transition, shared by settlement, terminal events, and the
  // interrupt ack so the flag and the paint cannot drift apart.
  const paintIdle = (status: string) => {
    state.rootActive = false
    write([], { phase: "idle", status })
  }

  const write = (commits: StreamCommit[], patch?: Pick<FooterPatch, "phase" | "status" | "usage">) => {
    if (state.closed || controller.signal.aborted || input.footer.isClosed) return
    if (!state.initial && state.buffered === undefined)
      commits.forEach((commit) => {
        if (!commit.messageID || !commit.partID || (commit.kind !== "assistant" && commit.kind !== "reasoning")) {
          input.onCommit?.(commit)
          return
        }
        const text = state.fragments.value({ messageID: commit.messageID, partID: commit.partID })
        input.onCommit?.({
          ...commit,
          text: commit.kind === "reasoning" && text ? `Thinking: ${text}` : (text ?? commit.text),
        })
      })
    writeSessionOutput(
      { footer: input.footer, trace: input.trace },
      { commits, updates: patch ? [{ type: "stream.patch", patch }] : undefined },
    )
  }

  let syncedPending: string[] | undefined
  const syncPending = () => {
    const prompts = [...state.pending.values()]
    const ids = prompts.map((item) => `${item.messageID}:${item.delivery}`)
    if (syncedPending?.length === ids.length && syncedPending.every((id, index) => id === ids[index])) return
    syncedPending = ids
    input.trace?.write("ui.patch", { pending: prompts.length })
    input.footer.event({ type: "queued.prompts", prompts })
  }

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

  const mergePending = (item: SessionInboxInfo) => {
    const prompt = pendingPrompt(item)
    if (!prompt) return
    if (state.promotedMessages.has(prompt.messageID)) {
      renderUser(prompt.messageID, prompt.prompt.text, prompt.files, prompt.skills)
      return
    }
    state.admitted.add(prompt.messageID)
    state.pending.set(prompt.messageID, prompt)
    syncPending()
  }

  const promoteWait = (wait: Wait, observed: boolean, messageID = wait.messageID) => {
    const transition = messageID !== wait.failureMessageID || (observed ? !wait.promotionObserved : !wait.promoted)
    wait.promoted = true
    if (observed) wait.promotionObserved = true
    if (!transition) return
    wait.failureMessageID = messageID
    wait.failureRendered = false
    wait.terminalError = undefined
  }

  const syncBlockers = () => {
    if (state.closed || controller.signal.aborted || input.footer.isClosed) return
    const descendant = subagents.snapshot()
    const next = pickBlockerView({
      permission: state.permissions[0] ?? descendant.permissions[0],
      form: state.forms[0] ?? descendant.forms[0] ?? state.globalForms[0],
    })
    if (next.type === "prompt" && state.view.type === "prompt") return
    if (next.type !== "prompt" && state.view.type === next.type && next.request.id === state.view.request.id) return
    state.view = next
    writeSessionOutput(
      { footer: input.footer, trace: input.trace },
      {
        commits: [],
        updates: [
          {
            type: "stream.patch",
            patch:
              next.type === "prompt"
                ? { phase: state.rootActive ? "running" : "idle", status: blockerStatus(next) }
                : { status: blockerStatus(next) },
          },
          { type: "stream.view", view: next },
        ],
      },
    )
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

  const showTools = () => input.tools !== false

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

  const projectedMessages = async (client: MaiCodeClient, signal: AbortSignal) => {
    const limit = input.replayLimit ?? 200
    const listed: SessionMessageInfo[] = []
    let cursor: string | undefined
    while (true) {
      const size = Math.min(limit - listed.length, 200)
      const page = await client.message.list(
        cursor
          ? { sessionID: input.sessionID, limit: size, cursor }
          : { sessionID: input.sessionID, limit: size, order: "desc" },
        { signal },
      )
      listed.push(...page.data.filter((message) => replayedTypes.has(message.type)))
      if (listed.length >= limit || page.data.length < size || !page.cursor.next) return listed.toReversed()
      cursor = page.cursor.next
    }
  }

  const waitForSession = async (initial: MaiCodeClient) => {
    let client = initial
    while (true) {
      try {
        await client.experimental.session.wait({ sessionID: input.sessionID }, { signal: controller.signal })
        return client
      } catch (error) {
        // session.wait is a long poll that only answers once the session settles, so a dropped
        // connection or a client-side request deadline ends this waiter, not the session.
        if (controller.signal.aborted || !(error instanceof ClientError) || error.reason !== "Transport") throw error
        input.trace?.write("recv.wait.retry", { error: formatUnknownError(error) })
        await wait(250, controller.signal)
        await waitUntilConnected()
        client = sdk
      }
    }
  }

  const settleSession = async (initial: MaiCodeClient) => {
    const client = await waitForSession(initial)
    for (const message of await projectedMessages(client, controller.signal)) renderMessage(message, true)
    paintIdle(blockerStatus(state.view))
    await input.footer.idle()
  }

  const resolvePermissionSources = async (
    client: MaiCodeClient,
    permissions: PermissionRequest[],
    attempt: Attempt,
  ) => {
    const pending = new Set(
      permissions.flatMap((request) =>
        request.source?.type === "tool" ? [permissionSourceKey(request.source.messageID, request.source.id)] : [],
      ),
    )
    const messageIDs = [
      ...new Set(
        permissions.flatMap((request) => {
          if (request.source?.type !== "tool") return []
          const key = permissionSourceKey(request.source.messageID, request.source.id)
          return state.toolSources.has(key) ? [] : [request.source.messageID]
        }),
      ),
    ]
    const messages = await Promise.allSettled(
      messageIDs.map((messageID) =>
        client.session.message.get({ sessionID: input.sessionID, messageID }, { signal: attempt.signal }),
      ),
    )
    if (!current(attempt)) return permissions
    for (const result of messages) {
      if (result.status !== "fulfilled" || result.value.type !== "assistant") continue
      for (const item of result.value.content) {
        if (item.type !== "tool") continue
        const key = permissionSourceKey(result.value.id, item.id)
        if (pending.has(key)) state.toolSources.set(key, normalizeTool(item))
      }
    }
    return permissions.map((request) => permissionTool(request, state.toolSources))
  }

  const hydrate = async (attempt: Attempt, next: { render: boolean; reconnect?: boolean }) => {
    const client = attempt.client
    const options = { signal: attempt.signal }
    const [projected, pending, permissions, forms, globals, active] = await Promise.all([
      projectedMessages(client, attempt.signal),
      client.session.inbox.list({ sessionID: input.sessionID }, options),
      client.permission.list({ sessionID: input.sessionID }, options),
      client.session.form.list({ sessionID: input.sessionID }, options),
      input.location
        ? client.form.list(
            {
              location: { directory: input.location.directory },
            },
            options,
          )
        : Promise.resolve(undefined),
      client.session.active(options),
    ])
    if (!current(attempt)) return
    state.pending = new Map(
      pending.flatMap((item) => {
        const prompt = pendingPrompt(item)
        return prompt ? [[prompt.messageID, prompt] as const] : []
      }),
    )
    syncPending()
    state.permissions = permissions
    pruneToolSources()
    for (const message of projected) renderMessage(message, next.render)
    state.permissions = await resolvePermissionSources(client, permissions, attempt)
    if (!current(attempt)) return
    pruneToolSources()
    state.forms = forms
    state.globalForms = globals
      ? globals.data.filter((form) => form.sessionID === "global").map((form) => globalForm(form, globals.location))
      : []
    state.rootActive = input.sessionID in active
    syncBlockers()
    await subagents.hydrate({
      sdk: client,
      messages: [...projected],
      active,
      signal: attempt.signal,
      reconnect: next.reconnect,
    })
    if (!current(attempt)) return
    write([], {
      phase: state.rootActive ? "running" : "idle",
      status: state.rootActive ? "assistant responding" : blockerStatus(state.view),
    })
    if (!state.rootActive && !next.reconnect) await input.footer.idle()
    if (!current(attempt)) return
  }

  const catalogRefreshes = new Map<number, Set<Promise<void>>>()
  const refreshCatalog = (attempt: Attempt) => {
    if (!current(attempt)) return Promise.resolve()
    const task = Promise.resolve(input.onCatalogRefresh?.(attempt.signal))
      .then(() => {})
      .catch(() => {})
    const refreshes = catalogRefreshes.get(attempt.generation) ?? new Set()
    refreshes.add(task)
    catalogRefreshes.set(attempt.generation, refreshes)
    void task.finally(() => {
      refreshes.delete(task)
      if (refreshes.size === 0 && catalogRefreshes.get(attempt.generation) === refreshes)
        catalogRefreshes.delete(attempt.generation)
    })
    return task
  }

  const apply = createStreamEventApplier({
    input,
    state,
    current,
    subagents,
    paintIdle,
    write,
    syncPending,
    freshImages,
    renderUser,
    mergePending,
    promoteWait,
    syncBlockers,
    pruneToolSources,
    showTools,
    rememberToolMessage,
    bufferQuietText,
    flushQuietText,
    renderTool,
    refreshCatalog,
  })

  const receive = (attempt: Attempt, event: RunV2Event) => {
    if (!current(attempt)) return
    if (state.buffered?.attempt === attempt) {
      state.buffered.events.push(event)
      return
    }
    apply(attempt, event)
  }

  const hydration = new Map<number, Promise<void>>()
  const serializeHydration = <A>(attempt: Attempt, run: () => Promise<A>) => {
    const previous = hydration.get(attempt.generation) ?? Promise.resolve()
    const task = previous.then(run, run)
    const tail = task.then(
      () => {},
      () => {},
    )
    hydration.set(attempt.generation, tail)
    void tail.then(() => {
      if (hydration.get(attempt.generation) === tail) hydration.delete(attempt.generation)
    })
    return task
  }
  const settleHydration = async () => {
    while (hydration.size > 0) await Promise.all(hydration.values())
  }

  const settleCatalogRefreshes = async () => {
    while (catalogRefreshes.size > 0)
      await Promise.all([...catalogRefreshes.values()].flatMap((refreshes) => [...refreshes]))
  }

  const connect = async () => {
    while (!controller.signal.aborted && !input.footer.isClosed) {
      const client = sdk
      const error = await (async () => {
        const connection = new AbortController()
        const abortConnection = () => connection.abort()
        controller.signal.addEventListener("abort", abortConnection, { once: true })
        const attempt = { client, signal: connection.signal, generation: ++generation }
        const stream = client.event.subscribe({ signal: connection.signal })[Symbol.asyncIterator]()
        activeAttempt = attempt
        try {
          const first = await nextEvent(stream, connection.signal)
          if (first.done || first.value.type !== "server.connected") throw new Error("Event stream disconnected")
          const buffered: RunV2Event[] = []
          let booting = true
          const consume = (async () => {
            while (true) {
              const next = await nextEvent(stream, connection.signal)
              if (next.done) throw new Error("Event stream disconnected")
              if (booting) buffered.push(next.value)
              else receive(attempt, next.value)
            }
          })()
          await Promise.race([
            serializeHydration(attempt, () =>
              hydrate(attempt, {
                render: state.initial ? input.replay === true : true,
                reconnect: !state.initial,
              }),
            ),
            consume,
          ])
          if (!current(attempt)) throw new Error("Event stream disconnected")
          state.initial = false
          for (const event of buffered.splice(0)) apply(attempt, event)
          if (!current(attempt)) throw new Error("Event stream disconnected")
          booting = false
          state.connected = true
          readyResolve()
          void refreshCatalog(attempt)
          await consume
        } finally {
          connection.abort()
          if (activeAttempt === attempt) activeAttempt = undefined
          if (state.buffered?.attempt === attempt) state.buffered = undefined
          if (generation === attempt.generation) generation++
          controller.signal.removeEventListener("abort", abortConnection)
          void stream.return?.(undefined).catch(() => {})
        }
      })().catch((error) => error)
      state.connected = false
      if (controller.signal.aborted || input.footer.isClosed) return
      input.trace?.write("recv.reconnect", { error: formatUnknownError(error) })
      write([], { phase: "running", status: "reconnecting" })
      if (input.reconnect) {
        try {
          const next = await input.reconnect(controller.signal)
          if (controller.signal.aborted || input.footer.isClosed) return
          sdk = next
          input.onClient?.(next)
        } catch (resolveError) {
          if (controller.signal.aborted || input.footer.isClosed) return
          input.trace?.write("recv.reresolve", { error: formatUnknownError(resolveError) })
        }
      }
      await wait(250, controller.signal)
    }
  }
  const connection = connect()
  try {
    await ready
  } catch (error) {
    offFooterClose()
    controller.abort()
    await connection.catch(() => {})
    await settleHydration()
    await settleCatalogRefreshes()
    await subagents.ready()
    throw error
  } finally {
    controller.signal.removeEventListener("abort", abortReady)
  }

  const runShellTurn = async (next: SessionTurnInput) => {
    if (state.wait || state.shellWait) throw new Error("prompt already running")
    await waitUntilConnected(next.signal)
    const client = sdk
    const abort = new AbortController()
    const onAbort = () => abort.abort()
    next.signal?.addEventListener("abort", onAbort, { once: true })
    let rendered!: () => void
    const output = new Promise<void>((resolve) => {
      rendered = resolve
    })
    const messageID = SessionMessage.ID.create()
    const eventID = eventIDFromMessage(messageID)
    const active: ShellWait = {
      eventID,
      messageID,
      resolve: rendered,
      abort: () => abort.abort(),
    }
    state.shellWait = active
    input.trace?.write("send.shell", { sessionID: input.sessionID, id: messageID, command: next.prompt.text })
    write([], { phase: "running", status: "running shell" })
    try {
      await client.session.shell(
        { sessionID: input.sessionID, id: messageID, command: next.prompt.text },
        { signal: abort.signal },
      )
      await Promise.race([output, wait(SHELL_OUTPUT_GRACE_MS, abort.signal)])
    } catch (error) {
      if (abort.signal.aborted) return
      throw error
    } finally {
      next.signal?.removeEventListener("abort", onAbort)
      if (state.shellWait === active) state.shellWait = undefined
    }
  }

  // Prompt-shaped turns complete through the process-local idle fence. Live
  // lifecycle events remain presentation and best-effort outcome metadata.
  const runTurnWait = async (
    next: SessionTurnInput,
    messageID: string,
    client: MaiCodeClient,
    send: () => Promise<SessionInboxInfo | void>,
    onAdmitted?: () => void,
  ) => {
    const active: Wait = {
      messageID,
      failureMessageID: messageID,
      promoted: false,
      promotionObserved: false,
      interrupted: false,
      failureRendered: false,
    }
    state.wait = active
    const interrupt = () => {
      active.interrupted = true
      void sdk.session.interrupt({ sessionID: input.sessionID, resume: true }).catch(() => {})
    }
    next.signal?.addEventListener("abort", interrupt, { once: true })
    try {
      const admitted = await send()
      if (admitted) mergePending(admitted)
      onAdmitted?.()
      await settleSession(client)
      if (active.terminalError && !active.failureRendered)
        write([
          {
            kind: "error",
            source: "system",
            text: active.terminalError.message,
            phase: "start",
            messageID: active.failureMessageID,
          },
        ])
    } catch (error) {
      if (next.signal?.aborted) return
      throw error
    } finally {
      next.signal?.removeEventListener("abort", interrupt)
      if (state.wait === active) state.wait = undefined
    }
  }

  const performResizeReplay = async (attempt: Attempt, next: SessionResizeReplayInput) => {
    if (!input.replay || !state.connected || !current(attempt) || state.closed || input.footer.isClosed) return false
    const localRows = next.localRows()
    const buffered: RunV2Event[] = []
    const replayBuffer = { attempt, events: buffered }
    let failure: unknown
    let reset = false
    state.buffered = replayBuffer
    try {
      await input.footer.idle()
      if (!current(attempt)) return false
      await next.reset()
      if (!current(attempt)) return false
      reset = true
      state.messageIDs.clear()
      state.imageIDs.clear()
      state.fragments.clear()
      state.tools.clear()
      state.toolSources.clear()
      state.finishedTools.clear()
      state.toolMessages.clear()
      state.quietText.clear()
      state.skillMessages.clear()
      state.shellCommands.clear()
      state.shellStarted.clear()
      state.activeCompaction = undefined
      state.shellEnded.clear()
      state.errors.clear()
      await hydrate(attempt, { render: true })
    } catch (error) {
      failure = error
    } finally {
      if (state.buffered === replayBuffer) state.buffered = undefined
    }
    if (!current(attempt)) return false
    try {
      if (reset) {
        for (const row of localRows) {
          if (row.commit.image && row.commit.messageID && row.commit.partID) {
            const key = streamPartKey(row.commit.messageID, row.commit.partID)
            if (state.imageIDs.has(key)) continue
            state.imageIDs.add(key)
            input.footer.append(row.commit)
            continue
          }
          if (
            row.commit.messageID &&
            row.commit.partID &&
            (row.commit.kind === "assistant" || row.commit.kind === "reasoning")
          ) {
            const prefix = row.commit.kind === "reasoning" ? "Thinking: " : ""
            const text = row.commit.text.startsWith(prefix) ? row.commit.text.slice(prefix.length) : row.commit.text
            const restored = state.fragments.restore(
              { messageID: row.commit.messageID, partID: row.commit.partID },
              text,
            )
            if (restored.type === "covered") continue
            if (restored.type === "append") {
              if (restored.suffix)
                input.footer.append(restored.suffix === text ? row.commit : { ...row.commit, text: restored.suffix })
              continue
            }
          }
          if (row.commit.kind === "error" && row.commit.messageID) {
            if (state.errors.has(row.commit.messageID)) continue
            state.errors.add(row.commit.messageID)
            input.footer.append(row.commit)
            continue
          }
          if (row.commit.messageID && state.messageIDs.has(row.commit.messageID)) continue
          input.footer.append(row.commit)
        }
      }
    } finally {
      for (const event of buffered) apply(attempt, event)
    }
    if (reset) await input.footer.idle()
    if (failure) throw failure
    return true
  }

  let resizeReplay: Promise<boolean> | undefined
  let queuedResizeReplay: SessionResizeReplayInput | undefined
  let closing: Promise<void> | undefined

  const admitPrompt = async (next: SessionTurnInput, client: MaiCodeClient, delivery: RunDelivery) => {
    const messageID = next.prompt.messageID
    if (!messageID) throw new Error("Prompt message ID is required")
    const command = next.prompt.command
    const attachments = await prepareAttachments(next, command ? "command" : "prompt", input.readTextFile)
    const agents = promptAgents(next)
    const skills = promptSkills(next)
    if (!command) {
      input.trace?.write("send.prompt", { sessionID: input.sessionID, messageID, delivery })
      return client.session.prompt(
        {
          sessionID: input.sessionID,
          id: messageID,
          text: [next.prompt.text, ...attachments.text].join("\n\n"),
          files: attachments.files.length ? attachments.files : undefined,
          agents: agents.length ? agents : undefined,
          skills: skills.length ? skills : undefined,
          delivery,
        },
        { signal: next.signal },
      )
    }

    input.trace?.write("send.command", { sessionID: input.sessionID, messageID, command: command.name, delivery })
    return client.session.command(
      {
        sessionID: input.sessionID,
        name: command.name,
        text: command.arguments,
        files: attachments.files.length ? attachments.files : undefined,
        agents: agents.length ? agents : undefined,
        skills: skills.length ? skills : undefined,
        delivery,
      },
      { signal: next.signal },
    )
  }

  const replayOnResize = (next: SessionResizeReplayInput) => {
    queuedResizeReplay = next
    if (resizeReplay) return resizeReplay
    resizeReplay = (async () => {
      let replayed = false
      let failure: unknown
      while (queuedResizeReplay) {
        const next = queuedResizeReplay
        queuedResizeReplay = undefined
        const attempt = activeAttempt
        if (!attempt || !current(attempt)) continue
        try {
          replayed = (await serializeHydration(attempt, () => performResizeReplay(attempt, next))) || replayed
        } catch (error) {
          failure ??= error
        }
      }
      if (failure) throw failure
      return replayed
    })().finally(() => {
      resizeReplay = undefined
    })
    return resizeReplay
  }

  return {
    async admitPromptTurn(next, delivery) {
      if (next.prompt.mode === "shell") throw new Error("This prompt cannot be queued")
      await waitUntilConnected(next.signal)
      const client = sdk
      if (!next.prompt.command && next.agent)
        await client.session.switchAgent({ sessionID: input.sessionID, agent: next.agent }, { signal: next.signal })
      if (!next.prompt.command) {
        const selected = await resolveSelectedModel(input, client, next)
        if (next.variant && !selected) throw new Error("Cannot select a variant before selecting a model")
        if (selected)
          await client.session.switchModel({ sessionID: input.sessionID, model: selected }, { signal: next.signal })
      }
      const admitted = await admitPrompt(next, client, delivery)
      if (admitted) mergePending(admitted)
      settlementClient = client
    },
    async waitForIdle() {
      const client = settlementClient ?? sdk
      await settleSession(client)
      if (settlementClient === client) settlementClient = undefined
    },
    async runPromptTurn(next, admitted) {
      if (next.prompt.mode === "shell") {
        await runShellTurn(next)
        return
      }
      if (state.wait || state.shellWait) throw new Error("prompt already running")
      await waitUntilConnected(next.signal)
      const client = sdk
      const messageID = next.prompt.messageID
      if (!messageID) throw new Error("Prompt message ID is required")

      const command = next.prompt.command
      if (command) {
        await admitPrompt(next, client, next.prompt.delivery ?? "steer")
        admitted?.()
        return
      }

      if (next.agent) {
        await client.session.switchAgent({ sessionID: input.sessionID, agent: next.agent }, { signal: next.signal })
      }
      const selected = await resolveSelectedModel(input, client, next)
      if (next.variant && !selected) throw new Error("Cannot select a variant before selecting a model")
      if (selected)
        await client.session.switchModel({ sessionID: input.sessionID, model: selected }, { signal: next.signal })

      await runTurnWait(
        next,
        messageID,
        client,
        () => admitPrompt(next, client, next.prompt.delivery ?? "steer"),
        admitted,
      )
    },
    async interruptActiveTurn() {
      // A running shell holds no drain, so session.interrupt cannot reach it;
      // abort the blocking request instead. The server-side command keeps its
      // own lifecycle and simply loses its waiter.
      const shell = state.shellWait
      if (shell) {
        shell.abort()
        return
      }
      if (state.wait) state.wait.interrupted = true
      // Paint idle at the ack, not at settlement: the server accepts interruption immediately
      // while cleanup finishes asynchronously, and the terminal execution event re-confirms.
      // A failed request paints nothing, so the two-press gesture stays available for retry,
      // and a lifecycle event racing the ack wins via the epoch guard.
      const epoch = state.executionEpoch
      await sdk.session.interrupt({ sessionID: input.sessionID, resume: true }).then(
        () => {
          if (state.executionEpoch === epoch) paintIdle(blockerStatus(state.view))
        },
        () => {},
      )
    },
    selectSubagent(sessionID) {
      subagents.select(sdk, sessionID)
    },
    settleForm(sessionID, formID) {
      if (sessionID === input.sessionID) state.forms = state.forms.filter((item) => item.id !== formID)
      else if (sessionID === "global") state.globalForms = state.globalForms.filter((item) => item.id !== formID)
      else subagents.settleForm(sessionID, formID)
      syncBlockers()
    },
    replayOnResize,
    close() {
      if (!closing) {
        state.closed = true
        generation++
        offFooterClose()
        controller.abort()
        closing = (async () => {
          await connection.catch(() => {})
          await settleHydration()
          await resizeReplay?.catch(() => {})
          await settleCatalogRefreshes()
          await subagents.ready()
        })()
      }
      return closing
    },
  }
}

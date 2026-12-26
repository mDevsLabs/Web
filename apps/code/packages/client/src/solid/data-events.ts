// Client data layer: apply server events and cache API reads into a Solid store.
// Prefer straightforward projection. Invalidated reads revalidate serially so an older
// response cannot commit after its replacement. Reconnect invalidates cached reads;
// active UI owners decide what to sync again.

import type { SessionMessageInfo, MaiCodeEvent } from "../promise"
import { Worktree } from "@mdevs/mai-schema/worktree"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { produce, reconcile } from "solid-js/store"
import {
  type DataSessionStatus,
  locationKey,
  isCatalogEvent,
  locationQuery,
  omitFileData,
  type DataResultCallbacks,
} from "./data-helpers.js"
import type { DataRuntime } from "./data-runtime.js"

export function createDataEventHandler(rt: DataRuntime, getResult: () => DataResultCallbacks) {
  const {
    api,
    refresh,
    settle,
    store,
    setStore,
    defaultLocation,
    messageIndex,
    anchored,
    omitFiles,
    sync,
    jobUpdates,
    pendingUpdates,
    setSessionActive,
    removePending,
    removePermission,
    removeForm,
    updatePending,
    outbox,
    sessionOutbox,
    compacting,
    admitLocal,
    retractLocal,
    streaming,
    streamKey,
    message,
    clearDeleted,
    markDeleted,
    hasLocation,
    refreshCatalog,
    refreshLocation,
    refreshUsageLimits,
    dormantFlags,
    flags,
    jobWithin,
  } = rt

  function handleEvent(event: MaiCodeEvent) {
    switch (event.type) {
      case "server.connected": {
        const updates = new Map<string, DataSessionStatus | undefined>()
        rt.setActiveUpdates(updates)
        refresh(() =>
          api()
            .session.active()
            .then((active) => {
              if (rt.getActiveUpdates() !== updates) return
              // Lifecycle events received during hydration supersede the snapshot.
              const snapshot = new Map<string, DataSessionStatus>(Object.keys(active).map((id) => [id, "running"]))
              updates.forEach((status, id) => {
                if (status === undefined) return snapshot.delete(id)
                snapshot.set(id, status)
              })
              rt.setActiveUpdates(undefined)
              setStore("session", "active", reconcile(Object.fromEntries(snapshot)))
              // Sessions created before this connection (while disconnected, or before the client started)
              // never delivered `session.created`; without their info a running child never joins its root's family.
              snapshot.forEach((status, id) => {
                if (status === "running" && !store.session.info[id]) refresh(() => getResult().session.sync(id))
              })
            })
            .catch(() => {
              if (rt.getActiveUpdates() === updates) rt.setActiveUpdates(undefined)
            }),
        )
        refresh(() =>
          api()
            .location.get({ location: locationQuery(defaultLocation()) })
            .then((location) => {
              const key = locationKey(location)
              setStore("location", key, { info: location })
            }),
        )
        refresh(() => getResult().location.vcs.sync())
        refresh(() => getResult().project.sync())
        Object.entries(store.location).forEach(([key, data]) => {
          if (data.flags === undefined || dormantFlags.has(key)) return
          const ref = JSON.parse(key) as [string, string | null]
          const location = { directory: ref[0], workspaceID: ref[1] ?? undefined }
          flags.invalidate(location)
          refresh(() => flags.sync(location))
        })
        Object.keys(store.jobTree).forEach((sessionID) => {
          getResult().job.invalidate(sessionID)
          refresh(() => getResult().job.sync(sessionID))
        })
        return
      }
      case "experimental.job.updated": {
        const info = event.data.info
        const running = info.status === "running"
        jobUpdates.forEach((updates) => updates.set(info.id, running ? info : undefined))
        if (!running) {
          if (!store.job[info.id]) return
          setStore(
            produce((draft) => {
              delete draft.job[info.id]
              Object.values(draft.jobTree).forEach((members) => delete members[info.id])
            }),
          )
          return
        }
        setStore(
          produce((draft) => {
            draft.job[info.id] = info
            Object.entries(draft.jobTree).forEach(([rootID, members]) => {
              if (jobWithin(info, rootID)) members[info.id] = true
            })
          }),
        )
        return
      }
      case "project.updated":
        setStore("project", "info", event.data.id, reconcile(event.data))
        return
      case "session.created":
        clearDeleted(event.data.sessionID)
        sessionOutbox.delete(event.data.sessionID)
        getResult().session.invalidate(event.data.sessionID)
        refresh(() => getResult().session.sync(event.data.sessionID))
        // Band-aid: a newly created session starts empty, so live events can be its source of truth.
        // Fetching pending inputs and projected messages separately lets promotion move an input between snapshots,
        // causing both requests to miss it and overwrite event-built state. Skip those racy initial reads until
        // hydration can load pending and projected messages atomically.
        sync.complete(`session.pending:${event.data.sessionID}`)
        sync.complete(`session.message:${event.data.sessionID}`)
        anchored.add(event.data.sessionID)
        return
      case "session.deleted":
        markDeleted(event.data.sessionID)
        return
      case "session.usage.updated":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, {
            cost: event.data.cost,
            tokens: event.data.tokens,
          })
        return
      case "session.agent.selected": {
        const previous = store.session.info[event.data.sessionID]?.agent
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "agent", event.data.agent)
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "agent-switched",
          agent: event.data.agent,
          previous,
          time: { created: event.created },
        })
        return
      }
      case "session.model.selected": {
        const current = store.session.info[event.data.sessionID]?.model
        const previous = event.data.previous ?? (current ? { ...current } : undefined)
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "model", reconcile(event.data.model))
        if (!store.session.message[event.data.sessionID]) return
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "model-switched",
          model: event.data.model,
          previous,
          time: { created: event.created },
        })
        refresh(() =>
          api()
            .session.message.get({ sessionID: event.data.sessionID, messageID: SessionMessage.ID.fromEvent(event.id) })
            .then((item) => {
              message.update(event.data.sessionID, (draft, index) => {
                const position = index.get(item.id)
                if (position === undefined) return message.append(draft, index, item)
                draft[position] = item
              })
            }),
        )
        return
      }
      case "session.renamed": {
        // Preserve the live title when it races the session's initial read.
        refresh(() => {
          const family = sync.pending(`session.family:${event.data.sessionID}`)
            ? getResult().session.sync(event.data.sessionID, { children: true })
            : Promise.resolve()
          return Promise.all([getResult().session.sync(event.data.sessionID), family]).then(() => {
            if (store.session.info[event.data.sessionID])
              setStore("session", "info", event.data.sessionID, "title", event.data.title)
          })
        })
        return
      }
      case "session.permissions":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "permissions", event.data.permissions)
        return
      case "session.metadata.updated":
        // The event carries the whole record, so keys it drops must go too.
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "metadata", reconcile(event.data.metadata))
        return
      case "session.archived":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "time", "archived", event.created)
        return
      case "session.unarchived":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "time", "archived", undefined)
        return
      case "session.moved": {
        const current = store.session.info[event.data.sessionID]
        if (current) {
          const previous = {
            location: { ...current.location },
            projectID: current.projectID,
            subpath: current.subpath,
          }
          setStore("session", "info", event.data.sessionID, "location", event.data.location)
          setStore("session", "info", event.data.sessionID, "projectID", event.data.projectID)
          setStore("session", "info", event.data.sessionID, "subpath", event.data.subpath)
          message.insert(event.data.sessionID, {
            id: SessionMessage.ID.fromEvent(event.id),
            type: "location-switched",
            location: event.data.location,
            projectID: event.data.projectID,
            subpath: event.data.subpath,
            previous,
            time: { created: event.created },
          })
        }
        return
      }
      case "worktree.resolved": {
        for (const [sessionID, info] of Object.entries(store.session.info)) {
          const explicit = event.data.adopted?.includes(info.projectID)
          const directory = explicit ? store.project.info[info.projectID]?.canonical : info.location.directory
          if (!directory) {
            getResult().session.invalidate(sessionID)
            refresh(() => getResult().session.sync(sessionID))
            continue
          }
          const adopted = Worktree.adopt(
            {
              projectID: info.projectID,
              directory,
            },
            event.data,
          )
          if (!adopted) continue
          setStore("session", "info", sessionID, "projectID", adopted.projectID)
          setStore("session", "info", sessionID, "subpath", adopted.subpath)
        }
        return
      }
      case "session.inbox.delivered": {
        const admitted = getResult().session.input.has(event.data.sessionID, event.data.inboxID)
        removePending(event.data.sessionID, event.data.inboxID)
        message.update(event.data.sessionID, (draft, index) => {
          const position = index.get(event.data.inboxID)
          if (position === undefined) return
          const existing = draft[position]
          if (!existing || !admitted) return
          existing.time.created = event.created
          draft.splice(position, 1)
          draft.push(existing)
          message.reindex(draft, index, position)
        })
        compacting.get(event.data.sessionID)?.observed.add(event.data.inboxID)
        return
      }
      case "session.inbox.delivery.changed":
        updatePending(event.data.sessionID, event.data.inboxID, event.data.delivery)
        return
      case "session.inbox.cancelled": {
        retractLocal(event.data.sessionID, event.data.inboxID)
        compacting.get(event.data.sessionID)?.observed.add(event.data.inboxID)
        return
      }
      case "session.inbox.enqueued": {
        outbox.delete(event.data.inboxID)
        const item = {
          id: event.data.inboxID,
          sessionID: event.data.sessionID,
          time: { created: event.created },
          ...event.data.item,
        }
        pendingUpdates.get(item.sessionID)?.set(item.id, item)
        admitLocal(item)
        if (event.data.item.type === "compaction") {
          const active = compacting.get(event.data.sessionID)
          active?.observed.add(event.data.inboxID)
          if (active && active.id !== event.data.inboxID && outbox.delete(active.id))
            removePending(event.data.sessionID, active.id)
        }
        return
      }
      case "session.instructions.updated":
        // Mirror the projector: the initial baseline and empty-rendering deltas carry no text
        // and produce no transcript message.
        const updateText = event.data.text
        if (updateText === undefined) return
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "system",
          text: updateText,
          description: `Instructions updated: ${Object.keys(event.data.delta).join(", ")}`,
          metadata: event.metadata,
          time: { created: event.created },
        })
        return
      case "session.synthetic":
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "synthetic",
          text: event.data.text,
          description: event.data.description,
          metadata: event.data.metadata,
          time: { created: event.created },
        })
        return
      case "session.shell.started":
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "shell",
          shellID: event.data.shell.id,
          command: event.data.shell.command,
          status: event.data.shell.status,
          exit: event.data.shell.exit,
          metadata:
            event.data.shell.metadata.background === true ? { ...event.metadata, background: true } : event.metadata,
          time: { created: event.created },
        })
        return
      case "session.shell.ended":
        if (!store.session.message[event.data.sessionID]) return
        message.update(event.data.sessionID, (draft) => {
          const match = message.shell(draft, event.data.shell.id)
          if (!match) return
          match.status = event.data.shell.status
          match.exit = event.data.shell.exit
          match.output = event.data.output
          match.time.completed = event.created
        })
        return
      case "session.step.started":
        message.update(event.data.sessionID, (draft, index) => {
          const position = index.get(event.data.assistantMessageID)
          const existing = position === undefined ? undefined : draft[position]
          if (existing?.type === "assistant") {
            existing.agent = event.data.agent
            existing.model = event.data.model
            existing.retry = undefined
            existing.error = undefined
            existing.finish = undefined
            existing.rawFinish = undefined
            existing.native = undefined
            existing.time.created = event.data.started
            existing.time.firstToken = undefined
            existing.time.streamed = undefined
            existing.time.completed = undefined
            if (event.data.snapshot) existing.snapshot = { ...existing.snapshot, start: event.data.snapshot }
            return
          }
          const currentAssistant = message.activeAssistant(draft)
          if (currentAssistant) currentAssistant.time.completed = event.created
          // A failed stream can project retry state onto an assistant that already completed.
          const latestAssistant = message.latestAssistant(draft)
          if (latestAssistant) latestAssistant.retry = undefined
          message.append(draft, index, {
            id: event.data.assistantMessageID,
            type: "assistant",
            agent: event.data.agent,
            model: event.data.model,
            metadata: event.metadata,
            content: [],
            snapshot: event.data.snapshot ? { start: event.data.snapshot } : undefined,
            time: { created: event.data.started },
          })
        })
        return
      case "session.step.streamed":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.time.streamed = event.created
        })
        return
      case "session.step.first-token":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.time.firstToken = event.created
        })
        return
      case "session.step.ended": {
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.time.completed = event.created
          assistant.finish = event.data.finish
          assistant.rawFinish = event.data.rawFinish
          assistant.native = event.data.native
          assistant.cost = event.data.cost
          assistant.tokens = event.data.tokens
          if (event.data.snapshot) assistant.snapshot = { ...assistant.snapshot, end: event.data.snapshot }
        })
        return
      }
      case "session.step.failed":
        // A budget refusal means the cached usage limits are out of date, which is what the refusal sends people to.
        if (
          event.location &&
          (event.data.error.type === "provider.budget-limit" || event.data.error.type === "provider.model-budget-limit")
        )
          refreshUsageLimits(event.location)
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.time.completed = event.created
          assistant.finish = event.data.finish ?? "error"
          assistant.rawFinish = event.data.rawFinish
          assistant.native = event.data.native
          assistant.error = event.data.error
          assistant.retry = undefined
          if (event.data.cost !== undefined && event.data.tokens !== undefined) {
            assistant.cost = event.data.cost
            assistant.tokens = event.data.tokens
          }
        })
        return
      case "session.text.started":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          streaming.add(streamKey("text", event.data))
          assistant.content.push({ type: "text", text: "" })
        })
        return
      case "session.text.delta":
        message.editText(event.data.sessionID, event.data.assistantMessageID, (text) => {
          if (!streaming.has(streamKey("text", event.data)) && text.text === "") return
          text.text += event.data.delta
        })
        return
      case "session.text.ended":
        streaming.delete(streamKey("text", event.data))
        message.editText(event.data.sessionID, event.data.assistantMessageID, (text) => {
          text.text = event.data.text
        })
        return
      case "session.tool.input.started":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.content.push({
            type: "tool",
            id: event.data.id,
            name: event.data.name,
            time: { created: event.created },
            state: { status: "streaming", input: "" },
          })
        })
        return
      case "session.tool.input.delta":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          if (tool.state.status === "streaming") tool.state.input += event.data.delta
        })
        return
      case "session.tool.input.ended":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          if (tool.state.status === "streaming") tool.state.input = event.data.text
        })
        return
      case "session.tool.called":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          tool.time.ran = event.created
          tool.executed = event.data.executed
          tool.native = event.data.native
          tool.state = { status: "running", input: event.data.input, metadata: {} }
        })
        return
      case "session.tool.progress":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          if (tool.state.status === "running") tool.state.metadata = event.data.metadata
        })
        return
      case "session.tool.success":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          if (tool.state.status !== "running") return
          tool.state = {
            status: "completed",
            input: tool.state.input,
            metadata: event.data.metadata,
            content: omitFiles() ? omitFileData(event.data.content) : [...event.data.content],
          }
          tool.executed = event.data.executed || tool.executed === true
          if (event.data.native) tool.native = { ...tool.native, ...event.data.native }
          tool.time.completed = event.created
        })
        return
      case "session.tool.failed":
        message.editTool(event.data.sessionID, event.data.assistantMessageID, event.data.id, (tool) => {
          if (tool.state.status !== "streaming" && tool.state.status !== "running") return
          tool.state = {
            status: "error",
            error: event.data.error,
            input: typeof tool.state.input === "string" ? {} : tool.state.input,
            metadata: event.data.metadata,
            content: omitFiles() && event.data.content ? omitFileData(event.data.content) : event.data.content,
          }
          tool.executed = event.data.executed || tool.executed === true
          if (event.data.native) tool.native = { ...tool.native, ...event.data.native }
          tool.time.completed = event.created
        })
        return
      case "session.reasoning.started":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          streaming.add(streamKey("reasoning", event.data))
          assistant.content.push({
            type: "reasoning",
            text: "",
            native: event.data.native,
            time: { created: event.created },
          })
        })
        return
      case "session.reasoning.delta":
        message.editReasoning(event.data.sessionID, event.data.assistantMessageID, (reasoning) => {
          if (!streaming.has(streamKey("reasoning", event.data)) && reasoning.text === "") return
          reasoning.text += event.data.delta
        })
        return
      case "session.reasoning.ended":
        streaming.delete(streamKey("reasoning", event.data))
        message.editReasoning(event.data.sessionID, event.data.assistantMessageID, (reasoning) => {
          reasoning.text = event.data.text
          reasoning.time = { created: reasoning.time?.created ?? event.created, completed: event.created }
          if (event.data.native !== undefined) reasoning.native = event.data.native
        })
        return
      case "session.retry.scheduled":
        message.editAssistant(event.data.sessionID, event.data.assistantMessageID, (assistant) => {
          assistant.retry = { attempt: event.data.attempt, at: event.data.at, error: event.data.error }
        })
        return
      case "session.execution.started":
        setSessionActive(event.data.sessionID, "running")
        // Revalidate so `time.busy` follows the projected execution start.
        if (!store.session.info[event.data.sessionID] && !sync.has(`session:${event.data.sessionID}`)) return
        getResult().session.invalidate(event.data.sessionID)
        refresh(() => getResult().session.sync(event.data.sessionID))
        return
      case "session.compaction.started":
        if (event.data.inputID) removePending(event.data.sessionID, event.data.inputID)
        message.insert(event.data.sessionID, {
          id: event.data.inputID ?? SessionMessage.ID.fromEvent(event.id),
          type: "compaction",
          status: "running",
          reason: event.data.reason,
          summary: "",
          time: { created: event.created },
        })
        if (event.data.inputID) compacting.get(event.data.sessionID)?.observed.add(event.data.inputID)
        return
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted":
        setSessionActive(event.data.sessionID, "idle")
        message.update(event.data.sessionID, (draft) => {
          const latestAssistant = message.latestAssistant(draft)
          if (latestAssistant) latestAssistant.retry = undefined
        })
        if (event.type === "session.execution.interrupted" && event.data.reason === "shutdown") return
        // Mirror the projected idle marker so turn boundaries match before the next message read.
        message.insert(event.data.sessionID, {
          id: SessionMessage.ID.fromEvent(event.id),
          type: "idle",
          outcome:
            event.type === "session.execution.succeeded"
              ? "succeeded"
              : event.type === "session.execution.failed"
                ? "failed"
                : "interrupted",
          ...(event.type === "session.execution.failed" ? { error: event.data.error } : {}),
          time: { created: event.created },
        })
        if (
          store.session.message[event.data.sessionID]?.some(
            (item) =>
              item.type === "assistant" &&
              item.content.some(
                (part) =>
                  part.type === "tool" && (part.state.status === "streaming" || part.state.status === "running"),
              ),
          )
        ) {
          sync.invalidate(`session.message:${event.data.sessionID}`)
          refresh(() => getResult().session.message.sync(event.data.sessionID))
        }
        // An event can overtake the first read; queue a revalidation when that read is still active.
        if (!store.session.info[event.data.sessionID] && !sync.has(`session:${event.data.sessionID}`)) return
        getResult().session.invalidate(event.data.sessionID)
        refresh(() => getResult().session.sync(event.data.sessionID))
        return
      case "session.viewed":
        if (!store.session.info[event.data.sessionID] && !sync.has(`session:${event.data.sessionID}`)) return
        getResult().session.invalidate(event.data.sessionID)
        refresh(() => getResult().session.sync(event.data.sessionID))
        return
      case "session.revert.staged":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "revert", event.data.revert)
        return
      case "session.revert.cleared":
        if (store.session.info[event.data.sessionID])
          setStore("session", "info", event.data.sessionID, "revert", undefined)
        return
      case "session.revert.committed":
        if (store.session.info[event.data.sessionID]) {
          setStore("session", "info", event.data.sessionID, "revert", undefined)
        }
        // The projector also deletes inbox items enqueued at or after the boundary without a cancel event. Prompt IDs
        // minted by `ascending()` sort in admission order, so this hides those at once; other IDs (automation prompts
        // are `msg_aut_*`) do not, in either direction, so read the inbox again to settle what is left.
        const pending = store.session.pending[event.data.sessionID] ?? []
        if (pending.length) {
          setStore(
            "session",
            "pending",
            event.data.sessionID,
            pending.filter((item) => item.id < event.data.to),
          )
          sync.invalidate(`session.pending:${event.data.sessionID}`)
          refresh(() => getResult().session.pending.sync(event.data.sessionID))
        }
        // IDs don't follow the transcript: a queued or steered prompt keeps the ID it was admitted with and moves to the
        // end on delivery, and automation prompts are `msg_aut_*`. So cut at the boundary's place.
        if (messageIndex.get(event.data.sessionID)?.has(event.data.to)) {
          message.update(event.data.sessionID, (draft, index) => {
            const position = index.get(event.data.to)
            if (position === undefined) return
            for (const item of draft.splice(position)) index.delete(item.id)
          })
          return
        }
        // The boundary is older than the loaded history, so all of it was reverted: keep only inputs and read again.
        if (!store.session.message[event.data.sessionID]?.length) return
        anchored.delete(event.data.sessionID)
        message.update(event.data.sessionID, (draft, index) => {
          const inputs = new Set(getResult().session.input.list(event.data.sessionID))
          const remaining = draft.filter((item) => outbox.has(item.id) || inputs.has(item.id))
          draft.splice(0, draft.length, ...remaining)
          index.clear()
          remaining.forEach((item, position) => index.set(item.id, position))
        })
        sync.invalidate(`session.message:${event.data.sessionID}`)
        refresh(() => getResult().session.message.sync(event.data.sessionID))
        return
      case "session.compaction.delta":
        if (!store.session.message[event.data.sessionID]) return
        message.update(event.data.sessionID, (draft) => {
          const current = message.compaction(draft)
          if (current?.status === "running") current.summary += event.data.text
        })
        return
      case "session.compaction.ended":
        message.update(event.data.sessionID, (draft, index) => {
          const position = draft.findLastIndex((item) => item.type === "compaction" && item.status === "running")
          const current = draft[position]
          if (current?.type === "compaction") {
            Object.assign(current, {
              status: "completed",
              reason: event.data.reason,
              model: event.data.model,
              ...(event.data.credentialID !== undefined ? { credentialID: event.data.credentialID } : {}),
              native: event.data.native,
              summary: event.data.text,
              cost: event.data.cost,
              tokens: event.data.tokens,
            })
            return
          }
          message.append(draft, index, {
            id: SessionMessage.ID.fromEvent(event.id),
            type: "compaction",
            status: "completed",
            reason: event.data.reason,
            model: event.data.model,
            ...(event.data.credentialID !== undefined ? { credentialID: event.data.credentialID } : {}),
            native: event.data.native,
            summary: event.data.text,
            cost: event.data.cost,
            tokens: event.data.tokens,
            time: { created: event.created },
          })
        })
        return
      case "session.compaction.failed":
        if (event.data.inputID) removePending(event.data.sessionID, event.data.inputID)
        message.update(event.data.sessionID, (draft, index) => {
          const position = draft.findLastIndex((item) => item.type === "compaction" && item.status === "running")
          const current = draft[position]
          const failed: Extract<SessionMessageInfo, { type: "compaction"; status: "failed" }> = {
            id: current?.id ?? event.data.inputID ?? SessionMessage.ID.fromEvent(event.id),
            type: "compaction",
            status: "failed",
            reason: event.data.reason,
            error: event.data.error,
            metadata: current?.type === "compaction" ? current.metadata : event.metadata,
            cost: event.data.cost,
            tokens: event.data.tokens,
            time: current?.type === "compaction" ? current.time : { created: event.created },
          }
          if (current?.type === "compaction") {
            draft[position] = failed
            return
          }
          message.append(draft, index, failed)
        })
        if (event.data.inputID) compacting.get(event.data.sessionID)?.observed.add(event.data.inputID)
        return
      case "permission.asked":
        if (store.session.permission[event.data.sessionID]?.some((request) => request.id === event.data.id)) return
        setStore("session", "permission", event.data.sessionID, [
          ...(store.session.permission[event.data.sessionID] ?? []),
          event.data,
        ])
        return
      case "permission.replied":
        removePermission(event.data.sessionID, event.data.requestID)
        return
      case "form.replied":
      case "form.cancelled":
        removeForm(event.data.sessionID, event.data.id, event.location)
        return
    }

    if (event.type === "credential.updated" || event.type === "credential.switched") {
      Object.keys(store.location).forEach((key) => {
        const ref = JSON.parse(key) as [string, string | null]
        const location = { directory: ref[0], workspaceID: ref[1] ?? undefined }
        refreshUsageLimits(location)
        if (event.type === "credential.updated") {
          refreshLocation("integration", getResult().location.integration, location)
          return
        }
        if (store.location[key]?.integration)
          setStore("location", key, (data) => ({
            integration: data?.integration?.map((integration) => {
              if (integration.id !== event.data.integrationID) return integration
              const active = integration.connections.find(
                (connection) => connection.type === "credential" && connection.id === event.data.credentialID,
              )
              if (!active) return integration
              return {
                ...integration,
                connections: [active, ...integration.connections.filter((connection) => connection !== active)],
              }
            }),
          }))
        const active =
          hasLocation("integration", location) || hasLocation("model", location) || hasLocation("provider", location)
        getResult().location.model.invalidate(location)
        getResult().location.provider.invalidate(location)
        if (active)
          refresh(() =>
            Promise.all([getResult().location.model.sync(location), getResult().location.provider.sync(location)]),
          )
      })
      return
    }

    if (!event.location) {
      // A catalog change published outside a Location's context (a plugin's deferred registration) carries no
      // location, and the catalog publishes no further event once it settles. It may belong to any Location here.
      const type = event.type
      if (isCatalogEvent(type))
        Object.keys(store.location).forEach((key) => {
          const ref = JSON.parse(key) as [string, string | null]
          refreshCatalog(type, { directory: ref[0], workspaceID: ref[1] ?? undefined })
        })
      return
    }
    const location = event.location
    switch (event.type) {
      case "provider.updated":
      case "model.updated":
      case "agent.updated":
      case "command.updated":
      case "skill.updated":
        refreshCatalog(event.type, location)
        break
      case "vcs.branch.updated":
        // The event names only the current branch. Reload the rest: the default branch and provider can change with
        // it, and a read served before the location's VCS provider loaded has neither.
        refreshLocation("vcs", getResult().location.vcs, location)
        break
      case "form.created":
        if (store.session.form[event.data.form.sessionID]?.some((form) => form.id === event.data.form.id)) break
        setStore("session", "form", event.data.form.sessionID, [
          ...(store.session.form[event.data.form.sessionID] ?? []),
          event.data.form.sessionID === "global" ? { ...event.data.form, location } : event.data.form,
        ])
        break
      case "shell.created":
        setStore("location", locationKey(location), (data) => ({
          shell: {
            ...data?.shell,
            [event.data.info.id]: { ...event.data.info, location },
          },
        }))
        break
      case "shell.exited":
      case "shell.deleted":
        if (!store.location[locationKey(location)]?.shell?.[event.data.id]) break
        setStore("location", locationKey(location), (data) => ({
          shell: Object.fromEntries(Object.entries(data?.shell ?? {}).filter(([id]) => id !== event.data.id)),
        }))
        break
      case "reference.updated":
        refreshLocation("reference", getResult().location.reference, location)
        break
      case "integration.updated": {
        refreshUsageLimits(location)
        const active =
          hasLocation("integration", location) || hasLocation("model", location) || hasLocation("provider", location)
        getResult().location.integration.invalidate(location)
        getResult().location.model.invalidate(location)
        getResult().location.provider.invalidate(location)
        if (active)
          refresh(() =>
            Promise.all([
              getResult().location.integration.sync(location),
              getResult().location.model.sync(location),
              getResult().location.provider.sync(location),
            ]),
          )
        break
      }
      case "config.updated":
        refreshLocation("config", getResult().location.config, location)
        // Only a running location reports config.updated, so refetching its flags boots nothing.
        dormantFlags.delete(locationKey(location))
        refreshLocation("flags", flags, location)
        if (hasLocation("websearch", location)) refresh(() => getResult().location.websearch.refresh(location))
        break
      case "websearch.updated":
        if (hasLocation("websearch", location)) refresh(() => getResult().location.websearch.refresh(location))
        break
      // Authenticating an MCP integration reconnects its server, which emits mcp.status.changed,
      // so the mcp list syncs here rather than off integration.updated. The server emits one event
      // per MCP server as each settles, so a location booting nine servers emitted nine refetches.
      case "mcp.status.changed": {
        const active = hasLocation("mcpServer", location)
        getResult().location.mcp.server.invalidate(location)
        if (active) settle(`mcp.status:${locationKey(location)}`, () => getResult().location.mcp.server.sync(location))
        break
      }
      case "mcp.resources.changed":
        refreshLocation("mcpResource", getResult().location.mcp.resource, location)
        break
      // Fetching here would boot the location again, so a location that was evicted for being idle never stays
      // down. Its flags keep their last value until the next sync of the location.
      case "location.shutdown":
        dormantFlags.add(locationKey(location))
        flags.invalidate(location)
        break
    }
  }

  return handleEvent
}

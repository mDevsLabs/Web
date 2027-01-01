// Client data layer: apply server events and cache API reads into a Solid store.
// Prefer straightforward projection. Invalidated reads revalidate serially so an older
// response cannot commit after its replacement. Reconnect invalidates cached reads;
// active UI owners decide what to sync again.

import type {
  SessionFormCancelInput,
  JobInfo,
  LocationRef,
  SessionMessageInfo,
  SessionMessageAssistant,
  SessionMessageAssistantReasoning,
  SessionMessageAssistantText,
  SessionMessageAssistantTool,
  SessionInfo,
  SessionListInput,
  SessionInboxInfo,
  SessionInboxCompaction,
} from "../promise"
import {
  isFormAlreadySettledError,
  isFormNotFoundError,
  isMessageNotFoundError,
  isSessionNotFoundError,
} from "../promise"
import { createStore, produce } from "solid-js/store"
import type { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { batch, createMemo, createSignal, onCleanup } from "solid-js"
import {
  type DataSessionStatus,
  type CreateDataInput,
  settleMs,
  type LocationData,
  type Store,
  locationKey,
  type CatalogEvent,
  locationQuery,
  isDroppedFile,
  omitMessageFileData,
  createSync,
  CHILD_PAGE,
  DELETED_SESSION_LIMIT,
  missingEndpoint,
  type DataResultCallbacks,
} from "./data-helpers.js"

export function createDataRuntime(config: CreateDataInput, getResult: () => DataResultCallbacks) {
  const api = config.api
  let disposed = false
  onCleanup(() => (disposed = true))

  function refresh(load: () => Promise<unknown>) {
    if (disposed || (config.connection && config.connection.status() !== "connected")) return
    void load().catch(refreshFailed)
  }

  // Copies back only the emptied tool files: live events may have moved the message on since the server read it.
  function restoreMessageFiles(sessionID: string, messageID: string) {
    return api()
      .session.message.get({ sessionID, messageID })
      .then((item) => {
        if (item.type !== "assistant" || omitFiles()) return
        message.editAssistant(sessionID, item.id, (assistant) => {
          assistant.content.forEach((part) => {
            if (part.type !== "tool" || !("content" in part.state) || !part.state.content?.some(isDroppedFile)) return
            const fetched = item.content.findLast((other) => other.type === "tool" && other.id === part.id)
            if (fetched?.type === "tool" && "content" in fetched.state && fetched.state.content)
              part.state.content = fetched.state.content
          })
        })
      })
  }

  function refreshFailed(error: unknown) {
    if (disposed || (config.connection && config.connection.status() !== "connected")) return
    if (isSessionNotFoundError(error)) {
      markDeleted(error.sessionID)
      return
    }
    if (isMessageNotFoundError(error)) return
    if (config.onError) return config.onError(error)
    console.error("Failed to refresh client data", error)
  }

  // Runs `load` once a burst of same-key events goes quiet, so N events cost one refetch.
  const settling = new Map<string, ReturnType<typeof setTimeout>>()
  onCleanup(() => settling.forEach((timer) => clearTimeout(timer)))
  function settle(key: string, load: () => Promise<unknown>) {
    clearTimeout(settling.get(key))
    settling.set(
      key,
      setTimeout(() => {
        settling.delete(key)
        refresh(load)
      }, settleMs),
    )
  }

  const [store, setStore] = createStore<Store>({
    session: {
      info: {},
      missing: {},
      family: {},
      active: {},
      message: {},
      messageCursor: {},
      messageLoading: {},
      pending: {},
      permission: {},
      form: {},
    },
    project: {
      info: {},
      permission: {},
    },
    location: {},
    job: {},
    jobTree: {},
  })

  const [defaultLocation, setDefaultLocation] = createSignal<LocationRef>({ directory: config.directory })
  const sessions = createMemo(() =>
    Object.values(store.session.info).toSorted((a, b) => b.time.updated - a.time.updated),
  )
  const messageIndex = new Map<string, Map<string, number>>()
  // Sessions whose transcript starts at a known place in the server's: a page read, or the session's creation.
  // Only these keep their older pages when the newest page is read again. A transcript that events alone built
  // has no cursor to the messages before it.
  const anchored = new Set<string>()
  // Inputs by session that an inbox read stopped listing: delivered or cancelled while the event was missed. Their
  // rows stay where they were admitted until a transcript read places or drops them.
  const stranded = new Map<string, Set<string>>()
  const omitFiles = () =>
    typeof config.omitToolFileData === "function" ? config.omitToolFileData() : config.omitToolFileData === true
  const stored = (message: SessionMessageInfo) => (omitFiles() ? omitMessageFileData(message) : message)
  const sync = createSync()
  let activeUpdates: Map<string, DataSessionStatus | undefined> | undefined
  // Job events that arrive while a tree's list is in flight, applied over its response: the latest info, or undefined
  // once settled.
  const jobUpdates = new Map<string, Map<string, JobInfo | undefined>>()
  const pendingUpdates = new Map<string, Map<string, SessionInboxInfo | SessionInbox.Delivery | undefined>>()

  function setSessionActive(sessionID: string, status: DataSessionStatus) {
    activeUpdates?.set(sessionID, status)
    setStore("session", "active", sessionID, status)
  }

  function removePending(sessionID: string, inboxID?: string) {
    if (!inboxID) return
    pendingUpdates.get(sessionID)?.set(inboxID, undefined)
    if (store.session.pending[sessionID]?.some((item) => item.id === inboxID))
      setStore(
        "session",
        "pending",
        sessionID,
        (store.session.pending[sessionID] ?? []).filter((item) => item.id !== inboxID),
      )
  }

  function removePermission(sessionID: string, requestID: string) {
    const requests = store.session.permission[sessionID]
    if (!requests?.some((request) => request.id === requestID)) return
    setStore(
      "session",
      "permission",
      sessionID,
      requests.filter((request) => request.id !== requestID),
    )
  }

  function removeForm(sessionID: string, formID: string, ref?: LocationRef) {
    const forms = store.session.form[sessionID]
    if (!forms) return false
    const location = ref && locationKey(ref)
    const next = forms.filter((form) => {
      if (form.id !== formID) return true
      if (sessionID !== "global" || !location) return false
      return !form.location || locationKey(form.location) !== location
    })
    if (next.length === forms.length) return false
    setStore("session", "form", sessionID, next)
    return true
  }

  function settleForm(input: SessionFormCancelInput, ref: LocationRef | undefined, request: Promise<void>) {
    return request
      .catch((error: unknown) => {
        if ((!isFormNotFoundError(error) && !isFormAlreadySettledError(error)) || error.id !== input.formID) throw error
      })
      .then(() => {
        if (!removeForm(input.sessionID, input.formID, ref)) return
        getResult().session.form.invalidate(input.sessionID, ref)
        void getResult()
          .session.form.sync(input.sessionID, ref)
          .catch(() => undefined)
      })
  }

  function updatePending(sessionID: string, inboxID: string, delivery: SessionInbox.Delivery) {
    const index = store.session.pending[sessionID]?.findIndex((item) => item.id === inboxID) ?? -1
    const item = store.session.pending[sessionID]?.[index]
    pendingUpdates.get(sessionID)?.set(inboxID, item ? { ...item, delivery } : delivery)
    if (index < 0 || !item || item.delivery === delivery) return
    setStore("session", "pending", sessionID, index, { ...item, delivery })
  }

  // Inbox IDs of optimistic admissions awaiting acknowledgement, so rejection
  // only rolls back unacknowledged rows and a pending re-fetch cannot wipe a
  // row the server does not know about yet. Prompts clear on their durable
  // echo, positive pending read, or rollback; compactions also reconcile the
  // POST's canonical ID.
  const outbox = new Set<string>()

  // Session IDs of optimistic create admissions still awaiting acknowledgement
  // (the session.created echo or the create response itself). A failed create
  // only rolls back a session the server never acknowledged. Unlike
  // `creating`, this clears on the echo rather than request settlement.
  const sessionOutbox = new Set<string>()

  // In-flight optimistic creates by session ID. prompt() gates its POST on
  // this so a prompt sent to a still-creating session waits for the session
  // to exist server-side instead of failing with "not found".
  const creating = new Map<string, Promise<unknown>>()

  // Per-session send chain: prompts, compactions and the requests a caller
  // puts in it with `sequence` must reach the server in submission order.
  // Each waits for the previous POST to settle, so one failure does not block
  // the next.
  const sending = new Map<string, Promise<unknown>>()
  const messageLoads = new Map<string, Promise<unknown>>()
  const compacting = new Map<string, { id: string; observed: Set<string>; request: Promise<SessionInboxCompaction> }>()
  onCleanup(() => compacting.clear())

  // Register `promise` under `key` until it settles. A later registration
  // replaces an earlier one; settlement only clears its own entry.
  function track(map: Map<string, Promise<unknown>>, key: string, promise: Promise<unknown>) {
    map.set(key, promise)
    const settle = () => {
      if (map.get(key) === promise) map.delete(key)
    }
    void promise.then(settle, settle)
  }

  // Capture creation before settlement clears its entry, so dependent RPCs still see a failed create. The chain's
  // link is the request itself, or `link` of it for a request that stays open after the server has it.
  function sendAdmission<Value>(
    sessionID: string,
    send: () => Promise<Value>,
    gate?: Promise<unknown>,
    link?: (request: Promise<Value>) => Promise<unknown>,
  ) {
    const created = creating.get(sessionID)
    const previous = sending.get(sessionID)
    const request = Promise.resolve()
      .then(() => Promise.all([gate, created, previous]))
      .then(send)
    track(
      sending,
      sessionID,
      (link?.(request) ?? request).catch(() => undefined),
    )
    return request
  }

  // Upsert an admitted inbox item into pending and (for user and synthetic
  // items) the visible transcript. Used by the inbox.enqueued
  // handler and by optimistic admission; the upsert is what reconciles
  // the durable echo with an optimistic placeholder — the durable payload and
  // times replace the client's guess.
  function admitLocal(item: SessionInboxInfo) {
    batch(() => {
      const pending = store.session.pending[item.sessionID] ?? []
      const at = pending.findIndex((entry) => entry.id === item.id)
      setStore(
        "session",
        "pending",
        item.sessionID,
        at < 0 ? [...pending, item] : pending.map((entry, index) => (index === at ? item : entry)),
      )
      if (item.type === "compaction") return
      materializeInboxMessage(item)
    })
  }

  function materializeInboxMessage(item: SessionInboxInfo) {
    if (item.type !== "user" && item.type !== "synthetic") return
    message.update(item.sessionID, (draft, index) => {
      const row =
        item.type === "user"
          ? { id: item.id, type: "user" as const, ...item.payload, time: { created: item.time.created } }
          : { id: item.id, type: "synthetic" as const, ...item.payload, time: { created: item.time.created } }
      const position = index.get(item.id)
      if (position === undefined) return message.append(draft, index, row)
      draft[position] = row
    })
  }

  // Remove an inbox item from pending, input, and the visible transcript.
  // Used by the inbox.cancelled handler and by optimistic rollback.
  function retractLocal(sessionID: string, inboxID: string) {
    batch(() => {
      removePending(sessionID, inboxID)
      if (!messageIndex.get(sessionID)?.has(inboxID)) return
      message.update(sessionID, (draft, index) => {
        const position = index.get(inboxID)
        if (position === undefined) return
        draft.splice(position, 1)
        index.delete(inboxID)
        message.reindex(draft, index, position)
      })
    })
  }

  // Text and reasoning parts whose start this client saw. A part already open when its message was
  // read comes back empty and missed its earlier deltas, so it waits for its ended event's full text.
  // A part that arrives with text already has its prefix, so later deltas still extend it.
  const streaming = new Set<string>()
  const streamKey = (kind: string, data: { assistantMessageID: string; ordinal: number }) =>
    `${data.assistantMessageID}:${kind}:${data.ordinal}`
  const clearStreaming = (messageIDs: ReadonlySet<string>) => {
    for (const key of streaming) if (messageIDs.has(key.slice(0, key.indexOf(":")))) streaming.delete(key)
  }
  const message = {
    update(sessionID: string, fn: (messages: SessionMessageInfo[], index: Map<string, number>) => void) {
      setStore(
        "session",
        "message",
        produce((draft) => {
          fn((draft[sessionID] ??= []), index(sessionID))
        }),
      )
    },
    append(messages: SessionMessageInfo[], index: Map<string, number>, item: SessionMessageInfo) {
      if (index.has(item.id)) return
      index.set(item.id, messages.length)
      messages.push(item)
    },
    insert(sessionID: string, item: SessionMessageInfo) {
      message.update(sessionID, (draft, index) => message.append(draft, index, item))
    },
    // Streaming events target one assistant message and, within it, the latest part of a kind.
    // A missing target means the row was never loaded or was evicted; the event is dropped.
    editAssistant(sessionID: string, messageID: string, fn: (assistant: SessionMessageAssistant) => void) {
      if (!messageIndex.get(sessionID)?.has(messageID)) return
      message.update(sessionID, (draft, index) => {
        const position = index.get(messageID)
        const item = position === undefined ? undefined : draft[position]
        if (item?.type === "assistant") fn(item)
      })
    },
    editTool(sessionID: string, messageID: string, toolID: string, fn: (tool: SessionMessageAssistantTool) => void) {
      message.editAssistant(sessionID, messageID, (assistant) => {
        const tool = assistant.content.findLast(
          (item): item is SessionMessageAssistantTool => item.type === "tool" && item.id === toolID,
        )
        if (tool) fn(tool)
      })
    },
    editText(sessionID: string, messageID: string, fn: (text: SessionMessageAssistantText) => void) {
      message.editAssistant(sessionID, messageID, (assistant) => {
        const text = assistant.content.findLast((item): item is SessionMessageAssistantText => item.type === "text")
        if (text) fn(text)
      })
    },
    editReasoning(sessionID: string, messageID: string, fn: (reasoning: SessionMessageAssistantReasoning) => void) {
      message.editAssistant(sessionID, messageID, (assistant) => {
        const reasoning = assistant.content.findLast(
          (item): item is SessionMessageAssistantReasoning => item.type === "reasoning" && !item.time?.completed,
        )
        if (reasoning) fn(reasoning)
      })
    },
    activeAssistant(messages: SessionMessageInfo[]) {
      const item = messages.findLast((item) => item.type === "assistant" && !item.time.completed)
      return item?.type === "assistant" ? item : undefined
    },
    latestAssistant(messages: SessionMessageInfo[]) {
      const item = messages.findLast((item) => item.type === "assistant")
      return item?.type === "assistant" ? item : undefined
    },
    shell(messages: SessionMessageInfo[], shellID: string) {
      const item = messages.findLast((item) => item.type === "shell" && item.shellID === shellID)
      return item?.type === "shell" ? item : undefined
    },
    compaction(messages: SessionMessageInfo[]) {
      const item = messages.findLast((item) => item.type === "compaction" && item.status === "running")
      return item?.type === "compaction" ? item : undefined
    },
    reindex(messages: SessionMessageInfo[], index: Map<string, number>, start: number) {
      for (let position = start; position < messages.length; position++) {
        const item = messages[position]
        if (item) index.set(item.id, position)
      }
    },
  }

  function index(sessionID: string) {
    const existing = messageIndex.get(sessionID)
    if (existing) return existing
    const created = new Map<string, number>()
    messageIndex.set(sessionID, created)
    return created
  }

  // Every direct subagent, not only the server's default first page, so a root's family cost
  // counts all of them. Pages stay newest first, the order the family index has always used.
  async function listChildren(input: SessionListInput): Promise<SessionInfo[]> {
    const page = await api().session.list(input)

    if (page.data.length < CHILD_PAGE || !page.cursor.next) return page.data

    return [...page.data, ...(await listChildren({ cursor: page.cursor.next, limit: CHILD_PAGE }))]
  }

  // Walk parentID upward through loaded session info to the family root. When a
  // parent's info is missing, that missing ID is the furthest-known ancestor and
  // is returned so orphan subtrees group under it until the parent arrives. A
  // seen set guards against parent cycles, stopping at the last non-repeating
  // ancestor.
  function resolveRoot(sessionID: string) {
    let current = sessionID
    let parentID = store.session.info[sessionID]?.parentID
    const seen = new Set([sessionID])
    while (parentID) {
      if (seen.has(parentID)) break
      seen.add(parentID)
      current = parentID
      parentID = store.session.info[parentID]?.parentID
    }
    return current
  }

  // Register one session into the family index. Idempotent: syncing an
  // existing session never duplicates its ID. When a tentative family keyed by
  // sessionID exists (descendants arrived while sessionID's own info was
  // absent) but sessionID turns out to have a parent, fold the orphan subtree
  // into the resolved root's family and drop the tentative entry.
  function registerSession(sessionID: string) {
    const info = store.session.info[sessionID]
    if (!info) return
    const rootID = resolveRoot(sessionID)
    setStore(
      "session",
      "family",
      produce((draft) => {
        if (sessionID !== rootID && draft[sessionID]) {
          const members = (draft[rootID] ??= [])
          for (const id of draft[sessionID]) {
            if (!members.includes(id)) members.push(id)
          }
          delete draft[sessionID]
        }
        const family = (draft[rootID] ??= [])
        if (!family.includes(sessionID)) family.push(sessionID)
      }),
    )
  }

  function evictSession(sessionID: string) {
    if (sessionOutbox.has(sessionID)) return
    sync.invalidate(`session.pending:${sessionID}`)
    sync.invalidate(`session.message:${sessionID}`)
    messageLoads.delete(sessionID)
    anchored.delete(sessionID)
    stranded.delete(sessionID)
    // Keep unacknowledged submissions until their echo or rollback settles them.
    const pending = store.session.pending[sessionID]?.filter((item) => outbox.has(item.id)) ?? []
    const messages = store.session.message[sessionID]?.filter((item) => outbox.has(item.id)) ?? []
    messageIndex.delete(sessionID)
    if (messages.length) messageIndex.set(sessionID, new Map(messages.map((item, index) => [item.id, index])))
    setStore(
      "session",
      produce((draft) => {
        delete draft.message[sessionID]
        delete draft.messageCursor[sessionID]
        delete draft.messageLoading[sessionID]
        delete draft.pending[sessionID]
        if (messages.length) draft.message[sessionID] = messages
        if (pending.length) draft.pending[sessionID] = pending
      }),
    )
  }

  let deletionEpoch = 0
  const deletedAt = new Map<string, number>()

  function clearDeleted(sessionID: string) {
    deletedAt.delete(sessionID)
    if (store.session.missing[sessionID]) setStore("session", "missing", sessionID, undefined)
  }

  function markDeleted(sessionID: string) {
    if (sessionOutbox.has(sessionID)) return
    batch(() => {
      deletedAt.delete(sessionID)
      deletedAt.set(sessionID, ++deletionEpoch)
      if (deletedAt.size > DELETED_SESSION_LIMIT) {
        const oldest = deletedAt.keys().next().value
        if (oldest !== undefined) {
          deletedAt.delete(oldest)
          setStore("session", "missing", oldest, undefined)
        }
      }
      setStore("session", "missing", sessionID, true)
      removeSession(sessionID)
    })
  }

  function evictMissing(error: unknown): never {
    if (isSessionNotFoundError(error)) markDeleted(error.sessionID)
    throw error
  }

  function removeSession(sessionID: string) {
    activeUpdates?.set(sessionID, undefined)
    removeJobTree(sessionID)
    store.session.pending[sessionID]?.forEach((item) => outbox.delete(item.id))
    messageIndex.delete(sessionID)
    anchored.delete(sessionID)
    stranded.delete(sessionID)
    sync.invalidate(`session:${sessionID}`)
    sync.invalidate(`session.family:${sessionID}`)
    sync.invalidate(`session.pending:${sessionID}`)
    sync.invalidate(`session.message:${sessionID}`)
    sync.invalidate(`session.permission:${sessionID}`)
    sync.invalidate(`session.form:${sessionID}:`)
    setStore(
      "session",
      produce((draft) => {
        delete draft.info[sessionID]
        delete draft.active[sessionID]
        delete draft.message[sessionID]
        delete draft.messageCursor[sessionID]
        delete draft.messageLoading[sessionID]
        delete draft.pending[sessionID]
        delete draft.permission[sessionID]
        delete draft.form[sessionID]
        for (const [rootID, family] of Object.entries(draft.family)) {
          const next = family.filter((id) => id !== sessionID)
          if (next.length === 0) delete draft.family[rootID]
          else draft.family[rootID] = next
        }
      }),
    )
  }

  function hasLocation<Field extends keyof LocationData>(field: Field, ref?: LocationRef) {
    const id = locationKey(ref ?? defaultLocation())
    return store.location[id]?.[field] !== undefined || sync.has(`location.${field}:${id}`)
  }

  function refreshCatalog(type: CatalogEvent, location: LocationRef) {
    if (type === "provider.updated") return refreshLocation("provider", getResult().location.provider, location)
    if (type === "model.updated") return refreshLocation("model", getResult().location.model, location)
    if (type === "agent.updated") return refreshLocation("agent", getResult().location.agent, location)
    if (type === "command.updated") return refreshLocation("command", getResult().location.command, location)
    refreshLocation("skill", getResult().location.skill, location)
  }

  function refreshLocation<Field extends keyof LocationData>(
    field: Field,
    resource: { invalidate: (ref?: LocationRef) => void; sync: (ref?: LocationRef) => Promise<void> },
    location: LocationRef,
  ) {
    const active = hasLocation(field, location)
    resource.invalidate(location)
    if (active) refresh(() => resource.sync(location))
  }

  // A cached per-location catalog. `sync` loads once per invalidation, keyed by the
  // effective location, and publishes under the server's canonical location; `alias`
  // also publishes under the requested key when the two differ.
  // Reloads usage limits only where something has read them, since each load asks MaiCode Console.
  function refreshUsageLimits(location: LocationRef) {
    const loaded =
      store.location[locationKey(location)]?.usageLimits !== undefined ||
      sync.has(`location.usageLimits:${locationKey(location)}`)
    usageLimits.invalidate(location)
    if (loaded) refresh(() => usageLimits.sync(location))
  }

  function locationResource<Field extends keyof LocationData>(
    field: Field,
    load: (location: ReturnType<typeof locationQuery>) => Promise<{ location: LocationRef; data: LocationData[Field] }>,
    options?: { alias?: boolean },
  ) {
    const publish = (key: string, value: LocationData[Field]) => setStore("location", key, { [field]: value })
    return {
      list: (ref?: LocationRef) => store.location[locationKey(ref ?? defaultLocation())]?.[field],
      sync: (ref?: LocationRef) => {
        const location = ref ?? defaultLocation()
        const id = locationKey(location)
        return sync.run(`location.${field}:${id}`, async () => {
          const response = await load(locationQuery(location))
          const key = locationKey(response.location)
          publish(key, response.data)
          if (options?.alias && key !== id) publish(id, response.data)
        })
      },
      invalidate: (ref?: LocationRef) => sync.invalidate(`location.${field}:${locationKey(ref ?? defaultLocation())}`),
    }
  }

  const vcs = locationResource("vcs", (location) => api().vcs.get({ location }))
  const usageLimits = locationResource("usageLimits", (location) => api().experimental.usage.limits({ location }))
  // Locations whose flags were invalidated by location.shutdown; reconnects skip them until something syncs them again.
  const dormantFlags = new Set<string>()
  const [canonicalDirectory, setCanonicalDirectory] = createStore<Record<string, string>>({})
  const canonicalRef = (location: LocationRef) => {
    const directory = canonicalDirectory[location.directory]
    return directory ? { directory, workspaceID: location.workspaceID } : location
  }
  // A server older than the flag endpoint answers it with a 404 and no JSON body: every flag is off there.
  const flagResource = locationResource("flags", (location) =>
    api()
      .experimental.flag.get({ location })
      .catch((error) => {
        if (!missingEndpoint(error)) throw error
        return { location: { directory: location.directory }, data: {} }
      }),
  )
  const flags = {
    list: (ref?: LocationRef) => {
      const location = ref ?? defaultLocation()
      return flagResource.list(location) ?? flagResource.list(canonicalRef(location))
    },
    sync: (ref?: LocationRef) => {
      const location = canonicalRef(ref ?? defaultLocation())
      dormantFlags.delete(locationKey(location))
      return flagResource.sync(location)
    },
    invalidate: (ref?: LocationRef) => flagResource.invalidate(canonicalRef(ref ?? defaultLocation())),
  }
  const shells = locationResource("shell", async (location) => {
    const response = await api().shell.list({ location })
    const ref = { directory: response.location.directory }
    return {
      location: response.location,
      data: Object.fromEntries(response.data.map((info) => [info.id, { ...info, location: ref }])),
    }
  })

  // Whether a session is the ancestor or one of its descendants, by the parents in loaded session info.
  function withinTree(sessionID: string, ancestorID: string) {
    const seen = new Set<string>()
    let current: string | undefined = sessionID
    while (current && !seen.has(current)) {
      if (current === ancestorID) return true
      seen.add(current)
      current = store.session.info[current]?.parentID
    }
    return false
  }

  // A subagent job's session is the parent of the child it runs, so either can place it in a tree.
  function jobWithin(job: JobInfo, ancestorID: string) {
    return (
      withinTree(job.sessionID, ancestorID) || (job.kind === "subagent" && withinTree(job.childSessionID, ancestorID))
    )
  }

  function removeJobTree(rootID: string) {
    jobUpdates.delete(rootID)
    sync.invalidate(`job:${rootID}`)
    const members = store.jobTree[rootID]
    if (!members) return
    setStore(
      produce((draft) => {
        Object.keys(members).forEach((id) => delete draft.job[id])
        delete draft.jobTree[rootID]
      }),
    )
  }

  return {
    config,
    api,
    refresh,
    restoreMessageFiles,
    refreshFailed,
    settle,
    store,
    setStore,
    defaultLocation,
    setDefaultLocation,
    sessions,
    messageIndex,
    anchored,
    stranded,
    omitFiles,
    stored,
    sync,
    getActiveUpdates: () => activeUpdates,
    setActiveUpdates: (next: Map<string, DataSessionStatus | undefined> | undefined) => {
      activeUpdates = next
    },
    jobUpdates,
    pendingUpdates,
    setSessionActive,
    removePending,
    removePermission,
    removeForm,
    settleForm,
    updatePending,
    outbox,
    sessionOutbox,
    creating,
    sending,
    messageLoads,
    compacting,
    track,
    sendAdmission,
    admitLocal,
    materializeInboxMessage,
    retractLocal,
    streaming,
    streamKey,
    clearStreaming,
    message,
    index,
    listChildren,
    resolveRoot,
    registerSession,
    evictSession,
    getDeletionEpoch: () => deletionEpoch,
    deletedAt,
    clearDeleted,
    markDeleted,
    evictMissing,
    removeSession,
    hasLocation,
    refreshCatalog,
    refreshLocation,
    refreshUsageLimits,
    locationResource,
    vcs,
    usageLimits,
    dormantFlags,
    setCanonicalDirectory,
    canonicalRef,
    flags,
    shells,
    withinTree,
    jobWithin,
    removeJobTree,
  }
}

export type DataRuntime = ReturnType<typeof createDataRuntime>

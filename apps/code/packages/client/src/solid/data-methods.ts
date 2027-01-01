// Client data layer: apply server events and cache API reads into a Solid store.
// Prefer straightforward projection. Invalidated reads revalidate serially so an older
// response cannot commit after its replacement. Reconnect invalidates cached reads;
// active UI owners decide what to sync again.

import type {
  SessionFormCancelInput,
  SessionFormReplyInput,
  JobInfo,
  LocationRef,
  ModelRef,
  PermissionReplyInput,
  SessionMessageInfo,
  SessionInfo,
  SessionInboxInfo,
} from "../promise"
import { SessionID } from "@mdevs/mai-schema/session-id"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { isMessageNotFoundError, isPermissionNotFoundError, type SessionPromptInput } from "../promise"
import { produce, reconcile } from "solid-js/store"
import type { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { batch } from "solid-js"
import {
  type DataSessionStatus,
  type DataPendingStatus,
  messagePageLimit,
  bridgePageLimits,
  locationKey,
  locationQuery,
  optimisticFiles,
  hasDroppedFileData,
  unsettled,
  apart,
  before,
  formRequestOptions,
  CHILD_PAGE,
  SEQUENCE_HANDOFF_MS,
} from "./data-helpers.js"
import type { DataRuntime } from "./data-runtime.js"

export function createDataMethods(rt: DataRuntime) {
  const {
    config,
    api,
    restoreMessageFiles,
    refreshFailed,
    store,
    setStore,
    defaultLocation,
    setDefaultLocation,
    sessions,
    messageIndex,
    anchored,
    stranded,
    stored,
    sync,
    jobUpdates,
    pendingUpdates,
    setSessionActive,
    removePending,
    removePermission,
    settleForm,
    outbox,
    sessionOutbox,
    creating,
    messageLoads,
    compacting,
    track,
    sendAdmission,
    admitLocal,
    materializeInboxMessage,
    retractLocal,
    clearStreaming,
    listChildren,
    resolveRoot,
    registerSession,
    evictSession,
    deletedAt,
    clearDeleted,
    markDeleted,
    evictMissing,
    removeSession,
    locationResource,
    vcs,
    usageLimits,
    setCanonicalDirectory,
    flags,
    shells,
    jobWithin,
  } = rt

  const result = {
    on: config.event.on,
    listen: config.event.listen,
    session: {
      list() {
        return sessions()
      },
      get(sessionID: string) {
        return store.session.info[sessionID]
      },
      missing(sessionID: string) {
        return Boolean(store.session.missing[sessionID])
      },
      forget(sessionID: string) {
        markDeleted(sessionID)
      },
      creating(sessionID: string) {
        return creating.has(sessionID)
      },
      remember(info: SessionInfo) {
        batch(() => {
          clearDeleted(info.id)
          setStore("session", "info", info.id, reconcile(info))
          sync.complete(`session:${info.id}`)
          registerSession(info.id)
        })
      },
      setStatus(sessionID: string, status: DataSessionStatus) {
        setSessionActive(sessionID, status)
      },
      root(sessionID: string) {
        return resolveRoot(sessionID)
      },
      family(sessionID: string) {
        return store.session.family[resolveRoot(sessionID)] ?? []
      },
      /** Clear heavy cached data for the root and all known descendants. */
      evict(sessionID: string) {
        const root = resolveRoot(sessionID)
        batch(() => {
          for (const id of new Set([root, sessionID, ...(store.session.family[root] ?? [])])) evictSession(id)
        })
      },
      cost(sessionID: string) {
        const session = store.session.info[sessionID]
        if (!session) return 0
        if (session.parentID) return session.cost
        return (store.session.family[sessionID] ?? [sessionID]).reduce(
          (total, id) => total + (store.session.info[id]?.cost ?? 0),
          0,
        )
      },
      status(sessionID: string) {
        return store.session.active[sessionID] ?? "idle"
      },
      active() {
        return Object.entries(store.session.active).flatMap(([sessionID, status]) =>
          status === "running" ? [sessionID] : [],
        )
      },
      // Inputs are the pending user and synthetic items; compactions are control items.
      input: {
        list(sessionID: string) {
          return (store.session.pending[sessionID] ?? []).flatMap((item) =>
            item.type === "compaction" ? [] : [item.id],
          )
        },
        has(sessionID: string, inboxID: string) {
          return (
            store.session.pending[sessionID]?.some((item) => item.id === inboxID && item.type !== "compaction") ?? false
          )
        },
      },
      pending: {
        list(sessionID: string) {
          return store.session.pending[sessionID] ?? []
        },
        // An execution's idle boundary promotes every pending steer at once, so a steer only waits behind work
        // once the current execution has delivered input.
        status(sessionID: string, inboxID: string): DataPendingStatus | undefined {
          const pending = store.session.pending[sessionID] ?? []
          const item = pending.find((entry) => entry.id === inboxID && entry.type === "user")
          if (!item) return undefined
          if (item.delivery === "queue") return "queued"
          const messages = store.session.message[sessionID] ?? []
          const boundary = messages.findLastIndex((entry) => entry.type === "idle")
          if ((store.session.active[sessionID] ?? "idle") === "idle")
            return boundary >= 0 && item.time.created <= messages[boundary].time.created ? "stranded" : "starting"
          return messages
            .slice(boundary + 1)
            .some((entry) => entry.type === "user" && !pending.some((other) => other.id === entry.id))
            ? "steering"
            : "starting"
        },
        sync(sessionID: string) {
          return sync.run(`session.pending:${sessionID}`, async () => {
            const started = rt.getDeletionEpoch()
            const updates = new Map<string, SessionInboxInfo | SessionInbox.Delivery | undefined>()
            pendingUpdates.set(sessionID, updates)
            try {
              const snapshot = await api().session.inbox.list({ sessionID }).catch(evictMissing)
              if ((deletedAt.get(sessionID) ?? 0) > started) return
              // Events can overtake this HTTP response on a remote connection.
              // Reconcile them before an older snapshot can resurrect delivered input.
              const current = new Map(snapshot.map((item) => [item.id, item]))
              updates.forEach((item, id) => {
                if (item === undefined) current.delete(id)
                else if (typeof item === "string") {
                  const existing = current.get(id)
                  if (existing) current.set(id, { ...existing, delivery: item })
                } else current.set(id, item)
              })
              const pending = [...current.values()]
              // A positive read acknowledges admission even when its SSE echo is delayed.
              pending.forEach((item) => outbox.delete(item.id))
              // Compactions also coalesce by Session, not just by the proposed ID.
              if (pending.some((item) => item.type === "compaction"))
                store.session.pending[sessionID]
                  ?.filter((item) => item.type === "compaction")
                  .forEach((item) => outbox.delete(item.id))
              // Keep optimistic rows still awaiting their echo: this fetch may
              // have raced ahead of an in-flight admission the server does not
              // know about yet.
              const inflight = (store.session.pending[sessionID] ?? []).filter((item) => outbox.has(item.id))
              const merged = inflight.length === 0 ? pending : [...pending, ...inflight]
              const listed = new Set(merged.map((item) => item.id))
              const dropped = result.session.input.list(sessionID).filter((id) => !listed.has(id))
              if (dropped.length > 0) stranded.set(sessionID, new Set([...(stranded.get(sessionID) ?? []), ...dropped]))
              batch(() => {
                setStore("session", "pending", sessionID, reconcile(merged))
                merged.forEach(materializeInboxMessage)
              })
            } finally {
              if (pendingUpdates.get(sessionID) === updates) pendingUpdates.delete(sessionID)
            }
          })
        },
        invalidate(sessionID: string) {
          sync.invalidate(`session.pending:${sessionID}`)
        },
      },
      // Optimistic session creation: admit a local record under a
      // client-minted ID so a session view can mount immediately, then create
      // the session on the server. The session.created echo re-syncs the
      // record by ID, so the durable payload replaces the client's guess.
      // Returns the ID synchronously along with the in-flight request:
      // callers gate session-dependent sends on the request (prompt() gates
      // itself on any in-flight create of its session automatically).
      create(input: {
        id?: string
        title?: string
        agent?: string
        model?: ModelRef
        location?: LocationRef
        projectID?: string
      }) {
        const { projectID, ...payload } = input
        const id = payload.id ?? SessionID.create()
        const location = payload.location ?? defaultLocation()
        const fresh = !store.session.info[id]
        clearDeleted(id)
        if (fresh) {
          const now = Date.now()
          sessionOutbox.add(id)
          result.session.remember({
            id,
            projectID: projectID ?? store.location[locationKey(location)]?.info?.project.id ?? "",
            agent: payload.agent,
            model: payload.model,
            cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            time: { created: now, updated: now },
            title: payload.title,
            location,
          })
          // A mounted optimistic session must not fetch its empty collections
          // before creation settles. The session.created echo re-syncs info.
          sync.complete(`session.family:${id}`)
          sync.complete(`session.pending:${id}`)
          sync.complete(`session.message:${id}`)
          anchored.add(id)
        }
        // Wrapped so even a synchronous client failure reaches the rollback.
        const request = Promise.resolve()
          .then(() => api().session.create({ ...payload, id, location }))
          .then((info) => {
            sessionOutbox.delete(id)
            result.session.remember(info)
            return info
          })
          .catch((error) => {
            // Roll back only a record this call admitted and neither the echo
            // nor the response has acknowledged: anything else is server state.
            if (fresh && sessionOutbox.delete(id)) removeSession(id)
            throw error
          })
        if (fresh) track(creating, id, request)
        return { id, request }
      },
      compact(input: { sessionID: string; model?: ModelRef }) {
        const active = compacting.get(input.sessionID)
        if (active) return active.request
        // A known pending control ID may be consumed while setup waits. Propose
        // a fresh ID and let the server coalesce, without duplicating its row.
        const id = SessionMessage.ID.create()
        if (!store.session.pending[input.sessionID]?.some((item) => item.type === "compaction")) {
          outbox.add(id)
          admitLocal({
            id,
            sessionID: input.sessionID,
            time: { created: Date.now() },
            type: "compaction",
            delivery: "steer",
            payload: {},
          })
        }
        // Compaction admission can coalesce onto a different ID. Retire the
        // speculative row on an echo, and remember consumed IDs until the POST
        // settles so its older response cannot resurrect a queued row.
        const observed = new Set<string>()
        const request = sendAdmission(input.sessionID, async () => {
          if (input.model) await api().session.switchModel({ sessionID: input.sessionID, model: input.model })
          return api().session.compact({ sessionID: input.sessionID, id })
        })
          .then((item) => {
            batch(() => {
              outbox.delete(id)
              if (item.id !== id) removePending(input.sessionID, id)
              if (!observed.has(item.id) && !messageIndex.get(input.sessionID)?.has(item.id)) admitLocal(item)
            })
            return item
          })
          .catch((error) => {
            if (outbox.delete(id)) removePending(input.sessionID, id)
            throw error
          })
          .finally(() => {
            if (compacting.get(input.sessionID)?.request === request) compacting.delete(input.sessionID)
          })
        compacting.set(input.sessionID, { id, observed, request })
        return request
      },
      // Runs a session request this layer does not model, such as a shell or a
      // server command, in the session's send chain: `prepare` and then `send`
      // start once the prompts, compactions and sequenced requests made before
      // it have left, so the server receives them in the order they were made.
      // The chain keeps the order in which requests leave, not the work they
      // start: such a request can stay open for as long as that work runs, as a
      // shell command's does until its process exits. Its link therefore ends
      // when the request settles or has had `SEQUENCE_HANDOFF_MS` to reach the
      // server, whichever is first.
      sequence<Value>(sessionID: string, send: () => Promise<Value>, prepare?: () => Promise<unknown>) {
        const left = Promise.withResolvers<void>()
        return sendAdmission(
          sessionID,
          async () => {
            await prepare?.()
            const request = send()
            left.resolve()
            return request
          },
          undefined,
          (request) =>
            Promise.race([
              request,
              left.promise.then(() => new Promise((resolve) => setTimeout(resolve, SEQUENCE_HANDOFF_MS))),
            ]),
        )
      },
      // Optimistic prompt admission: render the prompt immediately under a
      // client-minted ID, send it, and let the durable inbox.enqueued echo
      // upsert that same ID with the server's payload. Server admission is
      // idempotent per ID, so retrying with the identical payload cannot
      // double-admit.
      prompt(input: SessionPromptInput & { gate?: Promise<unknown>; prepare?: () => Promise<unknown> }) {
        const { gate, prepare, ...request } = input
        const id = request.id ?? SessionMessage.ID.create()
        // A retry may reuse an ID that is already rendered — and possibly
        // already durable. Admit optimistically only for new IDs so a failed
        // retry cannot roll back acknowledged state.
        const fresh =
          !messageIndex.get(request.sessionID)?.has(id) &&
          !store.session.pending[request.sessionID]?.some((item) => item.id === id)
        if (fresh) {
          const files = optimisticFiles(request.files)
          const payload: Extract<SessionInboxInfo, { type: "user" }>["payload"] = {
            text: request.text,
            agents: request.agents?.map((agent) => ({ ...agent })),
            metadata: request.metadata,
          }
          if (files) payload.files = files
          outbox.add(id)
          admitLocal({
            id,
            sessionID: request.sessionID,
            time: { created: Date.now() },
            type: "user",
            delivery: request.delivery ?? "steer",
            // File-URI attachments and skills stay off the optimistic row: their durable
            // forms are server-loaded (content, mime, resolution), so they
            // fill in when the echo upserts the row. Inline data URLs already carry
            // their mime and base64 payload, so they render immediately.
            payload,
          })
        }
        return sendAdmission(
          request.sessionID,
          async () => {
            await prepare?.()
            return api().session.prompt({ ...request, id })
          },
          gate,
        ).catch((error) => {
          // Roll back only rows this call admitted and the server has not
          // acknowledged: anything else is server state.
          if (fresh && outbox.delete(id)) retractLocal(request.sessionID, id)
          throw error
        })
      },
      sync(sessionID: string, options?: { children?: boolean }) {
        return sync.run(options?.children ? `session.family:${sessionID}` : `session:${sessionID}`, async () => {
          const started = rt.getDeletionEpoch()
          const [info, children] = await Promise.all([
            api().session.get({ sessionID }).catch(evictMissing),
            options?.children ? listChildren({ parentID: sessionID, order: "desc", limit: CHILD_PAGE }) : [],
          ])
          const sessions = [info, ...children].filter((session) => (deletedAt.get(session.id) ?? 0) <= started)
          batch(() => {
            setStore(
              "session",
              "info",
              produce((draft) => {
                for (const session of sessions) draft[session.id] = session
              }),
            )
            for (const session of sessions) {
              clearDeleted(session.id)
              sync.complete(`session:${session.id}`)
              registerSession(session.id)
            }
          })
        })
      },
      invalidate(sessionID: string) {
        sync.invalidate(`session:${sessionID}`)
      },
      message: {
        list(sessionID: string) {
          return store.session.message[sessionID] ?? []
        },
        get(sessionID: string, messageID: string) {
          const messages = store.session.message[sessionID]
          const position = messageIndex.get(sessionID)?.get(messageID)
          return position === undefined ? undefined : messages?.[position]
        },
        /** Re-reads every loaded message whose tool file data was dropped, for a client that starts showing tool files. */
        restoreFiles() {
          const sessions = Object.entries(store.session.message).flatMap(([sessionID, messages]) => {
            const ids = (messages ?? []).filter(hasDroppedFileData).map((item) => item.id)
            return ids.length === 0 ? [] : [{ sessionID, ids }]
          })
          // Each session's messages are re-read one at a time, so many screenshots don't fan out at once.
          return Promise.all(
            sessions.map((session) =>
              session.ids.reduce(
                (previous, messageID) =>
                  previous.then(() => restoreMessageFiles(session.sessionID, messageID).catch(refreshFailed)),
                Promise.resolve(),
              ),
            ),
          )
        },
        sync(sessionID: string) {
          return sync.run(`session.message:${sessionID}`, async () => {
            const started = rt.getDeletionEpoch()
            // The loaded messages that are where the server has them, oldest first. An input's row sits where it was
            // admitted until its delivery moves it, so it is not history.
            const history = () => {
              if (!anchored.has(sessionID)) return []
              const inputs = new Set(result.session.input.list(sessionID))
              return (store.session.message[sessionID] ?? []).filter(
                (item) => !outbox.has(item.id) && !inputs.has(item.id) && !stranded.get(sessionID)?.has(item.id),
              )
            }
            const newest = await api()
              .message.list({
                sessionID,
                limit: config.initialMessageLimit?.() ?? messagePageLimit,
                order: "desc",
              })
              .catch(evictMissing)
            if ((deletedAt.get(sessionID) ?? 0) > started) return
            const pages = [newest]
            const read = () => pages.flatMap((page) => page.data).toReversed()
            // More than one page arrived while its events were missed, so messages lie between the newest page and
            // the loaded history. Older pages close the gap. After a longer absence only the newest messages stay,
            // as on a first read: the transcript never skips messages.
            for (const limit of bridgePageLimits) {
              const next = pages.at(-1)?.cursor.next
              if (!next || !apart(history(), read())) break
              pages.push(await api().message.list({ sessionID, limit, cursor: next }).catch(evictMissing))
              if ((deletedAt.get(sessionID) ?? 0) > started) return
            }
            const fetched = read().map(stored)
            // A kept message that was still running may have changed while its events were missed.
            const refreshed = new Map(
              (
                await Promise.all(
                  (before(history(), fetched) ?? []).filter(unsettled).map((item) =>
                    api()
                      .session.message.get({ sessionID, messageID: item.id })
                      .then(stored)
                      .catch((error) => (isMessageNotFoundError(error) ? undefined : evictMissing(error))),
                  ),
                )
              ).flatMap((item) => (item ? [[item.id, item] as const] : [])),
            )
            if ((deletedAt.get(sessionID) ?? 0) > started) return
            // Same protection as the pending sync: a re-fetch racing an
            // admission must not wipe its local transcript row.
            const ids = new Set(fetched.map((item) => item.id))
            const admitted = new Set(
              (store.session.pending[sessionID] ?? []).flatMap((item) =>
                item.type === "user" || item.type === "synthetic" ? [item.id] : [],
              ),
            )
            const local = (store.session.message[sessionID] ?? []).filter(
              (item) => !ids.has(item.id) && (outbox.has(item.id) || admitted.has(item.id)),
            )
            // The pages the reader loaded stay when the fetched messages start inside them: the messages before
            // that point cannot have been removed, since a revert removes from its boundary to the end.
            const kept = before(history(), fetched)?.map((item) => refreshed.get(item.id) ?? item)
            const messages = [...(kept ?? []), ...fetched, ...local]
            // The transcript only holds delivered input, so a pending row it contains missed its
            // inbox.delivered event (and maybe its enqueued echo) while the event stream was down.
            const delivered = [...admitted].filter((id) => ids.has(id))
            batch(() => {
              delivered.forEach((id) => {
                outbox.delete(id)
                removePending(sessionID, id)
              })
              anchored.add(sessionID)
              stranded.delete(sessionID)
              // A reload can replace a part whose stream this client was following with the server's empty read.
              clearStreaming(new Set(messages.map((message) => message.id)))
              messageIndex.set(sessionID, new Map(messages.map((message, index) => [message.id, index])))
              setStore("session", "message", sessionID, reconcile(messages))
              // Kept pages keep the cursor to the page before them.
              if (!kept) setStore("session", "messageCursor", sessionID, pages.at(-1)?.cursor.next ?? undefined)
            })
          })
        },
        more(sessionID: string) {
          return store.session.messageCursor[sessionID] !== undefined
        },
        loading(sessionID: string) {
          return store.session.messageLoading[sessionID] ?? false
        },
        async loadMore(
          sessionID: string,
          options?: {
            all?: boolean
            signal?: AbortSignal
            /** Runs synchronously inside the store-publication batch. */
            beforePublish?: () => void
          },
        ) {
          const signal = options?.signal
          if (signal?.aborted) return
          while (messageLoads.has(sessionID)) {
            const published = await (() => {
              const pending = messageLoads.get(sessionID)
              if (!signal) return pending
              const aborted = Promise.withResolvers<void>()
              const cancel = () => aborted.resolve()
              signal.addEventListener("abort", cancel, { once: true })
              return Promise.race([pending, aborted.promise])
                .catch((error) => {
                  if (!signal.aborted) throw error
                })
                .finally(() => signal.removeEventListener("abort", cancel))
            })()
            if ((!options?.all && published) || signal?.aborted) return
          }
          const cursor = store.session.messageCursor[sessionID]
          if (!cursor || signal?.aborted) return
          setStore("session", "messageLoading", sessionID, true)
          const request = (async () => {
            const fetched: SessionMessageInfo[] = []
            let next: string | undefined = cursor
            do {
              const response = await api().message.list(
                {
                  sessionID,
                  limit: options?.all ? 200 : messagePageLimit,
                  cursor: next,
                },
                { signal },
              )
              if (signal?.aborted) return
              fetched.push(...response.data.map(stored))
              next = response.cursor.next ?? undefined
              if (!options?.all) break
            } while (next)
            // A newer read replaced the transcript this page continues, so the page no longer adjoins it.
            if (store.session.messageCursor[sessionID] !== cursor) return
            // A jump through history publishes once, not once per page of offscreen messages.
            const existing = store.session.message[sessionID] ?? []
            const ids = new Set(existing.map((item) => item.id))
            const messages = [...fetched.reverse().filter((item) => !ids.has(item.id)), ...existing]
            batch(() => {
              options?.beforePublish?.()
              messageIndex.set(sessionID, new Map(messages.map((item, position) => [item.id, position])))
              setStore("session", "message", sessionID, reconcile(messages))
              setStore("session", "messageCursor", sessionID, next)
            })
            return true
          })()
            .catch((error) => {
              if (!signal?.aborted) throw error
            })
            .finally(() => setStore("session", "messageLoading", sessionID, false))
          track(messageLoads, sessionID, request)
          await request
        },
        invalidate(sessionID: string) {
          sync.invalidate(`session.message:${sessionID}`)
        },
      },
      permission: {
        list(sessionID: string) {
          return store.session.permission[sessionID]
        },
        sessions() {
          return Object.entries(store.session.permission).flatMap(([sessionID, requests]) =>
            requests.length > 0 ? [sessionID] : [],
          )
        },
        sync(sessionID: string) {
          return sync.run(`session.permission:${sessionID}`, async () => {
            const started = rt.getDeletionEpoch()
            const list = await api().permission.list({ sessionID }).catch(evictMissing)
            if ((deletedAt.get(sessionID) ?? 0) > started) return
            // Most synced sessions have nothing pending; storing an empty list still wakes every family reader.
            if (list.length === 0 && !store.session.permission[sessionID]?.length) return
            setStore("session", "permission", sessionID, list)
          })
        },
        invalidate(sessionID: string) {
          sync.invalidate(`session.permission:${sessionID}`)
        },
        async reply(input: PermissionReplyInput) {
          await api()
            .permission.reply(input)
            .catch((error: unknown) => {
              if (!isPermissionNotFoundError(error)) throw error
            })
          removePermission(input.sessionID, input.requestID)
        },
      },
      form: {
        list(sessionID: string, ref?: LocationRef) {
          const forms = store.session.form[sessionID]
          if (sessionID !== "global") return forms
          if (!ref) return
          const key = locationKey(ref)
          return forms?.filter((form) => form.location && locationKey(form.location) === key)
        },
        sessions() {
          return Object.entries(store.session.form).flatMap(([sessionID, forms]) =>
            sessionID !== "global" && forms.length > 0 ? [sessionID] : [],
          )
        },
        sync(sessionID: string, ref?: LocationRef) {
          const key = `session.form:${sessionID}:${sessionID === "global" ? locationKey(ref ?? defaultLocation()) : ""}`
          return sync.run(key, async () => {
            if (sessionID === "global") {
              const response = await api().form.list({
                location: locationQuery(ref ?? defaultLocation()),
              })
              const location = {
                directory: response.location.directory,
              }
              const locationID = locationKey(location)
              setStore("session", "form", sessionID, [
                ...(store.session.form[sessionID] ?? []).filter(
                  (form) => form.location && locationKey(form.location) !== locationID,
                ),
                ...response.data.filter((form) => form.sessionID === "global").map((form) => ({ ...form, location })),
              ])
              return
            }
            const started = rt.getDeletionEpoch()
            const list = await api().session.form.list({ sessionID }).catch(evictMissing)
            if ((deletedAt.get(sessionID) ?? 0) > started) return
            if (list.length === 0 && !store.session.form[sessionID]?.length) return
            setStore("session", "form", sessionID, list)
          })
        },
        invalidate(sessionID: string, ref?: LocationRef) {
          sync.invalidate(
            `session.form:${sessionID}:${sessionID === "global" ? locationKey(ref ?? defaultLocation()) : ""}`,
          )
        },
        reply(input: SessionFormReplyInput, ref?: LocationRef) {
          return settleForm(input, ref, api().session.form.reply(input, formRequestOptions(input.sessionID, ref)))
        },
        cancel(input: SessionFormCancelInput, ref?: LocationRef) {
          return settleForm(input, ref, api().session.form.cancel(input, formRequestOptions(input.sessionID, ref)))
        },
      },
    },
    project: {
      list() {
        return Object.values(store.project.info)
          .filter((project) => project.time.archived === undefined)
          .toSorted((a, b) => b.time.active - a.time.active)
      },
      get(projectID: string) {
        return store.project.info[projectID]
      },
      sync() {
        return sync.run("project", async () => {
          const projects = await api().project.list()
          setStore("project", "info", reconcile(Object.fromEntries(projects.map((project) => [project.id, project]))))
        })
      },
      invalidate() {
        sync.invalidate("project")
      },
      permission: {
        list(projectID: string) {
          return store.project.permission[projectID]
        },
        sync(projectID: string) {
          return sync.run(`project.permission:${projectID}`, async () => {
            setStore("project", "permission", projectID, await api().permission.saved.list({ projectID }))
          })
        },
        invalidate(projectID: string) {
          sync.invalidate(`project.permission:${projectID}`)
        },
      },
    },
    shell: {
      list(location?: LocationRef) {
        return Object.values(shells.list(location) ?? {})
      },
      listBySession(sessionID: string) {
        return Object.values(store.location)
          .flatMap((data) => Object.values(data.shell ?? {}))
          .filter((shell) => shell.metadata.sessionID === sessionID)
      },
      get(id: string) {
        return Object.values(store.location)
          .map((data) => data.shell?.[id])
          .find((shell) => shell !== undefined)
      },
      sync: shells.sync,
      invalidate: shells.invalidate,
    },
    job: {
      // Running jobs owned by the session or any session below it: a synced tree's listed members, plus jobs whose
      // owner loaded session info places below it.
      list(sessionID: string) {
        const members = store.jobTree[sessionID]
        return Object.values(store.job).filter((job) => members?.[job.id] || jobWithin(job, sessionID))
      },
      sync(sessionID: string) {
        return sync.run(`job:${sessionID}`, async () => {
          const updates = new Map<string, JobInfo | undefined>()
          jobUpdates.set(sessionID, updates)
          const list = await api()
            .experimental.job.list({ sessionID, descendants: true, status: "running" })
            .catch((error: unknown) => {
              if (jobUpdates.get(sessionID) === updates) jobUpdates.delete(sessionID)
              return evictMissing(error)
            })
          if (jobUpdates.get(sessionID) !== updates) return
          jobUpdates.delete(sessionID)
          const listed = new Map(list.map((job) => [job.id, job]))
          const next = new Map(listed)
          updates.forEach((info, id) => {
            if (!info) return next.delete(id)
            if (listed.has(id) || jobWithin(info, sessionID)) next.set(id, info)
          })
          const previous = store.jobTree[sessionID] ?? {}
          setStore(
            produce((draft) => {
              Object.values(draft.job).forEach((job) => {
                if (next.has(job.id)) return
                if (previous[job.id] || jobWithin(job, sessionID)) delete draft.job[job.id]
              })
              next.forEach((job, id) => (draft.job[id] = job))
              draft.jobTree[sessionID] = Object.fromEntries([...next.keys()].map((id) => [id, true as const]))
            }),
          )
        })
      },
      invalidate(sessionID: string) {
        sync.invalidate(`job:${sessionID}`)
      },
    },
    location: {
      info(ref?: LocationRef) {
        return store.location[locationKey(ref ?? defaultLocation())]?.info
      },
      default() {
        return defaultLocation()
      },
      syncInfo(ref?: LocationRef) {
        const current = ref ?? defaultLocation()
        return sync.run(`location:${locationKey(current)}`, async () => {
          const location = await api().location.get({ location: locationQuery(current) })
          const key = locationKey(location)
          if (!store.location[key]) setStore("location", key, {})
          setStore("location", key, "info", location)
          if (location.directory !== current.directory) setCanonicalDirectory(current.directory, location.directory)
          if (!ref) {
            setDefaultLocation({ directory: location.directory })
          }
        })
      },
      async sync(ref?: LocationRef) {
        await result.location.syncInfo(ref)
        const location = ref ?? defaultLocation()
        await Promise.all([
          flags.sync(location),
          result.location.vcs.sync(location),
          result.location.agent.sync(location),
          result.location.command.sync(location),
          result.location.integration.sync(location),
          result.location.mcp.server.sync(location),
          result.location.mcp.resource.sync(location),
          result.location.model.sync(location),
          result.location.provider.sync(location),
          result.location.reference.sync(location),
          result.location.skill.sync(location),
          result.shell.sync(location),
          result.session.form.sync("global", location),
        ])
      },
      invalidate(ref?: LocationRef) {
        const location = ref ?? defaultLocation()
        sync.invalidate(`location:${locationKey(location)}`)
        result.location.vcs.invalidate(location)
        result.location.agent.invalidate(location)
        result.location.command.invalidate(location)
        result.location.config.invalidate(location)
        result.location.integration.invalidate(location)
        result.location.mcp.server.invalidate(location)
        result.location.mcp.resource.invalidate(location)
        result.location.model.invalidate(location)
        result.location.provider.invalidate(location)
        result.location.reference.invalidate(location)
        result.location.skill.invalidate(location)
        flags.invalidate(location)
        result.shell.invalidate(location)
        result.session.form.invalidate("global", location)
      },
      vcs: { info: vcs.list, sync: vcs.sync, invalidate: vcs.invalidate },
      flag(key: string, ref?: LocationRef) {
        return flags.list(ref)?.[key] === true
      },
      flags: { list: flags.list, sync: flags.sync, invalidate: flags.invalidate },
      usage: { limits: usageLimits.list, sync: usageLimits.sync, invalidate: usageLimits.invalidate },
      agent: locationResource("agent", (location) => api().agent.list({ location })),
      command: locationResource("command", (location) => api().command.list({ location })),
      config: locationResource("config", async (location) => ({
        location: { directory: location.directory },
        data: await api().config.get({ location }),
      })),
      integration: locationResource("integration", (location) => api().integration.list({ location })),
      mcp: {
        server: locationResource("mcpServer", (location) => api().mcp.list({ location })),
        resource: locationResource("mcpResource", async (location) => {
          const response = await api().mcp.resource.catalog({ location })
          return { location: response.location, data: response.data.resources }
        }),
      },
      model: locationResource("model", (location) => api().model.list({ location }), { alias: true }),
      provider: locationResource("provider", (location) => api().provider.list({ location }), { alias: true }),
      reference: locationResource("reference", (location) => api().reference.list({ location })),
      websearch: {
        list(location?: LocationRef) {
          return store.location[locationKey(location ?? defaultLocation())]?.websearch
        },
        async refresh(ref?: LocationRef) {
          const input = { location: locationQuery(ref ?? defaultLocation()) }
          const providers = await api().websearch.providers(input)
          const key = locationKey(providers.location)
          setStore("location", key, { websearch: providers.data })
        },
      },
      skill: locationResource("skill", (location) => api().skill.list({ location })),
    },
  }

  return result
}

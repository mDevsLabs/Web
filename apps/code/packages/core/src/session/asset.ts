export * as SessionAsset from "./asset.js"

import { and, asc, desc, eq, lt, type SQL } from "drizzle-orm"
import { Cause, Clock, Context, Effect, Layer, Semaphore, Stream } from "effect"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { SessionAsset } from "@mdevs/mai-schema/session-asset"
import type { Session } from "@mdevs/mai-schema/session"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { Environment } from "../environment/index.js"
import { Environments } from "../environments.js"
import { SessionEvent } from "./event.js"
import { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"
import { SessionAssetTable, SessionMessageTable, SessionTable } from "./sql.js"
import { extract, toInfo } from "./asset/extract.js"
import {
  CHECK_TIMEOUT,
  indexMessages,
  indexSession,
  sweep,
  type DatabaseService,
  type Diff,
  type Placement,
  type Row,
} from "./asset/index.js"

export { extract }

export interface ListResult {
  readonly data: ReadonlyArray<SessionAsset.Info>
  readonly cursor: { readonly next?: SessionAsset.ListCursor }
  readonly counts?: SessionAsset.Counts
}

export interface Interface {
  /**
   * A session's assets, oldest first. Brings the index up to date with the session's events first, so it is correct
   * for sessions from before the index and after a restart; from then on, events keep it current.
   */
  readonly list: (session: Session.Info, input?: SessionAsset.ListInput) => Effect.Effect<ListResult>
  /** One asset the session shows now: nothing for an unknown ID or one a staged revert hides. */
  readonly get: (session: Session.Info, assetID: string) => Effect.Effect<SessionAsset.Info | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-SessionAsset") {}

const DEFAULT_LIMIT = 100

const SESSION_EVENTS: ReadonlySet<string> = new Set(
  SessionEvent.DurableDefinitions.map((definition) => definition.type),
)

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const db = (yield* Database.Service).db
    const environments = yield* Environments.Service
    const scope = yield* Effect.scope
    // The sessions a client listed since this process started, which events keep current; any other catches up when
    // it is listed. Each has its own writer and its own events, so a slow machine or sandbox holds up only its own.
    const followed = new Map<SessionSchema.ID, Follow>()
    const follow = (sessionID: SessionSchema.ID) => {
      const existing = followed.get(sessionID)
      if (existing) return existing
      const created: Follow = {
        lock: Semaphore.makeUnsafe(1),
        pending: [],
        draining: false,
        unchecked: new Set(),
        retryAt: 0,
      }
      followed.set(sessionID, created)
      return created
    }

    /**
     * Where a session's files are. Its environment is left out while it can't answer without being woken, as a cold
     * sandbox: then files are not checked, and the rows they have stay.
     */
    const placement = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const row = yield* db
        .select({ directory: SessionTable.directory, workspaceID: SessionTable.workspace_id })
        .from(SessionTable)
        .where(eq(SessionTable.id, sessionID))
        .get()
        .pipe(Effect.orDie)
      if (!row) return undefined
      const environmentID = row.workspaceID === null ? Environment.localID : Environment.ID.make(row.workspaceID)
      if ((yield* environments.availability(environmentID))._tag !== "Ready")
        return { directory: row.directory, environmentID } satisfies Placement
      const environment = yield* environments.get(environmentID)
      const home = environment.home
        ? yield* environment.home.pipe(
            Effect.timeout(CHECK_TIMEOUT),
            Effect.orElseSucceed(() => undefined),
          )
        : undefined
      return { directory: row.directory, environmentID, environment, home } satisfies Placement
    })

    // A staged revert hides its message and what follows, so a client learns of changes to those rows only once it is
    // cleared, when it lists again.
    const publish = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, diff: Diff) {
      const hidden = yield* revertSeq(db, sessionID)
      const shown = (row: Row) => hidden === undefined || row.seq < hidden
      for (const row of diff.added.filter(shown))
        yield* bus.publish(SessionAsset.Event.Added, { sessionID, asset: toInfo(row) })
      for (const row of diff.updated.filter(shown))
        yield* bus.publish(SessionAsset.Event.Updated, { sessionID, asset: toInfo(row) })
      for (const row of diff.removed.filter(shown))
        yield* bus.publish(SessionAsset.Event.Removed, { sessionID, assetID: row.id })
    })

    /** Indexes messages again, and remembers which of them still name files that could not be checked. */
    const reindex = Effect.fnUntraced(function* (
      sessionID: SessionSchema.ID,
      state: Follow,
      place: Placement,
      messageIDs: ReadonlyArray<SessionMessage.ID>,
    ) {
      const indexed = yield* indexMessages(db, sessionID, place, messageIDs)
      yield* publish(sessionID, indexed.diff)
      for (const messageID of messageIDs)
        if (indexed.unchecked.has(messageID)) state.unchecked.add(messageID)
        else state.unchecked.delete(messageID)
      yield* backOff(state, place, indexed.unchecked)
    })

    const catchUp = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, state: Follow, latest: number) {
      // A move or gap handled during a read may already have caught up past that read's target.
      const current = state.seq !== undefined && state.seq >= latest
      if (current && state.unchecked.size === 0) return
      const place = yield* placement(sessionID)
      // Deleted, as while a list waited for its writer.
      if (!place) {
        followed.delete(sessionID)
        return
      }
      // Nothing happened since: only the files that could not be checked are, once the environment answers.
      if (current) {
        if (place.environment) yield* reindex(sessionID, state, place, [...state.unchecked])
        return
      }
      const indexed = yield* indexSession(db, sessionID, place)
      yield* publish(sessionID, indexed.diff)
      state.seq = latest
      state.unchecked = new Set(indexed.unchecked)
      yield* backOff(state, place, indexed.unchecked)
    })

    const handle = Effect.fnUntraced(function* (state: Follow, event: SessionEvent.DurableEvent) {
      const sessionID = event.data.sessionID
      if (event.type === SessionEvent.Deleted.type) {
        followed.delete(sessionID)
        state.pending.length = 0
        return
      }
      const cursor = state.seq
      if (cursor !== undefined && event.durable.seq <= cursor) return
      // A gap means an event this process never saw, as one published elsewhere, or an index that failed: index the
      // whole session again. So does a move, as paths resolve against the session's directory.
      if (cursor === undefined || event.durable.seq !== cursor + 1 || event.type === SessionEvent.Moved.type)
        return yield* catchUp(sessionID, state, yield* Bus.latestSequence(db, sessionID))
      // A run that ends settles the reply it was writing, which no step ended: its text is read now.
      const messageID = SETTLING.has(event.type) ? yield* lastAssistant(db, sessionID) : changedMessage(event)
      // Files that could not be checked are checked again on a later event once the environment answers, but not more
      // often than {@link RETRY_AFTER} while it answers and they still can't be.
      const retry = state.unchecked.size > 0 && (yield* Clock.currentTimeMillis) >= state.retryAt
      const place = messageID || retry ? yield* placement(sessionID) : undefined
      const messages = [
        ...(messageID ? [messageID] : []),
        ...(retry && place?.environment ? [...state.unchecked].filter((id) => id !== messageID) : []),
      ]
      if (place && messages.length > 0) yield* reindex(sessionID, state, place, messages)
      if (event.type === SessionEvent.RevertEvent.Committed.type) yield* publish(sessionID, yield* sweep(db, sessionID))
      state.seq = event.durable.seq
    })

    // Only the worker removes a failed event; the next event or list will recover from the gap.
    const next = Effect.fnUntraced(function* (state: Follow) {
      const event = state.pending.shift()
      if (event) yield* handle(state, event)
    })

    // Each session's events in order, one session at a time, so a slow check holds up only its own session.
    const drain = (sessionID: SessionSchema.ID, state: Follow): Effect.Effect<void> =>
      Effect.suspend(() => {
        if (!state.pending.length) {
          state.draining = false
          return Effect.void
        }
        return state.lock
          .withPermits(1)(next(state))
          .pipe(
            // What failed is indexed again on the session's next event or list. Interrupted, as when the server
            // stops, it stops.
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.failCause(cause)
                : Effect.logWarning("could not index session assets", { sessionID, cause }),
            ),
            Effect.andThen(drain(sessionID, state)),
          )
      })

    yield* bus.subscribe().pipe(
      // Every durable session event, so a gap in a session's sequence is seen.
      Stream.filter((event) => SESSION_EVENTS.has(event.type)),
      // The inventory doesn't keep its members' types; these are SessionEvent.Durable's.
      Stream.map((event) => event as SessionEvent.DurableEvent),
      Stream.runForEach((event) => {
        // A session no client listed changes nothing here.
        const state = followed.get(event.data.sessionID)
        if (!state) return Effect.void
        state.pending.push(event)
        if (state.draining) return Effect.void
        state.draining = true
        return drain(event.data.sessionID, state).pipe(Effect.forkIn(scope, { startImmediately: true }), Effect.asVoid)
      }),
      Effect.forkScoped({ startImmediately: true }),
    )

    const sync = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, state: Follow) {
      // Stop at the sequence this read observed, even if the session keeps streaming.
      const latest = yield* Bus.latestSequence(db, sessionID)
      while (state.pending[0] && state.pending[0].durable.seq <= latest) {
        // A cancelled reader must leave the event for the worker waiting on this lock.
        const event = state.pending[0]
        yield* handle(state, event)
        if (state.pending[0] === event) state.pending.shift()
        if (state.seq !== undefined && state.seq >= latest) break
      }
      yield* catchUp(sessionID, state, latest)
    })

    /** The rows a session shows now, oldest first: a staged revert hides its message and everything after it. */
    const visible = Effect.fnUntraced(function* (session: Session.Info, where?: SQL) {
      const state = follow(session.id)
      yield* state.lock.withPermits(1)(sync(session.id, state))
      // Read now: the revert may have been staged or cleared while the list waited for the session's writer.
      const boundary = yield* revertSeq(db, session.id)
      return yield* db
        .select()
        .from(SessionAssetTable)
        .where(
          and(
            eq(SessionAssetTable.session_id, session.id),
            boundary === undefined ? undefined : lt(SessionAssetTable.seq, boundary),
            where,
          ),
        )
        .orderBy(asc(SessionAssetTable.seq), asc(SessionAssetTable.position))
        .all()
        .pipe(Effect.orDie)
    })

    const list = Effect.fn("SessionAsset.list")(function* (session: Session.Info, input?: SessionAsset.ListInput) {
      const rows = yield* visible(
        session,
        and(
          input?.source ? eq(SessionAssetTable.source, input.source) : undefined,
          input?.messageID ? eq(SessionAssetTable.message_id, input.messageID) : undefined,
        ),
      )
      // A session holds a few hundred at most, so filters, the first appearance of each file and the page are picked
      // here. The first appearance wins whatever the order.
      const seen = new Set<string>()
      const distinct = input?.distinct ? rows.filter((row) => !seen.has(row.key) && seen.add(row.key)) : rows
      const types = input?.type?.length ? new Set(input.type) : undefined
      const typed = types ? distinct.filter((row) => types.has(row.type)) : distinct
      const ordered = input?.order === "desc" ? typed.toReversed() : typed
      // A keyset cursor, so rows added while a client pages neither repeat nor go missing.
      const after = input?.cursor?.split(".").map(Number)
      const start = after
        ? ordered.findIndex((row) => {
            const sign = Math.sign(row.seq - after[0]!) || Math.sign(row.position - after[1]!)
            return input?.order === "desc" ? sign < 0 : sign > 0
          })
        : 0
      const page = start === -1 ? [] : ordered.slice(start, start + (input?.limit ?? DEFAULT_LIMIT))
      const last = page.at(-1)
      const more = start !== -1 && start + page.length < ordered.length
      return {
        data: page.map(toInfo),
        cursor: more && last ? { next: SessionAsset.ListCursor.make(`${last.seq}.${last.position}`) } : {},
        counts: input?.counts
          ? {
              image: distinct.filter((row) => row.type === "image").length,
              video: distinct.filter((row) => row.type === "video").length,
              audio: distinct.filter((row) => row.type === "audio").length,
              document: distinct.filter((row) => row.type === "document").length,
            }
          : undefined,
      } satisfies ListResult
    })

    const get = Effect.fn("SessionAsset.get")(function* (session: Session.Info, assetID: string) {
      const [row] = yield* visible(session, eq(SessionAssetTable.id, assetID))
      return row ? toInfo(row) : undefined
    })

    return Service.of({ list, get })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Bus.node, Database.node, Environments.node] })

/** How long events leave files alone that could not be checked while their environment was ready. A list doesn't wait. */
const RETRY_AFTER = 30_000

/** Sets when events may check `unchecked` again: right away if the environment was cold, else after {@link RETRY_AFTER}. */
const backOff = Effect.fnUntraced(function* (state: Follow, place: Placement, unchecked: ReadonlySet<string>) {
  if (place.environment && unchecked.size > 0) state.retryAt = (yield* Clock.currentTimeMillis) + RETRY_AFTER
})

/** A session a client listed. */
interface Follow {
  /** One writer per session, so a catch-up and an event never index it at once. */
  readonly lock: Semaphore.Semaphore
  /** Its events not handled yet, in order, and whether a fiber is handling them. */
  readonly pending: SessionEvent.DurableEvent[]
  draining: boolean
  /** The last session event its index reflects. */
  seq?: number
  /** The messages that name files it could not check, which are checked again once its environment answers. */
  unchecked: Set<SessionMessage.ID>
  /** When an event may check them again. */
  retryAt: number
}

/** The seq of a message, as the one a staged revert hides from. */
const messageSeq = Effect.fnUntraced(function* (
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  messageID: SessionMessage.ID,
) {
  const row = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(and(eq(SessionMessageTable.session_id, sessionID), eq(SessionMessageTable.id, messageID)))
    .get()
    .pipe(Effect.orDie)
  return row?.seq
})

/** The seq a session's staged revert hides from, if it has one. */
const revertSeq = Effect.fnUntraced(function* (db: DatabaseService, sessionID: SessionSchema.ID) {
  const row = yield* db
    .select({ revert: SessionTable.revert })
    .from(SessionTable)
    .where(eq(SessionTable.id, sessionID))
    .get()
    .pipe(Effect.orDie)
  return row?.revert ? yield* messageSeq(db, sessionID, row.revert.messageID) : undefined
})

const SETTLING: ReadonlySet<string> = new Set([
  SessionEvent.Execution.Succeeded.type,
  SessionEvent.Execution.Failed.type,
  SessionEvent.Execution.Interrupted.type,
])

const lastAssistant = Effect.fnUntraced(function* (db: DatabaseService, sessionID: SessionSchema.ID) {
  const row = yield* db
    .select({ id: SessionMessageTable.id })
    .from(SessionMessageTable)
    .where(and(eq(SessionMessageTable.session_id, sessionID), eq(SessionMessageTable.type, "assistant")))
    .orderBy(desc(SessionMessageTable.seq))
    .limit(1)
    .get()
    .pipe(Effect.orDie)
  return row?.id
})

/** The message an event may have added media to, or taken it from. */
function changedMessage(event: SessionEvent.DurableEvent) {
  switch (event.type) {
    case SessionEvent.Synthetic.type:
      return SessionMessage.ID.fromEvent(event.id)
    case SessionEvent.InboxDelivered.type:
      return event.data.inboxID
    case SessionEvent.MessageContentUpdated.type:
      return event.data.messageID
    case SessionEvent.Tool.Success.type:
    case SessionEvent.Tool.Failed.type:
    case SessionEvent.Step.Ended.type:
    case SessionEvent.Step.Failed.type:
      return event.data.assistantMessageID
  }
}

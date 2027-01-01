import { CodeMode } from "@mdevs/mai-codemode"
import { and, eq, inArray } from "drizzle-orm"
import { Deferred, Effect, Exit } from "effect"
import { DatabaseBatch } from "../../database/batch.js"
import type { SessionSchema } from "../../session/schema.js"
import { SessionMessageTable } from "../../session/sql.js"
import { Zstd } from "#zstd"
import { flushPendingBlobs, saveRow, unloadCold } from "./store.js"
import {
  type SessionLock,
  WARM_SESSION_OVERHEAD_BYTES,
  type WarmEntry,
  ZSTD_LEVEL,
  hasNoUserBindings,
  isSuspended,
} from "./types.js"

export function createReplCommitOps({
  detachEntryIfIdle,
  dropLockIfIdle,
  evictIfNeeded,
  locks,
  nowMs,
  touchWarm,
  warm,
}: {
  detachEntryIfIdle: (lock: SessionLock, entry: WarmEntry) => void
  dropLockIfIdle: (sessionID: SessionSchema.ID, lock: SessionLock | undefined) => void
  evictIfNeeded: (keep: SessionSchema.ID) => void
  locks: Map<SessionSchema.ID, SessionLock>
  nowMs: () => number
  touchWarm: (sessionID: SessionSchema.ID, entry: WarmEntry) => void
  warm: Map<SessionSchema.ID, WarmEntry>
}) {
  const commitEntry = Effect.fnUntraced(function* (input: {
    readonly lock: SessionLock
    readonly sessionID: SessionSchema.ID
    readonly entry: WarmEntry
  }) {
    const entry = input.entry
    const isCurrent = () =>
      input.lock.epoch === entry.epoch && warm.get(input.sessionID) === entry && !isSuspended(entry)
    if (!isCurrent()) return
    if (!entry.persisted && entry.cellCounter === 0 && hasNoUserBindings(entry.session)) {
      entry.dirty = false
      entry.pendingMessageIDs.clear()
      if (isCurrent()) touchWarm(input.sessionID, entry)
      evictIfNeeded(input.sessionID)
      return
    }
    if (entry.db !== undefined) {
      yield* unloadCold(input.sessionID, entry)
      if (!isCurrent()) return
    }
    const captured = yield* Effect.gen(function* () {
      const snapshot = yield* entry.session.save()
      return { snapshot, raw: CodeMode.toBytes(snapshot) }
    }).pipe(Effect.exit)
    if (!isCurrent()) return
    if (Exit.isFailure(captured)) {
      yield* Effect.logWarning("failed to capture Code Mode REPL snapshot", {
        sessionID: input.sessionID,
        cause: String(captured.cause),
      })
      if (isCurrent()) touchWarm(input.sessionID, entry)
      evictIfNeeded(input.sessionID)
      return
    }
    const { snapshot, raw } = captured.value
    if (entry.db === undefined) {
      entry.bytes = WARM_SESSION_OVERHEAD_BYTES + raw.byteLength
      entry.dirty = false
      entry.pendingMessageIDs.clear()
      if (isCurrent()) touchWarm(input.sessionID, entry)
      evictIfNeeded(input.sessionID)
      return
    }
    const db = entry.db
    const persisted = yield* Effect.gen(function* () {
      // Never guess the keys: an empty list would drop the refs of every unloaded binding.
      const keys = snapshot.header.session?.storeKeys
      if (keys === undefined) return yield* Effect.die(new Error("The REPL snapshot lists no store keys."))
      const compressed = yield* Effect.promise(() => Zstd.compress(raw, ZSTD_LEVEL))
      let visibleSeq = entry.maxVisibleSeq
      for (const batch of DatabaseBatch.batches([...entry.pendingMessageIDs], 1, 1)) {
        const rows = yield* db
          .select({ seq: SessionMessageTable.seq })
          .from(SessionMessageTable)
          .where(and(eq(SessionMessageTable.session_id, input.sessionID), inArray(SessionMessageTable.id, batch)))
          .all()
          .pipe(Effect.orDie)
        for (const row of rows) if (row.seq > visibleSeq) visibleSeq = row.seq
      }
      if (!isCurrent()) return undefined
      const bytes = yield* saveRow(db, {
        sessionID: input.sessionID,
        modeKey: entry.modeKey,
        build: snapshot.header.build,
        visibleSeq,
        raw,
        compressed,
        keys,
        store: entry.store,
        now: nowMs(),
      })
      return { bytes, visibleSeq }
    }).pipe(Effect.exit)
    if (Exit.isSuccess(persisted)) {
      if (persisted.value === undefined) return
      entry.maxVisibleSeq = persisted.value.visibleSeq
      entry.bytes = persisted.value.bytes
      entry.persisted = true
      entry.dirty = false
      entry.pendingMessageIDs.clear()
    }
    if (Exit.isFailure(persisted)) {
      yield* Effect.logWarning("failed to persist Code Mode REPL snapshot", {
        sessionID: input.sessionID,
        bytes: raw.byteLength,
        cause: String(persisted.cause),
      })
    }
    if (isCurrent()) touchWarm(input.sessionID, entry)
    evictIfNeeded(input.sessionID)
  })

  const commitEntryIfIdle = (lock: SessionLock, sessionID: SessionSchema.ID, entry: WarmEntry): Effect.Effect<void> =>
    Effect.suspend(() => {
      entry.committing++
      return lock.semaphore
        .withPermit(
          Effect.gen(function* () {
            if (
              lock.epoch !== entry.epoch ||
              entry.runs.size > 0 ||
              entry.resumed !== undefined ||
              isSuspended(entry) ||
              warm.get(sessionID) !== entry ||
              !entry.dirty
            ) {
              return
            }
            yield* commitEntry({ lock, sessionID, entry })
          }),
        )
        .pipe(
          Effect.ensuring(
            Effect.sync(() => {
              entry.committing--
              detachEntryIfIdle(lock, entry)
              dropLockIfIdle(sessionID, lock)
            }),
          ),
        )
    })

  const flushSuspendedOnce = (
    sessionID: SessionSchema.ID,
    entry: WarmEntry,
    suspended: CodeMode.Snapshot,
  ): Effect.Effect<void> => {
    if (entry.flushing !== undefined) return entry.flushing
    const gate = Deferred.makeUnsafe<void>()
    const effect = Deferred.await(gate)
    entry.flushing = effect
    return Effect.gen(function* () {
      if (warm.get(sessionID) === entry) warm.delete(sessionID)
      entry.resumed = undefined
      if (entry.db !== undefined) yield* flushPendingBlobs(entry.db, sessionID, entry, suspended)
    }).pipe(
      Effect.uninterruptible,
      Effect.onExit((exit) =>
        Effect.suspend(() => {
          if (Exit.isFailure(exit) && entry.flushing === effect) entry.flushing = undefined
          return Deferred.done(gate, exit)
        }),
      ),
    )
  }

  const suspendEntryOnce = (
    sessionID: SessionSchema.ID,
    entry: WarmEntry,
    options: CodeMode.SuspendOptions | undefined,
  ): Effect.Effect<CodeMode.Suspended, CodeMode.SuspendError> => {
    if (entry.suspendState._tag === "Suspending") return entry.suspendState.shared
    if (entry.suspendState._tag === "Suspended" && entry.suspendState.shared !== undefined) {
      return entry.suspendState.shared
    }
    const gate = Deferred.makeUnsafe<CodeMode.Suspended, CodeMode.SuspendError>()
    const shared = Deferred.await(gate)
    entry.suspendState = { _tag: "Suspending", shared }
    const wasWarm = warm.get(sessionID) === entry
    let vmSuspended = false
    return Effect.suspend(() => {
      // Detach from warm before session.suspend() starts so concurrent program() calls cannot pick it up.
      if (warm.get(sessionID) === entry) warm.delete(sessionID)
      return entry.session.suspend(options)
    }).pipe(
      Effect.tap((suspended) => {
        vmSuspended = true
        return flushSuspendedOnce(sessionID, entry, suspended.state)
      }),
      Effect.onExit((exit) =>
        Effect.suspend(() => {
          if (Exit.isSuccess(exit) || vmSuspended) {
            entry.suspendState = { _tag: "Suspended", shared }
            return Deferred.done(gate, exit)
          }
          if (entry.suspendState._tag === "Suspending" && entry.suspendState.shared === shared) {
            entry.suspendState = { _tag: "Live" }
          }
          const lock = locks.get(sessionID)
          if (wasWarm && lock !== undefined && lock.epoch === entry.epoch && !warm.has(sessionID)) {
            touchWarm(sessionID, entry)
          }
          return Deferred.done(gate, exit)
        }),
      ),
    )
  }

  return { commitEntryIfIdle, flushSuspendedOnce, suspendEntryOnce }
}

import { CodeMode } from "@mdevs/mai-codemode"
import { and, eq, inArray, notExists, sql } from "drizzle-orm"
import { Effect } from "effect"
import { DatabaseBatch } from "../../database/batch.js"
import type { SessionSchema } from "../../session/schema.js"
import { Zstd } from "#zstd"
import { CodeModeReplBlobRefTable, CodeModeReplBlobTable, CodeModeReplSessionTable } from "../sql.js"
import {
  type DB,
  type PendingBlob,
  type SessionLock,
  type TrackedStore,
  WARM_SESSION_OVERHEAD_BYTES,
  type WarmEntry,
  ZSTD_LEVEL,
  sha256,
} from "./types.js"

// A blob that's gone or corrupt won't come back, so the binding it held can only be replaced under another name:
// redeclaring it loads the old value first.
const lostBlob = (state: "Missing" | "Unreadable", hash: string) =>
  new CodeMode.SnapshotError(
    `${state} REPL blob ${hash}: a saved variable can't be loaded anymore. Store what you need under a new name instead of reading or redeclaring it.`,
  )

export function makeStore(db: DB | undefined, committedRefs: Set<string> | undefined): TrackedStore {
  const pending = new Map<string, PendingBlob>()
  if (db === undefined) {
    const memory = new Map<string, Buffer>()
    return {
      pending,
      committedRefs,
      readError: undefined,
      store: {
        put: (bytes) => {
          const hash = sha256(bytes)
          if (memory.has(hash)) return hash
          return Zstd.compress(bytes, ZSTD_LEVEL).then((data) => {
            memory.set(hash, data)
            return hash
          })
        },
        get: (hash) => {
          const data = memory.get(hash)
          if (data === undefined) throw new Error(`Missing REPL blob ${hash}.`)
          return Zstd.decompress(data)
        },
      },
    }
  }
  // Stage writes in memory and flush them inside saveRow's transaction so cancelled cells never strand orphan blobs.
  const tracked: TrackedStore = {
    pending,
    committedRefs,
    readError: undefined,
    store: {
      put: (bytes) => {
        const hash = sha256(bytes)
        if (pending.has(hash) || tracked.committedRefs?.has(hash)) return hash
        return Zstd.compress(bytes, ZSTD_LEVEL).then((data) => {
          pending.set(hash, { bytes: bytes.byteLength, data })
          return hash
        })
      },
      get: (hash) => {
        const staged = pending.get(hash)
        if (staged !== undefined) return Zstd.decompress(staged.data)
        return Effect.runPromise(
          Effect.suspend(() =>
            db
              .select({ data: CodeModeReplBlobTable.data })
              .from(CodeModeReplBlobTable)
              .where(eq(CodeModeReplBlobTable.hash, hash))
              .get(),
          ).pipe(Effect.orDie),
        )
          .then((row) => {
            if (row === undefined) throw lostBlob("Missing", hash)
            return Zstd.decompress(row.data).then(
              (bytes) => {
                // Blobs are keyed by the SHA-256 of their uncompressed bytes, which also catches corruption zstd decodes.
                if (sha256(bytes) === hash) return bytes
                throw lostBlob("Unreadable", hash)
              },
              () => {
                throw lostBlob("Unreadable", hash)
              },
            )
          })
          .catch((error) => {
            // A failed read must not wipe the rest of the saved REPL along with the binding it couldn't load.
            tracked.readError = error
            throw error
          })
      },
    },
  }
  return tracked
}

const deleteOrphanBlobs = Effect.fnUntraced(function* (db: DB, candidates: ReadonlyArray<string>) {
  const unique = [...new Set(candidates)]
  for (const batch of DatabaseBatch.batches(unique, 1)) {
    yield* db
      .delete(CodeModeReplBlobTable)
      .where(
        and(
          inArray(CodeModeReplBlobTable.hash, batch),
          notExists(
            db
              .select({ one: sql`1` })
              .from(CodeModeReplBlobRefTable)
              .where(eq(CodeModeReplBlobRefTable.hash, CodeModeReplBlobTable.hash)),
          ),
        ),
      )
      .run()
      .pipe(Effect.orDie)
  }
})

// Callers already inside a transaction (such as SessionProjector) must use this directly because
// Cloudflare Durable Object SQLite rejects nested transactions.
export const deletePersistedInTx = Effect.fnUntraced(function* (db: DB, sessionID: SessionSchema.ID) {
  yield* db
    .delete(CodeModeReplSessionTable)
    .where(eq(CodeModeReplSessionTable.session_id, sessionID))
    .run()
    .pipe(Effect.orDie)
  const released = yield* db
    .delete(CodeModeReplBlobRefTable)
    .where(eq(CodeModeReplBlobRefTable.session_id, sessionID))
    .returning({ hash: CodeModeReplBlobRefTable.hash })
    .all()
    .pipe(Effect.orDie)
  if (released.length > 0)
    yield* deleteOrphanBlobs(
      db,
      released.map((row) => row.hash),
    )
})

export const deletePersisted = (db: DB, sessionID: SessionSchema.ID) =>
  db.transaction((tx) => deletePersistedInTx(tx as unknown as DB, sessionID)).pipe(Effect.orDie)

export const clearPersistedIfIdle = (
  db: DB | undefined,
  lock: SessionLock,
  sessionID: SessionSchema.ID,
): Effect.Effect<"cleared" | "busy"> =>
  Effect.gen(function* () {
    if (lock.liveEntries.size > 0) return "busy" as const
    if (db !== undefined) yield* deletePersisted(db, sessionID)
    return "cleared" as const
  })

// psychoscript picks what to unload: groups no cell used since the previous one, big enough to be worth a blob.
export const unloadCold = (sessionID: SessionSchema.ID, entry: WarmEntry) =>
  Effect.gen(function* () {
    entry.cellCounter++
    const trimmed = yield* entry.session.trim().pipe(Effect.option)
    if (trimmed._tag === "None") return
    const result = trimmed.value
    if (result.unloaded.length === 0 && result.skipped.length === 0 && result.reloads === 0) return
    yield* Effect.logDebug("trimmed Code Mode REPL", {
      sessionID,
      unloaded: result.unloaded.length,
      unloadedBytes: result.unloaded.reduce((sum, group) => sum + group.bytes, 0),
      skipped: result.skipped.length,
      reloads: result.reloads,
    })
  })

export const saveRow = Effect.fnUntraced(function* (
  db: DB,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly modeKey: string
    readonly build: string
    readonly visibleSeq: number
    readonly raw: Uint8Array
    readonly compressed: Buffer
    /** Every store key the snapshot references (its header's `session.storeKeys`). */
    readonly keys: ReadonlyArray<string>
    readonly store: TrackedStore
    readonly now: number
  },
) {
  const metadata = { mode: input.modeKey, build: input.build }
  const nextKeys = new Set(input.keys)
  const stagedBlobs: Array<{ readonly hash: string; readonly bytes: number; readonly data: Buffer }> = []
  for (const [hash, blob] of input.store.pending) {
    if (nextKeys.has(hash)) stagedBlobs.push({ hash, bytes: blob.bytes, data: blob.data })
  }
  yield* db
    .transaction(
      Effect.fnUntraced(function* (tx) {
        for (const batch of DatabaseBatch.batches(stagedBlobs, 3)) {
          yield* tx.insert(CodeModeReplBlobTable).values(batch).onConflictDoNothing().run().pipe(Effect.orDie)
        }

        yield* tx
          .insert(CodeModeReplSessionTable)
          .values({
            session_id: input.sessionID,
            visible_seq: input.visibleSeq,
            root_blob: input.compressed,
            bytes: input.raw.byteLength,
            metadata,
            time_updated: input.now,
          })
          .onConflictDoUpdate({
            target: CodeModeReplSessionTable.session_id,
            set: {
              visible_seq: sql`MAX(${CodeModeReplSessionTable.visible_seq}, ${input.visibleSeq})`,
              root_blob: input.compressed,
              bytes: input.raw.byteLength,
              metadata,
              time_updated: input.now,
            },
          })
          .run()
          .pipe(Effect.orDie)

        const prevKeys =
          input.store.committedRefs ??
          new Set(
            (yield* tx
              .select({ hash: CodeModeReplBlobRefTable.hash })
              .from(CodeModeReplBlobRefTable)
              .where(eq(CodeModeReplBlobRefTable.session_id, input.sessionID))
              .all()
              .pipe(Effect.orDie)).map((row) => row.hash),
          )
        const added = [...nextKeys].filter((hash) => !prevKeys.has(hash))
        const removed = [...prevKeys].filter((hash) => !nextKeys.has(hash))

        for (const batch of DatabaseBatch.batches(added, 2)) {
          yield* tx
            .insert(CodeModeReplBlobRefTable)
            .values(batch.map((hash) => ({ session_id: input.sessionID, hash })))
            .onConflictDoNothing()
            .run()
            .pipe(Effect.orDie)
        }
        for (const batch of DatabaseBatch.batches(removed, 1, 1)) {
          yield* tx
            .delete(CodeModeReplBlobRefTable)
            .where(
              and(
                eq(CodeModeReplBlobRefTable.session_id, input.sessionID),
                inArray(CodeModeReplBlobRefTable.hash, batch),
              ),
            )
            .run()
            .pipe(Effect.orDie)
        }
        if (removed.length > 0) yield* deleteOrphanBlobs(tx as unknown as DB, removed)
      }),
    )
    .pipe(Effect.orDie)
  input.store.pending.clear()
  input.store.committedRefs = nextKeys
  return WARM_SESSION_OVERHEAD_BYTES + input.raw.byteLength
})

export const flushPendingBlobs = Effect.fnUntraced(function* (
  db: DB,
  sessionID: SessionSchema.ID,
  entry: WarmEntry,
  suspended: CodeMode.Snapshot,
) {
  if (entry.store.pending.size === 0) return
  // A snapshot that lists no keys keeps every staged blob; the next commit reconciles the extra refs.
  const keys = suspended.header.session?.storeKeys
  const liveKeys = keys === undefined ? undefined : new Set(keys)
  const staged: Array<{ readonly hash: string; readonly bytes: number; readonly data: Buffer }> = []
  for (const [hash, blob] of entry.store.pending) {
    if (liveKeys === undefined || liveKeys.has(hash)) staged.push({ hash, bytes: blob.bytes, data: blob.data })
  }
  if (staged.length === 0) {
    entry.store.pending.clear()
    return
  }
  yield* db
    .transaction(
      Effect.fnUntraced(function* (tx) {
        for (const batch of DatabaseBatch.batches(staged, 3)) {
          yield* tx.insert(CodeModeReplBlobTable).values(batch).onConflictDoNothing().run().pipe(Effect.orDie)
        }
        for (const batch of DatabaseBatch.batches(staged, 2)) {
          yield* tx
            .insert(CodeModeReplBlobRefTable)
            .values(batch.map((blob) => ({ session_id: sessionID, hash: blob.hash })))
            .onConflictDoNothing()
            .run()
            .pipe(Effect.orDie)
        }
      }),
    )
    .pipe(Effect.orDie)
  entry.store.pending.clear()
  // Mark cache unknown so the next commit reconciles refs after a handoff or discarded suspend.
  entry.store.committedRefs = undefined
})

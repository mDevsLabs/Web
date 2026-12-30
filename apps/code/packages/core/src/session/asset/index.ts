import { and, asc, eq, inArray, or, sql } from "drizzle-orm"
import { Effect, Option } from "effect"
import { pathFlavor } from "@mdevs/mai-util/media"
import { BlobV2Table } from "../../blob-store/sql.js"
import { DatabaseBatch } from "../../database/batch.js"
import type { Database } from "../../database/database.js"
import type { Environment } from "../../environment/index.js"
import { SessionHistory } from "../history.js"
import type { SessionMessage } from "../message.js"
import type { SessionSchema } from "../schema.js"
import { BlobRefTable, SessionAssetTable, SessionMessageTable, SessionPartTable } from "../sql.js"
import { extract, fileContent, GENERATORS, namesMedia, readCall, writeCall } from "./extract.js"

export type DatabaseService = Database.Interface["db"]
export type Row = typeof SessionAssetTable.$inferSelect
export type Insert = typeof SessionAssetTable.$inferInsert

/** How long one file check may take before its environment counts as not answering. */
export const CHECK_TIMEOUT = "10 seconds"

export interface Diff {
  readonly added: ReadonlyArray<Row>
  readonly updated: ReadonlyArray<Row>
  readonly removed: ReadonlyArray<Row>
}

export interface Placement {
  readonly directory: string
  readonly environmentID: Environment.ID
  /** Where the session's files are checked: the server's own disk, or its workspace sandbox. Missing while cold. */
  readonly environment?: Environment.Interface
  readonly home?: string
}

/** Indexes every message of a session that can hold an asset, and drops the rows of every other. */
export const indexSession = Effect.fnUntraced(function* (
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  place: Placement,
) {
  const parts = db
    .select({ id: SessionPartTable.message_id })
    .from(SessionPartTable)
    .where(
      and(
        eq(SessionPartTable.session_id, sessionID),
        or(
          and(
            eq(SessionPartTable.type, "tool"),
            or(
              fileContent(SessionPartTable.data),
              writeCall(SessionPartTable.data),
              and(readCall(SessionPartTable.data), namesMedia(SessionPartTable.data)),
            ),
          ),
          and(eq(SessionPartTable.type, "text"), namesMedia(SessionPartTable.data)),
        ),
      ),
    )
  const rows = yield* db
    .select()
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, sessionID),
        or(
          and(
            eq(SessionMessageTable.type, "user"),
            or(
              sql`instr(${SessionMessageTable.data}, '"files":[{')`,
              sql`instr(${SessionMessageTable.data}, '"attachments":[')`,
            ),
          ),
          and(
            eq(SessionMessageTable.type, "synthetic"),
            or(...GENERATORS.map((name) => sql`instr(${SessionMessageTable.data}, ${`"${name}"`})`)),
          ),
          and(
            eq(SessionMessageTable.type, "assistant"),
            // Rows written before parts were split keep their content inline.
            or(
              fileContent(SessionMessageTable.data),
              writeCall(SessionMessageTable.data),
              namesMedia(SessionMessageTable.data),
              inArray(SessionMessageTable.id, parts),
            ),
          ),
        ),
      ),
    )
    .orderBy(asc(SessionMessageTable.seq))
    .all()
    .pipe(Effect.orDie)
  const next = yield* Effect.forEach(rows, (row) => assetRows(db, sessionID, place, row), { concurrency: 4 })
  const unchecked = new Set(rows.filter((_, index) => !next[index]!.checked).map((row) => row.id))
  return {
    diff: yield* write(
      db,
      sessionID,
      undefined,
      next.flatMap((message) => message.rows),
      unchecked,
    ),
    unchecked,
  }
})

/** Indexes some messages again; a message that is gone loses its rows. */
export const indexMessages = Effect.fnUntraced(function* (
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  place: Placement,
  messageIDs: ReadonlyArray<SessionMessage.ID>,
) {
  const rows = yield* Effect.forEach(DatabaseBatch.batches(messageIDs, 1, 1), (batch) =>
    db
      .select()
      .from(SessionMessageTable)
      .where(and(eq(SessionMessageTable.session_id, sessionID), inArray(SessionMessageTable.id, batch)))
      .all()
      .pipe(Effect.orDie),
  ).pipe(Effect.map((pages) => pages.flat()))
  const next = yield* Effect.forEach(rows, (row) => assetRows(db, sessionID, place, row), { concurrency: 4 })
  const unchecked = new Set(rows.filter((_, index) => !next[index]!.checked).map((row) => row.id))
  return {
    diff: yield* write(
      db,
      sessionID,
      messageIDs,
      next.flatMap((message) => message.rows),
      unchecked,
    ),
    unchecked,
  }
})

/** Drops the rows of messages a committed revert deleted. */
export const sweep = Effect.fnUntraced(function* (db: DatabaseService, sessionID: SessionSchema.ID) {
  const gone = yield* db
    .selectDistinct({ id: SessionAssetTable.message_id })
    .from(SessionAssetTable)
    .where(
      and(
        eq(SessionAssetTable.session_id, sessionID),
        sql`not exists (select 1 from ${SessionMessageTable} where ${SessionMessageTable.id} = ${SessionAssetTable.message_id})`,
      ),
    )
    .all()
    .pipe(Effect.orDie)
  if (gone.length === 0) return { added: [], updated: [], removed: [] } satisfies Diff
  return yield* write(
    db,
    sessionID,
    gone.map((row) => row.id),
    [],
  )
})

/**
 * Replaces the rows of `messages` (every message when undefined) with `next` in one transaction, and returns what
 * changed. Rows that are the same are left alone, so indexing again changes nothing.
 */
const write = Effect.fnUntraced(function* (
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  messages: ReadonlyArray<SessionMessage.ID> | undefined,
  next: ReadonlyArray<Insert>,
  /** Messages whose files could not be checked: their rows that name a file keep it. A message that is gone has none. */
  unchecked?: ReadonlySet<string>,
) {
  return yield* db
    .transaction(() =>
      Effect.gen(function* () {
        const existing = yield* Effect.forEach(
          messages ? DatabaseBatch.batches(messages, 1, 1) : [undefined],
          (batch) =>
            db
              .select()
              .from(SessionAssetTable)
              .where(
                and(
                  eq(SessionAssetTable.session_id, sessionID),
                  batch ? inArray(SessionAssetTable.message_id, batch) : undefined,
                ),
              )
              .all()
              .pipe(Effect.orDie),
        ).pipe(Effect.map((pages) => new Map(pages.flat().map((row) => [row.id, row]))))
        const wanted = new Set(next.map((row) => row.id))
        const removed = [...existing.values()].filter(
          (row) => !wanted.has(row.id) && !(row.path !== null && unchecked?.has(row.message_id)),
        )
        const added: Row[] = []
        const updated: Row[] = []
        for (const row of next) {
          const current = existing.get(row.id)
          if (!current) {
            added.push(yield* db.insert(SessionAssetTable).values(row).returning().get().pipe(Effect.orDie))
            continue
          }
          // Unchecked, a row its file keyed doesn't fall back to the bytes it showed.
          if (same(current, row) || (current.path !== null && !row.path && unchecked?.has(row.message_id))) continue
          const changed = yield* db
            .update(SessionAssetTable)
            .set(row)
            .where(eq(SessionAssetTable.id, row.id))
            .returning()
            .get()
            .pipe(Effect.orDie)
          if (changed) updated.push(changed)
        }
        for (const batch of DatabaseBatch.batches(
          removed.map((row) => row.id),
          1,
        ))
          yield* db.delete(SessionAssetTable).where(inArray(SessionAssetTable.id, batch)).run().pipe(Effect.orDie)
        return { added, updated, removed } satisfies Diff
      }),
    )
    .pipe(Effect.orDie)
})

const COMPARED = [
  "seq",
  "position",
  "call_id",
  "source",
  "type",
  "mime",
  "name",
  "key",
  "blob_id",
  "path",
  "bytes",
  "width",
  "height",
  "duration_ms",
  "text",
  "environment_id",
  "time_created",
] as const satisfies ReadonlyArray<keyof Row & keyof Insert>

const same = (current: Row, next: Insert) =>
  COMPARED.every((column) => (current[column] ?? null) === (next[column] ?? null))

/**
 * What one message shows, as rows, and whether every file it names was checked. Corrupt messages show nothing rather
 * than stopping the index.
 */
const assetRows = Effect.fnUntraced(function* (
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  place: Placement,
  row: typeof SessionMessageTable.$inferSelect,
) {
  const [message] = yield* SessionHistory.decodeMessageRowsWithRefs(db, [row]).pipe(
    Effect.catchTag("Session.MessageDecodeError", () => Effect.succeed([])),
  )
  if (!message) return { rows: [], checked: true }
  const drafts = extract(message, place.directory, place.home)
  const hashes = [...new Set(drafts.flatMap((draft) => (draft.hash ? [draft.hash] : [])))]
  const blobs = hashes.length === 0 ? new Map<string, Blob>() : yield* blobsOf(db, sessionID, hashes)
  const environment = place.environment
  // None for a draft whose file could not be checked, as in a cold sandbox or one that stopped answering.
  const resolved = yield* Effect.forEach(
    drafts,
    (draft) =>
      !draft.candidates
        ? Effect.succeed(Option.some(undefined))
        : environment
          ? findFile(environment, draft.candidates)
          : Effect.succeed(Option.none()),
    { concurrency: 8 },
  )
  const keys = new Set<string>()
  const rows = drafts.flatMap((draft, index): Insert[] => {
    const found = resolved[index]!
    // Unchecked, a row that names a file keeps what it had, and one with bytes of its own shows them meanwhile.
    if (Option.isNone(found) && !draft.hash) return []
    const file = Option.getOrUndefined(found)
    const blob = draft.hash ? blobs.get(draft.hash) : undefined
    // A file's appearances share its path, whatever bytes each showed.
    const key = file ? `file:${place.environmentID}:${file.path}` : draft.hash ? `sha256:${draft.hash}` : undefined
    // A file that is not there shows nothing, and a file the message shows twice shows once.
    if (!key || keys.has(key)) return []
    keys.add(key)
    // Code Mode matches returned files to reads by the full input path. Shorten it only for display.
    const name = draft.source === "tool" && draft.name ? pathFlavor(place.directory).basename(draft.name) : draft.name
    return [
      {
        id: `${message.id}:${draft.slot}`,
        session_id: sessionID,
        message_id: message.id,
        seq: row.seq,
        position: draft.position,
        call_id: draft.callID ?? null,
        source: draft.source,
        type: draft.type,
        mime: draft.mime,
        name: name ?? (file ? pathFlavor(file.path).basename(file.path) : null),
        key,
        blob_id: blob?.id ?? null,
        path: file?.path ?? null,
        environment_id: file ? place.environmentID : null,
        // The bytes it showed when the message holds them, whether or not they are stored as a blob; else the file's.
        bytes: blob?.bytes ?? draft.bytes ?? file?.bytes ?? null,
        width: blob?.width ?? null,
        height: blob?.height ?? null,
        duration_ms: blob?.duration_ms ?? null,
        text: draft.text ?? null,
        time_created: row.time_created,
      },
    ]
  })
  // Without a home, even a completed tool or reply naming ~/… can produce no candidates.
  const pendingHome = message.type === "assistant" && (!environment || (environment.home && place.home === undefined))
  return { rows, checked: !pendingHome && resolved.every(Option.isSome) }
})

type Blob = Pick<
  typeof BlobV2Table.$inferSelect,
  "id" | "hash" | "bytes" | "width" | "height" | "duration_ms" | "session_id"
>

/** The blob holding each hash's bytes that a message still references, the session's own first. */
const blobsOf = Effect.fnUntraced(function* (db: DatabaseService, sessionID: SessionSchema.ID, hashes: string[]) {
  const pages = yield* Effect.forEach(DatabaseBatch.batches(hashes, 1), (batch) =>
    db
      .select({
        id: BlobV2Table.id,
        hash: BlobV2Table.hash,
        bytes: BlobV2Table.bytes,
        width: BlobV2Table.width,
        height: BlobV2Table.height,
        duration_ms: BlobV2Table.duration_ms,
        session_id: BlobV2Table.session_id,
      })
      .from(BlobV2Table)
      .where(
        and(
          inArray(BlobV2Table.hash, batch as Array<typeof BlobV2Table.$inferSelect.hash>),
          // One no message references any more waits to be swept.
          sql`exists (select 1 from ${BlobRefTable} where ${BlobRefTable.blob_id} = ${BlobV2Table.id})`,
        ),
      )
      .orderBy(asc(BlobV2Table.time_created))
      .all()
      .pipe(Effect.orDie),
  )
  const found = new Map<string, Blob>()
  for (const row of pages.flat()) {
    const current = found.get(row.hash)
    if (!current || (current.session_id !== sessionID && row.session_id === sessionID)) found.set(row.hash, row)
  }
  return found
})

/**
 * The first candidate that is a file in the session's environment, with its size, or none when the environment could
 * not say: it failed, or took longer than {@link CHECK_TIMEOUT}.
 */
const findFile = (environment: Environment.Interface, candidates: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    for (const candidate of candidates) {
      const info = yield* fileInfo(environment, candidate)
      if (info?.type === "file") return { path: candidate, bytes: info.size }
    }
    return undefined
  }).pipe(
    Effect.timeout(CHECK_TIMEOUT),
    Effect.map(Option.some),
    Effect.catchTags({
      "Environment.Failed": () => Effect.succeed(Option.none()),
      TimeoutError: () => Effect.succeed(Option.none()),
    }),
  )

// Follows a final symlink. A path that is missing, not a file, or that the environment refuses, as one too long,
// unreadable or looping, names no file there, and the next candidate is tried. A dropped link or an environment that
// can't take work fails: then nothing is known.
const fileInfo = (environment: Environment.Interface, path: string) =>
  environment.files.stat(path).pipe(
    Effect.flatMap((info) =>
      info.type === "symlink"
        ? environment.files.read(path, { offset: 0, length: 0 }).pipe(Effect.map((read) => read.info))
        : Effect.succeed(info),
    ),
    Effect.catchTags({
      "Environment.NotFound": () => Effect.succeed(undefined),
      "Environment.WrongKind": () => Effect.succeed(undefined),
      "Environment.Failed": (error) =>
        error.transient !== true && environment.available ? Effect.succeed(undefined) : Effect.fail(error),
    }),
  )

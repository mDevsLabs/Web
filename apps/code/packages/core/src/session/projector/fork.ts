import { and, asc, desc, eq, gt, inArray, lt, lte, sql } from "drizzle-orm"
import { Effect, Schema } from "effect"
import { Bus } from "../../bus.js"
import type { CodeModeRepl } from "../../codemode/repl.js"
import { DatabaseBatch } from "../../database/batch.js"
import { Slug } from "../../util/slug.js"
import { SessionBlob } from "../blob.js"
import type { SessionEvent } from "../event.js"
import { InstructionEntry } from "../instruction-entry.js"
import { InstructionState } from "../instruction-state.js"
import { SessionHistory } from "../history.js"
import { SessionMessage } from "../message.js"
import { SessionSide } from "../side.js"
import { SessionMessageTable, SessionPartTable, SessionTable } from "../sql.js"
import { ToolState } from "../tool-state.js"
import { type DatabaseService, ForkBatchSize, forkTitle, insertParts, SessionAlreadyProjected } from "./helpers.js"

export const projectFork = Effect.fn("SessionProjector.projectFork")(function* (
  db: DatabaseService,
  repl: CodeModeRepl.Interface,
  event: typeof SessionEvent.Forked.Type,
) {
  // Kept in publish metadata while side_threads is experimental so session.forked's schema stays unchanged;
  // EventTable omits metadata, so move this into event data before graduating or replaying persisted logs.
  const side = event.metadata?.sideThread === true
  const parent = yield* db
    .select()
    .from(SessionTable)
    .where(eq(SessionTable.id, event.data.parentID))
    .get()
    .pipe(Effect.orDie)
  if (!parent) return yield* Effect.die(new Error(`Fork parent session not found: ${event.data.parentID}`))
  const boundary = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, event.data.parentID),
        eq(SessionMessageTable.id, event.data.boundary.messageID),
      ),
    )
    .get()
    .pipe(Effect.orDie)
  if (!boundary)
    return yield* Effect.die(new Error(`Fork boundary message not found: ${event.data.boundary.messageID}`))
  const copied = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, event.data.parentID),
        event.data.boundary.type === "before"
          ? lt(SessionMessageTable.seq, boundary.seq)
          : lte(SessionMessageTable.seq, boundary.seq),
      ),
    )
    .orderBy(desc(SessionMessageTable.seq))
    .limit(1)
    .get()
    .pipe(Effect.orDie)
  const copiedSeq = copied?.seq

  const stored = yield* db
    .insert(SessionTable)
    .values({
      id: event.data.sessionID,
      parent_id: null,
      fork_session_id: event.data.parentID,
      fork_boundary: event.data.boundary,
      project_id: parent.project_id,
      workspace_id: parent.workspace_id,
      slug: Slug.create(),
      directory: parent.directory,
      path: parent.path,
      title: forkTitle(parent.title ?? undefined),
      agent: parent.agent,
      model: parent.model,
      metadata: SessionSide.writeStored(parent.metadata, side),
      permission: parent.permission,
      version: parent.version,
      cost: 0,
      tokens_input: 0,
      tokens_output: 0,
      tokens_reasoning: 0,
      tokens_cache_read: 0,
      tokens_cache_write: 0,
      time_created: event.created,
      time_updated: event.created,
    })
    .onConflictDoNothing()
    .returning({ sessionID: SessionTable.id })
    .get()
    .pipe(Effect.orDie)
  if (!stored) return yield* Effect.die(new SessionAlreadyProjected())

  if (event.data.instructionEntries)
    yield* InstructionEntry.initialize(db, event.data.sessionID, event.data.instructionEntries, event.created)

  const forkedID = (seq: number) => SessionMessage.ID.make(`${SessionMessage.ID.fromEvent(event.id)}_${seq}`)
  // The child stores the parent's inline media as blobs; the parent's rows are never rewritten.
  const media = yield* SessionBlob.ForkMedia
  // A side thread copies only what the model reads now; older rows stay on the parent.
  const start =
    side && copiedSeq !== undefined ? yield* SessionHistory.readStart(db, event.data.parentID, copiedSeq) : undefined
  let cursor = start === undefined ? -1 : start - 1
  while (copiedSeq !== undefined) {
    const rows = yield* db
      .select()
      .from(SessionMessageTable)
      .where(
        and(
          eq(SessionMessageTable.session_id, event.data.parentID),
          gt(SessionMessageTable.seq, cursor),
          lt(SessionMessageTable.seq, copiedSeq + 1),
          // Terminal events for active projections stay on the parent, so forks copy only settled history.
          sql`${SessionMessageTable.type} != 'assistant' or json_extract(${SessionMessageTable.data}, '$.time.completed') is not null`,
          sql`${SessionMessageTable.type} != 'shell' or json_extract(${SessionMessageTable.data}, '$.status') != 'running'`,
          sql`${SessionMessageTable.type} != 'compaction' or json_extract(${SessionMessageTable.data}, '$.status') != 'running'`,
        ),
      )
      .orderBy(asc(SessionMessageTable.seq))
      .limit(ForkBatchSize)
      .all()
      .pipe(Effect.orDie)
    if (rows.length === 0) break

    const values = yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const copy = {
          id: forkedID(row.seq),
          session_id: event.data.sessionID,
          type: row.type,
          seq: row.seq,
          time_created: row.time_created,
          time_updated: row.time_updated,
          // Split parents' envelopes carry no content, so only unsplit parents' inline media moves here.
          data: media ? yield* SessionBlob.externalizeRow(row.data) : row.data,
        }
        // A fork owns neither the original session's subagents nor its background jobs, and a summary
        // references the first message it kept, which the fork copied under a new ID.
        if (row.type !== "compaction" || !row.data.metadata) return copy
        const hasLists = "subagents" in row.data.metadata || "background" in row.data.metadata
        const { subagents: _, background: ___, ...rest } = row.data.metadata
        const keepID = rest.keepID
        const kept = Schema.is(SessionMessage.ID)(keepID)
          ? yield* db
              .select({ seq: SessionMessageTable.seq })
              .from(SessionMessageTable)
              .where(and(eq(SessionMessageTable.session_id, event.data.parentID), eq(SessionMessageTable.id, keepID)))
              .get()
              .pipe(Effect.orDie)
          : undefined
        if (!kept && !hasLists) return copy
        const metadata = kept ? { ...rest, keepID: forkedID(kept.seq) } : rest
        const { metadata: __, ...data } = copy.data
        return {
          ...copy,
          data: Object.keys(metadata).length > 0 ? { ...data, metadata } : data,
        }
      }),
    )
    yield* Effect.forEach(
      DatabaseBatch.insertBatches(SessionMessageTable, values),
      (batch) => db.insert(SessionMessageTable).values(batch).run().pipe(Effect.orDie),
      { discard: true },
    )
    yield* Effect.forEach(
      values,
      (value) =>
        SessionBlob.recordRefs(
          db,
          { sessionID: event.data.sessionID, messageID: value.id, seq: value.seq },
          value.data,
        ),
      { discard: true },
    )

    const assistantRows = rows.filter((row) => row.type === "assistant")
    if (assistantRows.length > 0) {
      const idMap = new Map(assistantRows.map((row) => [row.id, forkedID(row.seq)]))
      const storedParts = yield* Effect.forEach(DatabaseBatch.batches([...idMap.keys()], 1, 1), (ids) =>
        db
          .select()
          .from(SessionPartTable)
          .where(and(eq(SessionPartTable.session_id, event.data.parentID), inArray(SessionPartTable.message_id, ids)))
          .orderBy(asc(SessionPartTable.message_id), asc(SessionPartTable.ordinal))
          .all()
          .pipe(Effect.orDie),
      ).pipe(Effect.map((batches) => batches.flat()))
      const partValues: Array<typeof SessionPartTable.$inferInsert> = yield* Effect.forEach(storedParts, (part) =>
        Effect.gen(function* () {
          const data = media ? SessionBlob.split(part.data) : undefined
          if (data?.moved) yield* SessionBlob.save(data.blobs)
          return {
            message_id: idMap.get(part.message_id)!,
            session_id: event.data.sessionID,
            ordinal: part.ordinal,
            type: part.type,
            call_id: part.call_id,
            time_created: part.time_created,
            time_updated: part.time_updated,
            data: data?.data ?? part.data,
          }
        }),
      )
      yield* insertParts(db, partValues)
      // Split parents' envelopes carry no content, so the parts' refs are recorded for each forked message here.
      const partsByMessage = Map.groupBy(partValues, (part) => part.message_id)
      yield* Effect.forEach(
        assistantRows,
        (row) => {
          const messageID = idMap.get(row.id)!
          const content = (partsByMessage.get(messageID) ?? []).map((part) => part.data)
          return SessionBlob.recordRefs(db, { sessionID: event.data.sessionID, messageID, seq: row.seq }, { content })
        },
        { discard: true },
      )
    }

    cursor = rows.at(-1)!.seq
  }
  if (copiedSeq !== undefined) yield* Bus.reserveSequence(db, event.data.sessionID, copiedSeq)
  yield* repl.fork(db, event.data.parentID, event.data.sessionID, copiedSeq)
  if (copiedSeq !== undefined) yield* ToolState.fork(db, event.data.parentID, event.data.sessionID, copiedSeq)
  if (event.data.instructions) {
    // The parent's state through the copied history keeps the fork's prompt identical to the parent's, so it reuses the
    // parent's prompt cache. Before the parent's last compaction that state is gone; the newest values then supersede
    // every copied notice instead.
    const epoch = copiedSeq === undefined ? undefined : yield* InstructionState.at(db, event.data.parentID, copiedSeq)
    yield* epoch
      ? InstructionState.initialize(db, event.data.sessionID, epoch.epochStart, epoch.initial, epoch)
      : InstructionState.initialize(
          db,
          event.data.sessionID,
          Math.max(event.durable.seq, (copiedSeq ?? -1) + 1),
          event.data.instructions,
        )
  }
})

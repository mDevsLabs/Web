import { castDraft, produce, type WritableDraft } from "immer"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { DateTime, Effect } from "effect"
import { SessionBlob } from "../blob.js"
import { SessionEvent } from "../event.js"
import { SessionHistory } from "../history.js"
import type { SessionMessage } from "../message.js"
import { SessionMessageTable, SessionPartTable, type SessionPartData } from "../sql.js"
import {
  assistantReads,
  type DatabaseService,
  encodeMessage,
  encodeStored,
  insertParts,
  type MessageEvent,
  partRow,
  type PartRow,
  type Writes,
} from "./helpers.js"

/**
 * The write path with `experimental.part_rows: false`, unchanged from before part rows were written: every assistant
 * event rewrites the whole message. A message whose parts already live in session_part (written with the flag on,
 * or by a newer release) is written into those rows, and its row keeps an empty envelope.
 */
export function messageWrites(db: DatabaseService, event: MessageEvent): Writes {
  const partRows = (messageID: SessionMessage.ID) =>
    db
      .select()
      .from(SessionPartTable)
      .where(eq(SessionPartTable.message_id, messageID))
      .orderBy(asc(SessionPartTable.ordinal))
      .all()
      .pipe(Effect.orDie)
  // Writes `content` over a message's existing part rows, touching only the rows that changed.
  const writeParts = Effect.fnUntraced(function* (
    messageID: SessionMessage.ID,
    existing: ReadonlyArray<PartRow>,
    content: ReadonlyArray<SessionPartData>,
  ) {
    let next = (existing.at(-1)?.ordinal ?? -1) + 1
    for (const [index, part] of content.entries()) {
      const current = existing[index]
      if (current === undefined)
        yield* db
          .insert(SessionPartTable)
          .values(partRow(event.data.sessionID, messageID, next++, part, event.created))
          .run()
          .pipe(Effect.orDie)
      else if (JSON.stringify(current.data) !== JSON.stringify(part))
        yield* db
          .update(SessionPartTable)
          .set({
            type: part.type,
            call_id: part.type === "tool" ? part.id : null,
            data: part,
            time_updated: event.created,
          })
          .where(and(eq(SessionPartTable.message_id, messageID), eq(SessionPartTable.ordinal, current.ordinal)))
          .run()
          .pipe(Effect.orDie)
    }
    const stale = existing.slice(content.length).map((part) => part.ordinal)
    if (stale.length > 0)
      yield* db
        .delete(SessionPartTable)
        .where(and(eq(SessionPartTable.message_id, messageID), inArray(SessionPartTable.ordinal, stale)))
        .run()
        .pipe(Effect.orDie)
  })
  const updateMessage = Effect.fnUntraced(function* (message: SessionMessage.Info) {
    const stored = yield* SessionBlob.externalize(message)
    const { id: _, type, ...data } = encodeStored(stored)
    const parts = message.type === "assistant" && "content" in data ? yield* partRows(message.id) : []
    const updated = yield* db
      .update(SessionMessageTable)
      .set({
        type,
        time_created: DateTime.toEpochMillis(message.time.created),
        data: parts.length > 0 && "content" in data ? { ...data, content: [] } : data,
      })
      .where(and(eq(SessionMessageTable.id, message.id), eq(SessionMessageTable.session_id, event.data.sessionID)))
      .returning({ seq: SessionMessageTable.seq })
      .get()
      .pipe(Effect.orDie)
    if (!updated) return
    if (parts.length > 0 && "content" in data) yield* writeParts(message.id, parts, data.content)
    const owner = { sessionID: event.data.sessionID, messageID: message.id, seq: updated.seq }
    // Most updates only carry existing refs forward; a content rewrite may also drop some. `externalize` returns
    // the same message when it extracted nothing, so streaming updates skip the ref tables entirely.
    if (event.type === SessionEvent.MessageContentUpdated.type) yield* SessionBlob.syncRefs(db, owner, data)
    else if (stored !== message) yield* SessionBlob.recordRefs(db, owner, data)
  })
  const reads = assistantReads(db, event, (row) =>
    SessionHistory.withParts(db, [row]).pipe(
      Effect.map(([withParts = row]) => SessionHistory.decodeMessageRowSync(withParts)),
    ),
  )
  const editAssistant = (
    messageID: SessionMessage.ID,
    recipe: (draft: WritableDraft<SessionMessage.Assistant>) => void,
  ) =>
    Effect.gen(function* () {
      const assistant = yield* reads.getAssistant(messageID)
      if (!assistant) return
      yield* updateMessage(produce(assistant, recipe))
    })
  return {
    ...reads,
    updateAssistant: updateMessage,
    updateShell: updateMessage,
    updateCompaction: updateMessage,
    appendAssistantPart: (messageID, part) =>
      editAssistant(messageID, (draft) => {
        draft.content.push(castDraft(part))
      }),
    updateAssistantPart: (messageID, match, recipe) =>
      editAssistant(messageID, (draft) => {
        const found = draft.content.findLast(
          (
            item,
          ): item is WritableDraft<Extract<SessionMessage.AssistantContent, { readonly type: typeof match.type }>> =>
            item.type === match.type &&
            (match.callID === undefined || (item.type === "tool" && item.id === match.callID)) &&
            (!match.incompleteReasoning || (item.type === "reasoning" && !item.time?.completed)),
        )
        if (found) recipe(found)
      }),
    replaceAssistantParts: (messageID, parts) =>
      editAssistant(messageID, (draft) => {
        draft.content = castDraft([...parts])
      }),
  }
}

/** The default write path: each assistant part is its own session_part row. */
export function partRowWrites(db: DatabaseService, event: MessageEvent): Writes {
  /**
   * The only place a legacy inline assistant row moves to session_part, called right before its parts are written.
   * `carry: false` drops the inline parts instead of copying them, for a write that replaces them all. Returns the
   * owner the message's part refs belong to.
   */
  const prepareAssistantParts = Effect.fnUntraced(function* (messageID: SessionMessage.ID, carry: boolean) {
    const row = yield* db
      .select({
        id: SessionMessageTable.id,
        seq: SessionMessageTable.seq,
        inlineCount: sql<number>`json_array_length(${SessionMessageTable.data}, '$.content')`,
      })
      .from(SessionMessageTable)
      .where(
        and(
          eq(SessionMessageTable.id, messageID),
          eq(SessionMessageTable.session_id, event.data.sessionID),
          eq(SessionMessageTable.type, "assistant"),
        ),
      )
      .get()
      .pipe(Effect.orDie)
    if (!row) return
    const full =
      row.inlineCount > 0
        ? yield* db
            .select()
            .from(SessionMessageTable)
            .where(eq(SessionMessageTable.id, messageID))
            .get()
            .pipe(Effect.orDie)
        : undefined
    const message = full ? SessionHistory.decodeMessageRowSync(full) : undefined
    if (full && message?.type === "assistant") {
      if (carry) {
        // An older build that wrote inline content while part rows existed leaves both shapes on one message.
        // Keep the rows and append the inline parts after them, so a downgrade and re-upgrade loses nothing.
        const last = yield* db
          .select({ ordinal: sql<number | null>`max(${SessionPartTable.ordinal})` })
          .from(SessionPartTable)
          .where(eq(SessionPartTable.message_id, messageID))
          .get()
          .pipe(Effect.orDie)
        const first = (last?.ordinal ?? -1) + 1
        const partRows = message.content.map((part, index) =>
          partRow(
            event.data.sessionID,
            messageID,
            first + index,
            SessionHistory.encodePart(part),
            event.created,
            full.time_created,
          ),
        )
        yield* insertParts(db, partRows)
      }
      const { id: _, type: __, ...data } = encodeMessage({ ...message, content: [] })
      yield* db
        .update(SessionMessageTable)
        .set({ data })
        .where(and(eq(SessionMessageTable.id, messageID), eq(SessionMessageTable.session_id, event.data.sessionID)))
        .run()
        .pipe(Effect.orDie)
    }
    return { sessionID: event.data.sessionID, messageID, seq: row.seq } satisfies SessionBlob.Owner
  })
  // Assistant content is written only by the part methods below, which also record its blob refs. Envelope updates
  // keep whatever content the row already holds: inline for a legacy row that was never split, [] once it was.
  // json_extract rather than `->`, which the system SQLite on macOS 12 (3.37) can't parse.
  const updateMessage = (message: SessionMessage.Info) => {
    const {
      id: _,
      type: __,
      ...data
    } = encodeMessage(message.type === "assistant" ? { ...message, content: [] } : message)
    return db
      .update(SessionMessageTable)
      .set({
        ...(event.type === SessionEvent.Step.Started.type
          ? { time_created: DateTime.toEpochMillis(message.time.created) }
          : {}),
        data:
          message.type === "assistant"
            ? sql`json_set(${JSON.stringify(data)}, '$.content', json(coalesce(json_extract(${SessionMessageTable.data}, '$.content'), '[]')))`
            : data,
      })
      .where(and(eq(SessionMessageTable.id, message.id), eq(SessionMessageTable.session_id, event.data.sessionID)))
      .run()
      .pipe(Effect.orDie)
  }
  const reads = assistantReads(db, event, (row) => Effect.sync(() => SessionHistory.decodeMessageRowSync(row)))
  return {
    ...reads,
    appendAssistantPart(messageID, part) {
      return Effect.gen(function* () {
        const owner = yield* prepareAssistantParts(messageID, true)
        if (!owner) return
        const data = SessionHistory.encodePart(yield* SessionBlob.externalizePart(part))
        const next = yield* db
          .select({ ordinal: sql<number>`coalesce(max(${SessionPartTable.ordinal}) + 1, 0)` })
          .from(SessionPartTable)
          .where(eq(SessionPartTable.message_id, messageID))
          .get()
          .pipe(Effect.orDie)
        yield* db
          .insert(SessionPartTable)
          .values(partRow(event.data.sessionID, messageID, next?.ordinal ?? 0, data, event.created))
          .run()
          .pipe(Effect.orDie)
        yield* SessionBlob.recordRefs(db, owner, { content: [data] })
      })
    },
    updateAssistantPart(messageID, match, recipe) {
      return Effect.gen(function* () {
        const owner = yield* prepareAssistantParts(messageID, true)
        if (!owner) return
        const row = yield* db
          .select()
          .from(SessionPartTable)
          .where(
            and(
              eq(SessionPartTable.message_id, messageID),
              eq(SessionPartTable.session_id, event.data.sessionID),
              eq(SessionPartTable.type, match.type),
              match.callID !== undefined ? eq(SessionPartTable.call_id, match.callID) : undefined,
              match.incompleteReasoning
                ? sql`json_extract(${SessionPartTable.data}, '$.time.completed') is null`
                : undefined,
            ),
          )
          .orderBy(desc(SessionPartTable.ordinal))
          .limit(1)
          .get()
          .pipe(Effect.orDie)
        if (!row) return

        const current = SessionHistory.decodePartRowSync(row) as Extract<
          SessionMessage.AssistantContent,
          { readonly type: typeof match.type }
        >
        const updated = produce(current, recipe)
        if (updated === current) return
        // `externalizePart` returns the same part when it moved nothing, so streaming updates skip the ref tables.
        const stored = yield* SessionBlob.externalizePart(updated)
        const data = SessionHistory.encodePart(stored)
        yield* db
          .update(SessionPartTable)
          .set({ data, time_updated: event.created })
          .where(and(eq(SessionPartTable.message_id, messageID), eq(SessionPartTable.ordinal, row.ordinal)))
          .run()
          .pipe(Effect.orDie)
        if (stored !== updated) yield* SessionBlob.recordRefs(db, owner, { content: [data] })
      })
    },
    replaceAssistantParts(messageID, parts) {
      return Effect.gen(function* () {
        const owner = yield* prepareAssistantParts(messageID, false)
        if (!owner) return
        yield* db.delete(SessionPartTable).where(eq(SessionPartTable.message_id, messageID)).run().pipe(Effect.orDie)
        const stored = yield* Effect.forEach(parts, (part) => SessionBlob.externalizePart(part))
        const partRows = stored.map((part, ordinal) =>
          partRow(event.data.sessionID, messageID, ordinal, SessionHistory.encodePart(part), event.created),
        )
        yield* insertParts(db, partRows)
        // A content rewrite may drop media, so refs the new parts no longer name are released.
        yield* SessionBlob.syncRefs(db, owner, { content: partRows.map((part) => part.data) })
      })
    },
    updateAssistant: updateMessage,
    updateShell: updateMessage,
    updateCompaction: updateMessage,
  }
}

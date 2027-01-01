import { and, desc, eq, sql } from "drizzle-orm"
import { DateTime, Effect, Option, Schema } from "effect"
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core/query-builders/update"
import { Money } from "@mdevs/mai-schema/money"
import type { TokenUsage } from "@mdevs/mai-schema/token-usage"
import type { Bus } from "../../bus.js"
import { Config } from "../../config.js"
import type { Database } from "../../database/database.js"
import { DatabaseBatch } from "../../database/batch.js"
import { SessionBlob } from "../blob.js"
import { SessionEvent } from "../event.js"
import { SessionHistory } from "../history.js"
import { SessionMessage } from "../message.js"
import type { SessionMessageUpdater } from "../message-updater.js"
import type { SessionSchema } from "../schema.js"
import { SessionMessageTable, SessionPartTable, SessionTable, type SessionPartData } from "../sql.js"
import { SessionStored } from "../stored.js"

export type DatabaseService = Database.Interface["db"]
export type MessageEvent = Exclude<
  SessionEvent.DurableEvent,
  typeof SessionEvent.Forked.Type | typeof SessionEvent.Deleted.Type
>
export type MessageRow = typeof SessionMessageTable.$inferSelect
export type PartRow = typeof SessionPartTable.$inferSelect
export type Writes = Pick<
  SessionMessageUpdater.Adapter,
  | "getCurrentAssistant"
  | "getLatestAssistant"
  | "getAssistant"
  | "updateAssistant"
  | "appendAssistantPart"
  | "updateAssistantPart"
  | "replaceAssistantParts"
  | "updateShell"
  | "updateCompaction"
>

export const encodeMessage = Schema.encodeSync(SessionMessage.Info)
const encodeStoredUser = Schema.encodeSync(SessionStored.User)
export const encodeStored = (message: SessionMessage.Info | SessionStored.User) =>
  message.type === "user" ? encodeStoredUser(message) : encodeMessage(message)

export class SessionAlreadyProjected extends Error {}

export type Usage = {
  cost: number
  tokens: TokenUsage.Info
}

export type Terminal = {
  outcome: NonNullable<SessionSchema.Info["outcome"]>
  time: number
}

export const ForkBatchSize = 500

export const partRow = (
  sessionID: SessionSchema.ID,
  messageID: SessionMessage.ID,
  ordinal: number,
  data: SessionPartData,
  timeUpdated: number,
  timeCreated = timeUpdated,
): typeof SessionPartTable.$inferInsert => ({
  message_id: messageID,
  session_id: sessionID,
  ordinal,
  type: data.type,
  call_id: data.type === "tool" ? data.id : null,
  time_created: timeCreated,
  time_updated: timeUpdated,
  data,
})

export const insertParts = (db: DatabaseService, rows: ReadonlyArray<typeof SessionPartTable.$inferInsert>) =>
  Effect.forEach(
    DatabaseBatch.insertBatches(SessionPartTable, rows),
    (batch) => db.insert(SessionPartTable).values(batch).run().pipe(Effect.orDie),
    { discard: true },
  )

export const forkTitle = (value?: string) => {
  if (value === undefined) return
  const match = value.match(/^(.+) \(fork #(\d+)\)$/)
  if (match) return `${match[1]} (fork #${Number.parseInt(match[2], 10) + 1})`
  return `${value} (fork #1)`
}

export function setSession(
  db: DatabaseService,
  sessionID: SessionSchema.ID,
  values: SQLiteUpdateSetSource<typeof SessionTable>,
) {
  return db.update(SessionTable).set(values).where(eq(SessionTable.id, sessionID)).run().pipe(Effect.orDie)
}

export function applyUsage(db: DatabaseService, sessionID: SessionSchema.ID, value: Usage, timeUpdated?: number) {
  return setSession(db, sessionID, {
    cost: sql`${SessionTable.cost} + ${value.cost}`,
    tokens_input: sql`${SessionTable.tokens_input} + ${value.tokens.input}`,
    tokens_output: sql`${SessionTable.tokens_output} + ${value.tokens.output}`,
    tokens_reasoning: sql`${SessionTable.tokens_reasoning} + ${value.tokens.reasoning}`,
    tokens_cache_read: sql`${SessionTable.tokens_cache_read} + ${value.tokens.cache.read}`,
    tokens_cache_write: sql`${SessionTable.tokens_cache_write} + ${value.tokens.cache.write}`,
    time_updated: timeUpdated ?? sql`${SessionTable.time_updated}`,
  })
}

export function touch(db: DatabaseService, event: MessageEvent) {
  return setSession(db, event.data.sessionID, { time_updated: event.created })
}

export const publishSessionUsage = Effect.fn("SessionProjector.publishUsage")(function* (
  db: DatabaseService,
  bus: Bus.Interface,
  sessionID: SessionSchema.ID,
) {
  const row = yield* db
    .select({
      cost: SessionTable.cost,
      input: SessionTable.tokens_input,
      output: SessionTable.tokens_output,
      reasoning: SessionTable.tokens_reasoning,
      cacheRead: SessionTable.tokens_cache_read,
      cacheWrite: SessionTable.tokens_cache_write,
    })
    .from(SessionTable)
    .where(eq(SessionTable.id, sessionID))
    .get()
    .pipe(Effect.orDie)
  if (!row) return
  yield* bus.publish(SessionEvent.UsageUpdated, {
    sessionID,
    cost: Money.USD.make(row.cost),
    tokens: {
      input: row.input,
      output: row.output,
      reasoning: row.reasoning,
      cache: { read: row.cacheRead, write: row.cacheWrite },
    },
  })
})

/**
 * Reads `experimental.part_rows` from the Config in scope on every call. Part rows are on unless a config sets it to
 * false, which keeps the whole-message write path as an escape hatch; without a Config they are on.
 */
export const partRowsEnabled = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(Config.Service)
  if (Option.isNone(config)) return true
  return Config.latest(yield* config.value.entries(), "experimental")?.part_rows !== false
})

/** Assistant reads shared by both write paths; `decode` decides whether part rows are folded into `content`. */
export function assistantReads(
  db: DatabaseService,
  event: MessageEvent,
  decode: (row: MessageRow) => Effect.Effect<SessionMessage.Info>,
): Pick<Writes, "getCurrentAssistant" | "getLatestAssistant" | "getAssistant"> {
  const latest = Effect.gen(function* () {
    const row = yield* db
      .select()
      .from(SessionMessageTable)
      .where(and(eq(SessionMessageTable.session_id, event.data.sessionID), eq(SessionMessageTable.type, "assistant")))
      .orderBy(desc(SessionMessageTable.seq))
      .limit(1)
      .get()
      .pipe(Effect.orDie)
    if (!row) return
    const message = yield* decode(row)
    return message.type === "assistant" ? message : undefined
  })
  return {
    getCurrentAssistant() {
      // A newer step supersedes stale incomplete rows; never resume an older assistant projection.
      return latest.pipe(Effect.map((message) => (message && !message.time.completed ? message : undefined)))
    },
    getLatestAssistant() {
      return latest
    },
    getAssistant(messageID) {
      return Effect.gen(function* () {
        const row = yield* db
          .select()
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
        const message = yield* decode(row)
        return message.type === "assistant" ? message : undefined
      })
    },
  }
}

export const insertMessage = Effect.fnUntraced(function* (
  db: DatabaseService,
  event: SessionEvent.DurableEvent,
  message: SessionMessage.Info | SessionStored.User,
) {
  const stored = yield* SessionBlob.externalize(message)
  const { id: _, type, ...data } = encodeStored(stored)
  const timeCreated = DateTime.toEpochMillis(message.time.created)
  // Assistant content goes to session_part rows; the message row keeps an empty envelope.
  const parts = stored.type === "assistant" ? stored.content : []
  yield* db
    .insert(SessionMessageTable)
    .values({
      id: message.id,
      session_id: event.data.sessionID,
      type,
      seq: event.durable.seq,
      time_created: timeCreated,
      data: "content" in data && parts.length > 0 ? { ...data, content: [] } : data,
    })
    .run()
    .pipe(Effect.orDie)
  const partRows = parts.map((part, ordinal) =>
    partRow(event.data.sessionID, message.id, ordinal, SessionHistory.encodePart(part), event.created, timeCreated),
  )
  yield* insertParts(db, partRows)
  yield* SessionBlob.recordRefs(
    db,
    { sessionID: event.data.sessionID, messageID: message.id, seq: event.durable.seq },
    data,
  )
})

/** The newest terminal message, which owns the session summary. */
export function latestTerminal(db: DatabaseService, sessionID: SessionSchema.ID) {
  return db
    .select({
      outcome: sql<NonNullable<SessionSchema.Info["outcome"]>>`json_extract(${SessionMessageTable.data}, '$.outcome')`,
      time: SessionMessageTable.time_created,
    })
    .from(SessionMessageTable)
    .where(and(eq(SessionMessageTable.session_id, sessionID), eq(SessionMessageTable.type, "idle")))
    .orderBy(desc(SessionMessageTable.seq))
    .limit(1)
    .get()
    .pipe(Effect.orDie)
}

/**
 * Summary columns derived from the newest surviving terminal message. A
 * committed revert removes terminal messages, so the summary has to follow
 * the newest one left instead of keeping the outcome it reverted away.
 */
export function terminalSummary(terminal: Terminal | undefined, advance: boolean) {
  // A start after the last terminal is an execution still running, which a revert commit can land during.
  const running = sql`${SessionTable.time_busy} > coalesce(${SessionTable.time_idle}, -1)`
  if (!terminal)
    return {
      idle_outcome: null,
      time_idle: null,
      time_busy: sql`case when ${running} then ${SessionTable.time_busy} else null end`,
    }
  return {
    idle_outcome: terminal.outcome,
    // Unread uses a strict timestamp comparison, so a new terminal must advance even within one millisecond.
    time_idle: advance
      ? sql`max(${terminal.time}, coalesce(${SessionTable.time_idle} + 1, ${terminal.time}))`
      : terminal.time,
    // Otherwise a start after the newest terminal belonged to an execution whose messages no longer survive.
    time_busy: sql`case when ${running} then ${SessionTable.time_busy} else min(coalesce(${SessionTable.time_busy}, ${terminal.time}), ${terminal.time}) end`,
  }
}

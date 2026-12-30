export * as V1Migration from "./v1-migration.bun.js"

import { eq, sql } from "drizzle-orm"
import { Cause, Effect, Fiber, Layer, Option, Semaphore } from "effect"
import path from "node:path"
import { EventSequenceTable } from "../event/sql.js"
import { KVTable } from "../kv/sql.js"
import { Project } from "../project.js"
import { ProjectTable } from "../project/sql.js"
import { AbsolutePath } from "../schema.js"
import { SessionMessage } from "../session/message.js"
import { SessionSchema } from "../session/schema.js"
import { SessionMessageTable, SessionTable } from "../session/sql.js"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Database } from "./database.js"
import { storedAbsolutePath } from "./path.js"
import { countNextSessions, importNextDatabase, nextPath } from "./v1-migration/next-db.js"
import { transformSession } from "./v1-migration/transform.js"
import type {
  MigrationState,
  Options,
  Progress,
  RunResult,
  RuntimeState,
  SourceMessage,
  SourcePart,
  Status,
} from "./v1-migration/types.js"

export { transformSession }
export type {
  SourceMessage,
  SourcePart,
  Status,
  TransformInput,
  TransformResult,
  Warning,
} from "./v1-migration/types.js"

const lock = Semaphore.makeUnsafe(1)
const MIGRATION_STATE_KEY = "migration.v1-v2"
const EVENT_DELETE_BATCH_SIZE = 1_000
let runtimeState: RuntimeState = { status: "idle" }

export function status(): Effect.Effect<Status, never, Database.Service> {
  return Effect.gen(function* () {
    const db = (yield* Database.Service).db
    if (!(yield* hasLegacySessions(db))) return { status: "completed" as const }
    const state = yield* readState(db)
    if (runtimeState.status === "running") return runtimeState
    if (runtimeState.status === "error") return runtimeState
    if (state?.phase === "completed") return { status: "completed" as const }
    return { status: "required" as const }
  })
}

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    runtimeState = { status: "running", progress: { label: "Clearing old events" } }
    yield* run().pipe(
      Effect.matchCauseEffect({
        onFailure: (cause) =>
          Effect.sync(() => {
            runtimeState = { status: "error", error: errorText(Cause.squash(cause)) }
          }).pipe(Effect.andThen(Effect.logError("V1 migration failed", { cause }))),
        onSuccess: () =>
          Effect.sync(() => {
            runtimeState = { status: "idle" }
          }),
      }),
      Effect.forkScoped({ startImmediately: true }),
    )
  }),
)

function errorText(input: unknown): string {
  if (!(input instanceof Error)) return String(input)
  const cause = input.cause
  return cause === undefined ? input.message : `${input.message}\nCaused by: ${errorText(cause)}`
}

function updateProgress(progress: Progress) {
  if (runtimeState.status === "running") runtimeState = { status: "running", progress }
}

export function run(
  options: Options = {},
): Effect.Effect<RunResult, never, Database.Service | Global.Service | Project.Service | FSUtil.Service> {
  return lock.withPermit(
    Effect.gen(function* () {
      const db = (yield* Database.Service).db
      const global = yield* Global.Service
      const state = yield* readState(db)
      if (state?.phase === "completed") return { status: "completed" as const }
      if (!(yield* hasLegacySessions(db))) return { status: "completed" as const }
      const now = Date.now()
      yield* db.run(sql`
          INSERT OR IGNORE INTO project (id, worktree, time_created, time_updated, time_active, sandboxes)
          VALUES (${Project.ID.global}, ${path.parse(global.data).root}, ${now}, ${now}, ${now}, '[]')
        `)
      if (state === undefined)
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              while (true) {
                yield* tx.run(sql`
                    DELETE FROM event
                    WHERE rowid IN (SELECT rowid FROM event LIMIT ${EVENT_DELETE_BATCH_SIZE})
                  `)
                const deleted = (yield* tx.get<{ value: number }>(sql`SELECT changes() AS value`))?.value ?? 0
                if (deleted < EVENT_DELETE_BATCH_SIZE) break
                yield* Effect.yieldNow
              }
              yield* tx
                .insert(KVTable)
                .values({ key: MIGRATION_STATE_KEY, value: { phase: "sessions" } })
                .run()
            }),
          )
          .pipe(Effect.orDie)
      const apiMessages = yield* db.get(
        sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migration_v1_api_message'`,
      )
      const sourceTotal = yield* countNextSessions(nextPath(options, global.data))
      const legacyTotal = (yield* db.get<{ value: number }>(sql`SELECT COUNT(*) AS value FROM session`))?.value ?? 0
      const cursor = state?.phase === "sessions" ? state.cursor : undefined
      const migrated =
        cursor !== undefined
          ? ((yield* db.get<{ value: number }>(sql`SELECT COUNT(*) AS value FROM session WHERE id >= ${cursor}`))
              ?.value ?? 0)
          : 0
      const denominator = sourceTotal + legacyTotal
      updateProgress({ label: "Migrating sessions", numerator: migrated, denominator })
      yield* importNextDatabase(db, nextPath(options, global.data), (completed) => {
        updateProgress({ label: "Migrating sessions", numerator: migrated + completed, denominator })
      })
      updateProgress({ label: "Migrating sessions", numerator: migrated + sourceTotal, denominator })
      const projects = new Map(
        (yield* db.all<{ id: string; worktree: string }>(sql`SELECT id, worktree FROM project`)).map((project) => [
          project.id,
          project.worktree,
        ]),
      )
      const directories = new Map<string, { project: Project.Resolved; path: string } | undefined>()
      let lookupTimedOut = false
      while (true) {
        const state = yield* readState(db)
        const cursorValue = state?.phase === "sessions" ? state.cursor : undefined
        const nextID = yield* db.get<{
          id: string
          project_id: string
          workspace_id: string | null
          directory: string
          path: string | null
          time_updated: number
          imported: number
        }>(sql`
          SELECT id, project_id, workspace_id, directory, path, time_updated,
            EXISTS (SELECT 1 FROM session_v2 WHERE session_v2.id = session.id) AS imported
          FROM session
          ${cursorValue === undefined ? sql`` : sql`WHERE id < ${cursorValue}`}
          ORDER BY id DESC LIMIT 1
        `)
        if (!nextID) break
        const projectID = projects.has(nextID.project_id) ? nextID.project_id : Project.ID.global
        // Legacy ACP sessions can store a cwd relative to an unknown process directory.
        // Use the project worktree instead, and leave the original V1 row intact.
        const directory =
          !nextID.directory || storedAbsolutePath(nextID.directory)
            ? nextID.directory
            : (storedAbsolutePath(projects.get(projectID) ?? path.parse(global.data).root) ?? "")
        const unowned =
          projectID === Project.ID.global &&
          nextID.workspace_id === null &&
          !nextID.imported &&
          directory === nextID.directory
        if (unowned && !lookupTimedOut && !directories.has(directory)) {
          const resolved = yield* resolveDirectory(directory)
          // One hung directory (e.g. a dead network mount) usually means more; leave the rest under global.
          if (Option.isNone(resolved)) {
            lookupTimedOut = true
            yield* Effect.logWarning("Stopped resolving V1 session directories after a timeout", { directory })
          }
          directories.set(directory, Option.getOrUndefined(resolved))
        }
        const owner = unowned ? directories.get(directory) : undefined
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              yield* tx
                .insert(KVTable)
                .values({ key: MIGRATION_STATE_KEY, value: { phase: "sessions", cursor: nextID.id } })
                .onConflictDoUpdate({
                  target: KVTable.key,
                  set: { value: { phase: "sessions", cursor: nextID.id }, time_updated: Date.now() },
                })
                .run()
              if (projectID !== nextID.project_id)
                yield* Effect.logWarning("Reassigned V1 session with missing project", {
                  sessionID: nextID.id,
                  projectID: nextID.project_id,
                })
              if (directory !== nextID.directory)
                yield* Effect.logWarning("Replaced relative V1 session directory", {
                  sessionID: nextID.id,
                  directory: nextID.directory,
                  resolved: directory,
                })
              if (owner && !projects.has(owner.project.id))
                yield* tx
                  .insert(ProjectTable)
                  .values({
                    id: owner.project.id,
                    worktree: owner.project.canonical,
                    vcs: owner.project.vcs?.type,
                    sandboxes: [],
                    time_active: nextID.time_updated,
                  })
                  .onConflictDoNothing()
                  .run()
              yield* tx.run(sql`
                  INSERT OR IGNORE INTO session_v2 (
                    id, project_id, workspace_id, parent_id, slug, directory, path, title, version, share_url,
                    summary_additions, summary_deletions, summary_files, summary_diffs, metadata, cost,
                    tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write,
                    revert, permission, agent, model, time_created, time_updated, time_compacting, time_archived
                  )
                  SELECT
                    id, ${owner?.project.id ?? projectID}, workspace_id, parent_id, slug, ${directory}, ${owner?.path ?? nextID.path}, title, version, share_url,
                    summary_additions, summary_deletions, summary_files, summary_diffs, metadata, cost,
                    tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write,
                    revert, NULL, agent, model, time_created, time_updated, time_compacting, time_archived
                  FROM session
                  WHERE id = ${nextID.id}
                `)
              const next = yield* tx
                .select()
                .from(SessionTable)
                .where(eq(SessionTable.id, SessionSchema.ID.make(nextID.id)))
                .get()
              if (!next) return yield* Effect.die(new Error(`Failed to copy V1 session ${nextID.id}`))
              // Restore the API's already-ordered messages in the same transaction as the import cursor.
              if (apiMessages) {
                const last = yield* tx.get<{ seq: number }>(sql`
                  SELECT seq FROM migration_v1_api_message WHERE session_id = ${next.id} ORDER BY seq DESC LIMIT 1
                `)
                if (last) {
                  // importNextDatabase runs first. Keep rows it already supplied for this ID or sequence.
                  yield* tx.run(sql`
                    INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
                    SELECT id, session_id, type, seq, time_created, time_updated, data
                    FROM migration_v1_api_message WHERE session_id = ${next.id}
                    ON CONFLICT DO NOTHING
                  `)
                  yield* tx
                    .insert(EventSequenceTable)
                    .values({ aggregate_id: next.id, seq: last.seq })
                    .onConflictDoUpdate({
                      target: EventSequenceTable.aggregate_id,
                      set: { seq: sql`max(${EventSequenceTable.seq}, ${last.seq})`, owner_id: null },
                    })
                    .run()
                  return
                }
              }
              const sourceMessages = yield* tx.all<SourceMessage>(
                sql`SELECT id, session_id, time_created, time_updated, data FROM message WHERE session_id = ${next.id}`,
              )
              const sourceParts = yield* tx.all<SourcePart>(
                sql`SELECT id, message_id, session_id, time_created, time_updated, data FROM part WHERE session_id = ${next.id}`,
              )
              const transformed = transformSession({ session: next, messages: sourceMessages, parts: sourceParts })
              yield* Effect.forEach(transformed.warnings, (warning) =>
                Effect.logWarning("Skipped V1 migration row", warning),
              )
              yield* tx.delete(SessionMessageTable).where(eq(SessionMessageTable.session_id, next.id)).run()
              yield* Effect.forEach(transformed.messages, (message) =>
                tx
                  .insert(SessionMessageTable)
                  .values({
                    id: SessionMessage.ID.make(message.id),
                    session_id: SessionSchema.ID.make(message.session_id),
                    type: message.type,
                    seq: message.seq,
                    time_created: message.time_created,
                    time_updated: message.time_updated,
                    data: sql`${JSON.stringify(message.data)}`,
                  })
                  .run(),
              )
              yield* tx
                .update(SessionTable)
                .set({ ...transformed.session, time_updated: next.time_updated })
                .where(eq(SessionTable.id, next.id))
                .run()
              yield* tx
                .insert(EventSequenceTable)
                .values({ aggregate_id: next.id, seq: transformed.watermark })
                .onConflictDoUpdate({
                  target: EventSequenceTable.aggregate_id,
                  set: { seq: transformed.watermark, owner_id: null },
                })
                .run()
            }),
          )
          .pipe(Effect.orDie)
        if (owner && !projects.has(owner.project.id)) projects.set(owner.project.id, owner.project.canonical)
        if (runtimeState.status === "running")
          runtimeState = {
            status: "running",
            progress: {
              label: "Migrating sessions",
              numerator: (runtimeState.progress.numerator ?? 0) + 1,
              denominator,
            },
          }
        yield* Effect.yieldNow
      }
      yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            if (apiMessages) yield* tx.run(sql`DROP TABLE migration_v1_api_message`)
            yield* tx
              .insert(KVTable)
              .values({ key: MIGRATION_STATE_KEY, value: { phase: "completed" } })
              .onConflictDoUpdate({
                target: KVTable.key,
                set: { value: { phase: "completed" }, time_updated: Date.now() },
              })
              .run()
          }),
        )
        .pipe(Effect.orDie)
      return { status: "completed" as const }
    }).pipe(Effect.orDie),
  )
}

// V1 grouped non-git sessions under global; V2 resolves an owner for each directory.
// Discovery must not publish adoption events for sessions already stored in V2.
// Any failure keeps the session under global. The lookup runs detached so a filesystem or git call
// that ignores interruption cannot stall the migration; Option.none means it timed out.
function resolveDirectory(directory: string) {
  return Effect.gen(function* () {
    const fiber = yield* Effect.forkDetach(
      Effect.gen(function* () {
        if (!directory) return
        const fs = yield* FSUtil.Service
        const normalized = yield* fs
          .realPath(path.resolve(FSUtil.windowsPath(directory)))
          .pipe(Effect.orElseSucceed(() => undefined))
        if (!normalized || !(yield* fs.isDir(normalized))) return
        const projects = yield* Project.Service
        const project = yield* projects.resolve(AbsolutePath.make(normalized), { persist: false })
        return {
          project,
          path: path.relative(project.directory, normalized).replaceAll("\\", "/"),
        }
      }),
    )
    const result = yield* Fiber.join(fiber).pipe(
      Effect.catchDefect((defect) =>
        Effect.logWarning("Failed to resolve V1 session directory", { directory, defect }).pipe(Effect.as(undefined)),
      ),
      Effect.timeoutOption("5 seconds"),
    )
    if (Option.isNone(result)) yield* Effect.forkDetach(Fiber.interrupt(fiber))
    return result
  })
}

function readState(db: Database.Interface["db"]): Effect.Effect<MigrationState | undefined> {
  return db
    .select({ value: KVTable.value })
    .from(KVTable)
    .where(eq(KVTable.key, MIGRATION_STATE_KEY))
    .get()
    .pipe(
      Effect.map((row) => parseState(row?.value)),
      Effect.orDie,
    )
}

function parseState(input: unknown): MigrationState | undefined {
  if (!input || typeof input !== "object" || !("phase" in input)) return
  if (input.phase === "completed") return { phase: "completed" }
  if (input.phase !== "sessions") return
  if (!("cursor" in input) || input.cursor === undefined) return { phase: "sessions" }
  if (typeof input.cursor === "string") return { phase: "sessions", cursor: input.cursor }
}

function hasLegacySessions(db: Database.Interface["db"]) {
  return db.get(sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'session'`).pipe(
    Effect.map((row) => row !== undefined),
    Effect.orDie,
  )
}

export * as SessionProjector from "./projector.js"

import { and, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm"
import { DateTime, Effect, Layer, Schema, Stream } from "effect"
import path from "path"
import { AutomationTable } from "../automation/sql.js"
import { Bus } from "../bus.js"
import { CodeModeRepl } from "../codemode/repl.js"
import { Database } from "../database/database.js"
import { ProjectTable } from "../project/sql.js"
import { AbsolutePath, RelativePath } from "../schema.js"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Model } from "@mdevs/mai-schema/model"
import { Project } from "@mdevs/mai-schema/project"
import { Worktree } from "@mdevs/mai-schema/worktree"
import { SessionBlob } from "./blob.js"
import { SessionCwdStore } from "./cwd-store.js"
import { SessionEvent } from "./event.js"
import { SessionHistory } from "./history.js"
import { SessionInbox } from "./inbox.js"
import { InstructionState } from "./instruction-state.js"
import type { SessionMessage } from "./message.js"
import { SessionMessageUpdater } from "./message-updater.js"
import type { SessionSchema } from "./schema.js"
import { SessionSide } from "./side.js"
import { SessionInboxTable, SessionMessageTable, SessionTable } from "./sql.js"
import { ToolState } from "./tool-state.js"
import { projectFork } from "./projector/fork.js"
import {
  SessionAlreadyProjected,
  applyUsage,
  insertMessage,
  latestTerminal,
  partRowsEnabled,
  publishSessionUsage,
  setSession,
  terminalSummary,
  touch,
  type DatabaseService,
  type MessageEvent,
  type Terminal,
} from "./projector/helpers.js"
import { messageWrites, partRowWrites } from "./projector/writes.js"

export { SessionAlreadyProjected }

function run(db: DatabaseService, event: MessageEvent) {
  return Effect.gen(function* () {
    const latestTyped = <T extends "shell" | "compaction">(type: T, predicate: SQL) =>
      db
        .select()
        .from(SessionMessageTable)
        .where(
          and(eq(SessionMessageTable.session_id, event.data.sessionID), eq(SessionMessageTable.type, type), predicate),
        )
        .orderBy(desc(SessionMessageTable.seq))
        .limit(1)
        .get()
        .pipe(
          Effect.orDie,
          Effect.map((row) => {
            if (!row) return
            const message = SessionHistory.decodeMessageRowSync(row)
            return message.type === type ? (message as Extract<SessionMessage.Info, { readonly type: T }>) : undefined
          }),
        )
    const writes = (yield* partRowsEnabled) ? partRowWrites(db, event) : messageWrites(db, event)
    const adapter: SessionMessageUpdater.Adapter = {
      ...writes,
      getAgent() {
        return db
          .select({ agent: SessionTable.agent })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) => row?.agent ?? undefined),
          )
      },
      getModel() {
        return db
          .select({ model: SessionTable.model })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) => (row?.model ? Schema.decodeUnknownSync(Model.Ref)(row.model) : undefined)),
          )
      },
      getLocation() {
        return db
          .select({
            directory: SessionTable.directory,
            workspaceID: SessionTable.workspace_id,
            projectID: SessionTable.project_id,
            subpath: SessionTable.path,
          })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) =>
              row
                ? {
                    location: {
                      directory: AbsolutePath.make(row.directory),
                      workspaceID: row.workspaceID ?? undefined,
                    },
                    projectID: row.projectID,
                    subpath: row.subpath === null ? undefined : RelativePath.make(row.subpath),
                  }
                : undefined,
            ),
          )
      },
      getShell: (shellID) =>
        latestTyped("shell", sql`json_extract(${SessionMessageTable.data}, '$.shellID') = ${shellID}`),
      getCompaction: () =>
        latestTyped("compaction", sql`json_extract(${SessionMessageTable.data}, '$.status') = 'running'`),
      appendMessage: (message) => insertMessage(db, event, message),
    }
    yield* SessionMessageUpdater.update(adapter, event)
  })
}

function projectIdle(
  db: DatabaseService,
  event:
    | typeof SessionEvent.Execution.Succeeded.Type
    | typeof SessionEvent.Execution.Failed.Type
    | typeof SessionEvent.Execution.Interrupted.Type,
) {
  return Effect.gen(function* () {
    yield* run(db, event)
    if (event.type === SessionEvent.Execution.Interrupted.type && event.data.reason === "shutdown") return
    const terminal = yield* latestTerminal(db, event.data.sessionID)
    yield* setIdle(db, event.data.sessionID, terminal)
  })
}

export function setIdle(db: DatabaseService, sessionID: SessionSchema.ID, terminal: Terminal | undefined) {
  return setSession(db, sessionID, {
    ...terminalSummary(terminal, true),
    time_updated: sql`${SessionTable.time_updated}`,
  })
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const db = (yield* Database.Service).db
    const repl = yield* CodeModeRepl.Service
    // Sessions whose ownership came from the directory's previous resolution
    // follow its new identity. Location, transcript, instructions, and recency
    // are untouched: the session did not move, its directory got identified.
    yield* bus.project(Worktree.Event.Resolved, (event) =>
      Effect.gen(function* () {
        const candidates = [
          ...new Set(
            [event.data.previous, Project.ID.global, ...(event.data.adopted ?? [])].filter(
              (id) => id !== event.data.projectID,
            ),
          ),
        ]
        if (candidates.length === 0) return
        const rows = yield* db
          .select({
            id: SessionTable.id,
            directory: SessionTable.directory,
            projectID: SessionTable.project_id,
            canonical: ProjectTable.worktree,
          })
          .from(SessionTable)
          .innerJoin(ProjectTable, eq(SessionTable.project_id, ProjectTable.id))
          .where(
            and(
              inArray(SessionTable.project_id, candidates),
              isNull(SessionTable.workspace_id),
              or(
                event.data.adopted?.length ? inArray(SessionTable.project_id, event.data.adopted) : undefined,
                and(
                  gte(SessionTable.directory, event.data.directory),
                  lte(SessionTable.directory, AbsolutePath.make(event.data.directory + "\uffff")),
                ),
              ),
            ),
          )
          .all()
          .pipe(Effect.orDie)
        yield* Effect.forEach(
          rows,
          (row) => {
            const directory = event.data.adopted?.includes(row.projectID)
              ? row.canonical
              : AbsolutePath.make(path.resolve(row.directory))
            if (!FSUtil.contains(event.data.directory, directory)) return Effect.void
            return setSession(db, row.id, {
              project_id: event.data.projectID,
              path: RelativePath.make(path.relative(event.data.directory, directory).replaceAll("\\", "/")),
              // Self-assignment suppresses the column's $onUpdate: adoption is not activity.
              time_updated: sql`${SessionTable.time_updated}`,
            })
          },
          { discard: true },
        )
        // Automations follow the same way, or every run fails because its session moved to another project.
        const automations = yield* db
          .select({ id: AutomationTable.id, directory: AutomationTable.directory })
          .from(AutomationTable)
          .where(
            and(
              inArray(AutomationTable.project_id, candidates),
              gte(AutomationTable.directory, event.data.directory),
              lte(AutomationTable.directory, event.data.directory + "\uffff"),
            ),
          )
          .all()
          .pipe(Effect.orDie)
        const moved = automations
          .filter((row) => FSUtil.contains(event.data.directory, path.resolve(row.directory)))
          .map((row) => row.id)
        if (moved.length === 0) return
        yield* db
          .update(AutomationTable)
          .set({ project_id: event.data.projectID, time_updated: sql`${AutomationTable.time_updated}` })
          .where(inArray(AutomationTable.id, moved))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* Effect.forEach(
      SessionEvent.DurableDefinitions,
      (definition) => bus.project(definition, (event) => projectSession(db, repl, event)),
      { discard: true },
    )
    yield* bus.subscribe([SessionEvent.Step.Ended, SessionEvent.Step.Failed, SessionEvent.UsageRecorded]).pipe(
      Stream.runForEach((event) => {
        if (
          event.type === SessionEvent.Step.Failed.type &&
          (event.data.cost === undefined || event.data.tokens === undefined)
        )
          return Effect.void
        return publishSessionUsage(db, bus, event.data.sessionID)
      }),
      Effect.forkScoped({ startImmediately: true }),
    )
  }),
)

function projectSession(
  db: DatabaseService,
  repl: CodeModeRepl.Interface,
  event: SessionEvent.DurableEvent,
): Effect.Effect<void> {
  switch (event.type) {
    case SessionEvent.Created.type:
      return Effect.gen(function* () {
        const stored = yield* db
          .insert(SessionTable)
          .values({
            id: event.data.sessionID,
            project_id: event.data.projectID,
            workspace_id: event.data.location.workspaceID ?? null,
            parent_id: event.data.parentID,
            slug: event.data.slug,
            directory: event.data.location.directory,
            path: event.data.subpath,
            title: event.data.title,
            agent: event.data.agent,
            model: event.data.model,
            metadata: SessionSide.writeStored(SessionCwdStore.writeStored(event.data.metadata, undefined), false),
            permission: event.data.permissions,
            version: event.data.version,
            time_created: event.created,
            time_updated: event.created,
          })
          .onConflictDoNothing()
          .returning({ sessionID: SessionTable.id })
          .get()
          .pipe(Effect.orDie)
        if (!stored) return yield* Effect.die(new SessionAlreadyProjected())
      })
    case SessionEvent.Moved.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* setSession(db, event.data.sessionID, {
          directory: event.data.location.directory,
          path: event.data.subpath,
          ...(event.data.projectID ? { project_id: event.data.projectID } : {}),
          workspace_id: event.data.location.workspaceID ?? null,
          time_updated: event.created,
        })
        if (!event.data.projectID) return
        // Automations that run through the session follow it to the new project, or every run pauses. A prompt sent to
        // another session depends only on that session's project, so it stays.
        const automations = yield* db
          .select({ id: AutomationTable.id, action: AutomationTable.action })
          .from(AutomationTable)
          .where(eq(AutomationTable.session_id, event.data.sessionID))
          .all()
          .pipe(Effect.orDie)
        const moved = automations
          .filter(
            (row) =>
              row.action.type !== "prompt" ||
              row.action.to.session === undefined ||
              row.action.to.session === event.data.sessionID,
          )
          .map((row) => row.id)
        if (moved.length === 0) return
        yield* db
          .update(AutomationTable)
          .set({ project_id: event.data.projectID, time_updated: sql`${AutomationTable.time_updated}` })
          .where(inArray(AutomationTable.id, moved))
          .run()
          .pipe(Effect.orDie)
      })
    case SessionEvent.Deleted.type:
      return Effect.gen(function* () {
        yield* SessionBlob.releaseSession(db, event.data.sessionID)
        yield* repl.releaseSession(db, event.data.sessionID)
        yield* db.delete(SessionTable).where(eq(SessionTable.id, event.data.sessionID)).run().pipe(Effect.orDie)
      })
    case SessionEvent.AgentSelected.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* setSession(db, event.data.sessionID, { agent: event.data.agent, time_updated: event.created })
      })
    case SessionEvent.ModelSelected.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* setSession(db, event.data.sessionID, { model: event.data.model, time_updated: event.created })
        yield* ToolState.clearIfModelChanged(
          db,
          event.data.sessionID,
          `${event.data.model.providerID}/${event.data.model.id}`,
        )
      })
    case SessionEvent.Renamed.type:
      return setSession(db, event.data.sessionID, { title: event.data.title, time_updated: event.created })
    case SessionEvent.MetadataUpdated.type:
      return Effect.gen(function* () {
        const row = yield* db
          .select({ metadata: SessionTable.metadata })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(Effect.orDie)
        const cwd = SessionCwdStore.readStored(row?.metadata).cwd
        const side = SessionSide.readStored(row?.metadata).side
        yield* setSession(db, event.data.sessionID, {
          metadata: SessionSide.writeStored(SessionCwdStore.writeStored(event.data.metadata, cwd), side),
          time_updated: event.created,
        })
      })
    case SessionEvent.Permissions.type:
      return setSession(db, event.data.sessionID, { permission: event.data.permissions, time_updated: event.created })
    case SessionEvent.Viewed.type: {
      const idle = event.data.idle
      return setSession(db, event.data.sessionID, {
        // Monotone watermark: a duplicate or stale view never regresses, and a terminal event
        // committing after the viewer's observation keeps the newer idle transition unread.
        time_viewed: sql`max(${idle}, coalesce(${SessionTable.time_viewed}, ${idle}))`,
        time_updated: sql`${SessionTable.time_updated}`,
      })
    }
    case SessionEvent.Archived.type:
      return setSession(db, event.data.sessionID, { time_archived: event.created, time_updated: event.created })
    case SessionEvent.Unarchived.type:
      return setSession(db, event.data.sessionID, { time_archived: null, time_updated: event.created })
    case SessionEvent.UsageRecorded.type:
      return applyUsage(db, event.data.sessionID, event.data)
    case SessionEvent.Forked.type:
      return projectFork(db, repl, event)
    case SessionEvent.InboxDelivered.type:
      return Effect.gen(function* () {
        const input = yield* SessionInbox.projectDelivered(db, {
          id: event.data.inboxID,
          sessionID: event.data.sessionID,
        })
        const time = { created: DateTime.makeUnsafe(event.created) }
        if (input.type === "user")
          yield* insertMessage(db, event, {
            id: input.id,
            type: "user",
            metadata: input.payload.metadata,
            text: input.payload.text,
            files: input.payload.files,
            agents: input.payload.agents,
            skills: input.payload.skills,
            time,
          })
        if (input.type === "synthetic")
          yield* insertMessage(db, event, {
            id: input.id,
            type: "synthetic",
            text: input.payload.text,
            description: input.payload.description,
            metadata: input.payload.metadata,
            time,
          })
      })
    case SessionEvent.InboxEnqueued.type:
      return Effect.gen(function* () {
        yield* SessionInbox.projectAdmitted(db, {
          enqueuedSeq: event.durable.seq,
          id: event.data.inboxID,
          sessionID: event.data.sessionID,
          item: event.data.item,
          timeCreated: event.created,
        })
        yield* touch(db, event)
      })
    case SessionEvent.InboxCancelled.type:
      return SessionInbox.projectCancelled(db, {
        id: event.data.inboxID,
        sessionID: event.data.sessionID,
      })
    case SessionEvent.InboxDeliveryChanged.type:
      return SessionInbox.projectDeliveryChanged(db, {
        id: event.data.inboxID,
        sessionID: event.data.sessionID,
        delivery: event.data.delivery,
      })
    case SessionEvent.Execution.Started.type:
      return setSession(db, event.data.sessionID, {
        time_busy: event.created,
        time_updated: sql`${SessionTable.time_updated}`,
      })
    case SessionEvent.Execution.Succeeded.type:
    case SessionEvent.Execution.Failed.type:
    case SessionEvent.Execution.Interrupted.type:
      return projectIdle(db, event)
    case SessionEvent.InstructionsUpdated.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* InstructionState.apply(db, event.data.sessionID, event.durable.seq, event.data.delta)
      })
    case SessionEvent.Step.Started.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* touch(db, event)
      })
    case SessionEvent.Step.Ended.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* applyUsage(db, event.data.sessionID, event.data, event.created)
      })
    case SessionEvent.Step.Failed.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        if (event.data.cost !== undefined && event.data.tokens !== undefined)
          yield* applyUsage(
            db,
            event.data.sessionID,
            { cost: event.data.cost, tokens: event.data.tokens },
            event.created,
          )
        else yield* touch(db, event)
      })
    case SessionEvent.Compaction.Ended.type:
      return Effect.gen(function* () {
        yield* run(db, event)
        yield* InstructionState.advanceEpoch(db, event.data.sessionID, event.durable.seq)
        yield* ToolState.clear(db, event.data.sessionID)
      })
    case SessionEvent.RevertEvent.Staged.type:
      repl.forget(event.data.sessionID)
      return setSession(db, event.data.sessionID, { revert: event.data.revert, time_updated: event.created })
    case SessionEvent.RevertEvent.Cleared.type:
      repl.forget(event.data.sessionID)
      return setSession(db, event.data.sessionID, { revert: null, time_updated: event.created })
    case SessionEvent.RevertEvent.Committed.type:
      return Effect.gen(function* () {
        const boundary = yield* db
          .select({ seq: SessionMessageTable.seq })
          .from(SessionMessageTable)
          .where(
            and(eq(SessionMessageTable.session_id, event.data.sessionID), eq(SessionMessageTable.id, event.data.to)),
          )
          .get()
          .pipe(Effect.orDie)
        if (!boundary) return yield* Effect.die(new Error(`Revert boundary message not found: ${event.data.to}`))
        yield* db
          .delete(SessionMessageTable)
          .where(
            and(eq(SessionMessageTable.session_id, event.data.sessionID), gte(SessionMessageTable.seq, boundary.seq)),
          )
          .run()
          .pipe(Effect.orDie)
        yield* db
          .delete(SessionInboxTable)
          .where(
            and(
              eq(SessionInboxTable.session_id, event.data.sessionID),
              gte(SessionInboxTable.enqueued_seq, boundary.seq),
            ),
          )
          .run()
          .pipe(Effect.orDie)
        // The boundary took the terminal messages with it, so the summary follows the newest one left.
        const terminal = yield* latestTerminal(db, event.data.sessionID)
        // The discarded history takes its owed drains with it; new work rings again.
        yield* setSession(db, event.data.sessionID, {
          ...terminalSummary(terminal, false),
          revert: null,
          doorbell: false,
          time_updated: event.created,
        })
        yield* InstructionState.rewind(db, event.data.sessionID, boundary.seq)
        yield* ToolState.rewind(db, event.data.sessionID, boundary.seq)
        yield* SessionBlob.releaseFrom(db, event.data.sessionID, boundary.seq)
        yield* repl.releaseFrom(db, event.data.sessionID, boundary.seq)
      })
    case SessionEvent.MessageContentUpdated.type:
    case SessionEvent.Synthetic.type:
    case SessionEvent.Skill.Activated.type:
    case SessionEvent.Shell.Started.type:
    case SessionEvent.Shell.Ended.type:
    case SessionEvent.Step.FirstToken.type:
    case SessionEvent.Step.Streamed.type:
    case SessionEvent.Text.Started.type:
    case SessionEvent.Text.Ended.type:
    case SessionEvent.Tool.Input.Started.type:
    case SessionEvent.Tool.Input.Ended.type:
    case SessionEvent.Tool.Called.type:
    case SessionEvent.Tool.Durable.type:
    case SessionEvent.Tool.Success.type:
    case SessionEvent.Tool.Failed.type:
    case SessionEvent.Reasoning.Started.type:
    case SessionEvent.Reasoning.Ended.type:
    case SessionEvent.RetryScheduled.type:
    case SessionEvent.Compaction.Started.type:
    case SessionEvent.Compaction.Failed.type:
      return run(db, event)
    default: {
      const exhaustive: never = event
      return exhaustive
    }
  }
}

export const node = makeGlobalNode({
  name: "session-projector",
  layer,
  deps: [Bus.node, Database.node, CodeModeRepl.node],
})

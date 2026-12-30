import {
  Action,
  ActionInput,
  CreateInput,
  ID,
  Info,
  Outcome,
  Request,
  Status,
  Target,
  Trigger,
  Update,
  UpdateInput,
} from "@mdevs/mai-schema/automation"
import type { ProjectID } from "@mdevs/mai-schema/project-id"
import { Context, type Effect, Schema } from "effect"
import type { Invocation } from "./author.js"
import type { AutomationLifecycle } from "./lifecycle.js"
import type { AutomationTable } from "./sql.js"
import type { FileSystem } from "../filesystem.js"
import type { Permission } from "../permission.js"
import type { Session } from "../session.js"
import type { SessionSchema } from "../session/schema.js"

export { Action, ActionInput, CreateInput, ID, Info, Outcome, Request, Status, Target, Trigger, Update, UpdateInput }

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Automation.NotFoundError", {
  automationID: ID,
}) {
  override get message() {
    return `Automation not found: ${this.automationID}`
  }
}

export class InvalidError extends Schema.TaggedError<InvalidError>()("Automation.InvalidError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

export class DisabledError extends Schema.TaggedError<DisabledError>()("Automation.DisabledError", {}) {
  override get message() {
    return "Automations are disabled. Set automations to true in config to enable them."
  }
}

export interface ListInput {
  readonly sessionID?: SessionSchema.ID
  readonly projectID?: ProjectID
  /** Only automations in the project that owns this absolute directory, or that ran in it. */
  readonly directory?: string
}

export interface Interface {
  readonly create: (
    input: CreateInput,
    invocation?: Invocation,
  ) => Effect.Effect<Info, InvalidError | DisabledError | Session.NotFoundError | Permission.Error>
  /**
   * Changes an automation in place, keeping its id, owning session, run count and state. Changing its action or
   * trigger authorizes the result as create does; other updates validate without reauthorizing. A run already in
   * progress finishes, and is recorded against the automation as edited.
   */
  readonly update: (
    input: UpdateInput,
    invocation?: Invocation,
  ) => Effect.Effect<Info, NotFoundError | InvalidError | DisabledError | Session.NotFoundError | Permission.Error>
  /** Oldest first, leaving out automations whose directory has automations off. */
  readonly list: (input?: ListInput) => Effect.Effect<Info[], InvalidError | DisabledError | Session.NotFoundError>
  /**
   * These fail with DisabledError when the automation's directory has automations off. `get` with a `projectID`
   * treats an automation in another project as missing, whatever its directory's config.
   */
  readonly get: (
    id: ID,
    options?: { readonly projectID?: ProjectID },
  ) => Effect.Effect<Info, NotFoundError | DisabledError>
  readonly pause: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError>
  readonly resume: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError>
  /** Runs an active timer automation once now, leaving its schedule as it was. Event watches can't run now. */
  readonly runNow: (id: ID) => Effect.Effect<Info, NotFoundError | DisabledError | InvalidError>
  readonly remove: (id: ID) => Effect.Effect<void, NotFoundError | DisabledError>
  /** Whether automations are enabled in the config of `directory`. */
  readonly enabled: (directory: string) => Effect.Effect<boolean, FileSystem.DirectoryNotFoundError>
  /** Runs every automation that is due now, at most once each. */
  readonly tick: Effect.Effect<void>
  /**
   * Owns timer ticks and MCP subscriptions until interrupted. A SQLite lease elects one scheduler per database.
   */
  readonly run: Effect.Effect<never>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-Automation") {}

export type Row = typeof AutomationTable.$inferSelect
export type AutomationRecord = AutomationLifecycle.Record
export type AutomationRun = AutomationLifecycle.Run

/** What create and update validate: create's input, where an update may also pass false to remove an expiry or timeout. */
export type PrepareInput = Omit<CreateInput, "expires" | "timeout"> & {
  readonly expires?: string | false
  readonly timeout?: string | false
}

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const MIN_PROMPT_INTERVAL = MINUTE
export const MIN_CODE_INTERVAL = 15_000
/** The loop re-reads the table at least this often, so clock jumps and missed doorbells are caught. */
export const MAX_SLEEP = 30_000
export const LEADER_KEY = "automation:leader"
export const LEADER_TTL = 2 * MAX_SLEEP
/** How long a due automation waits before reading config again while automations are disabled there. */
export const DISABLED_RETRY = HOUR
/** How long an automation whose prompt failed waits before trying again. */
export const FAILED_RETRY = 5 * MINUTE
/** How many scheduled runs this process works on at once. */
export const RUN_CONCURRENCY = 4
export const RELATIVE = /^in\s+(.+)$/i
export const OFFSET = /\d(?:z|[+-]\d{2}:?\d{2})$/i

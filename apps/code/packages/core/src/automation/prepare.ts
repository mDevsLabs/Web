import os from "node:os"
import path from "node:path"
import { type Action, type ActionInput, durationMillis, type Trigger } from "@mdevs/mai-schema/automation"
import type { ProjectID } from "@mdevs/mai-schema/project-id"
import { AbsolutePath } from "@mdevs/mai-schema/schema"
import { absurd, Clock, Cron, DateTime, Effect, Option, Result } from "effect"
import { Agent } from "../agent.js"
import { type Invocation, matchesAuthor } from "./author.js"
import { AutomationCode } from "./code.js"
import { AutomationEvent } from "./event.js"
import { defaultTarget, duration, invalidTime, parseTime, sameAction, sameTrigger } from "./helpers.js"
import { AutomationLifecycle } from "./lifecycle.js"
import { AutomationShell } from "./shell.js"
import type { FileSystem } from "../filesystem.js"
import type { Instance } from "../instance/service.js"
import type { Location } from "../location.js"
import { Permission } from "../permission.js"
import { Plugin } from "../plugin/service.js"
import type { Project } from "../project.js"
import type { Session } from "../session.js"
import type { SessionSchema } from "../session/schema.js"
import {
  type AutomationRecord,
  DisabledError,
  InvalidError,
  MIN_CODE_INTERVAL,
  MIN_PROMPT_INTERVAL,
  type PrepareInput,
  RELATIVE,
} from "./types.js"

export interface AutomationPreparerDeps {
  readonly sessions: Session.Interface
  readonly projects: Project.Interface
  readonly instances: Instance.Interface
  readonly inDirectory: (
    directory: string,
    workspaceID?: Location.Ref["workspaceID"],
  ) => <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | FileSystem.DirectoryNotFoundError, Exclude<R, Instance.Services>>
  readonly settings: (
    directory: string,
    workspaceID?: Location.Ref["workspaceID"],
  ) => Effect.Effect<
    { readonly enabled: boolean; readonly timezone: string | undefined },
    FileSystem.DirectoryNotFoundError
  >
  readonly subagent: (
    owner: SessionSchema.Info,
    id: Agent.ID,
    invocation?: Invocation,
    model?: string,
    authorize?: boolean,
  ) => Effect.Effect<
    unknown,
    InvalidError | Permission.CorrectedError | FileSystem.DirectoryNotFoundError | Session.NotFoundError
  >
}

export function makePreparer({
  inDirectory,
  instances,
  projects,
  sessions,
  settings,
  subagent,
}: AutomationPreparerDeps) {
  const resolveZone = (tz: string | undefined) => {
    if (tz === undefined) return Effect.succeed(DateTime.zoneMakeLocal())
    return Option.match(DateTime.zoneMakeNamed(tz), {
      onNone: () => Effect.fail(new InvalidError({ reason: `Unknown time zone: ${tz}` })),
      onSome: Effect.succeed,
    })
  }

  /** The timer trigger as stored, with a relative `at` fixed to an instant, and its first due time. */
  const firstDue = Effect.fnUntraced(function* (
    trigger: AutomationLifecycle.TimerTrigger,
    action: ActionInput,
    zone: DateTime.TimeZone,
    now: number,
  ) {
    switch (trigger.type) {
      case "at": {
        const at = parseTime(trigger.at, zone, now)
        if (Option.isNone(at)) return yield* new InvalidError({ reason: invalidTime(trigger.at) })
        if (at.value <= now) return yield* new InvalidError({ reason: `Time is in the past: ${trigger.at}` })
        const stored = RELATIVE.test(trigger.at.trim()) ? { ...trigger, at: new Date(at.value).toISOString() } : trigger
        return AutomationLifecycle.TimerPlan.make({ trigger: stored, firstDue: at.value })
      }
      case "every": {
        const every = yield* duration(trigger.every)
        const code = action.type === "code"
        if (every < (code ? MIN_CODE_INTERVAL : MIN_PROMPT_INTERVAL)) {
          return yield* new InvalidError({
            reason: code ? "every must be at least 15 seconds" : "every must be at least 1 minute",
          })
        }
        if (Option.isNone(DateTime.make(now + every)))
          return yield* new InvalidError({ reason: `Invalid duration: ${trigger.every}` })
        return AutomationLifecycle.TimerPlan.make({ trigger, firstDue: now + every })
      }
      case "cron": {
        const cron = Cron.parse(trigger.cron, zone)
        if (Result.isFailure(cron)) return yield* new InvalidError({ reason: cron.failure.message })
        if (cron.success.seconds.size !== 1)
          return yield* new InvalidError({ reason: "cron must run at most once a minute" })
        const next = AutomationLifecycle.nextCron(cron.success, now)
        if (next === undefined) return yield* new InvalidError({ reason: `cron never runs: ${trigger.cron}` })
        return AutomationLifecycle.TimerPlan.make({ trigger, firstDue: next })
      }
      default:
        return absurd<AutomationLifecycle.Plan>(trigger)
    }
  })

  /** Resolves an action to its stored form, validating and authorizing it unless `retained` is unchanged. */
  const resolveAction = Effect.fnUntraced(function* (
    input: PrepareInput,
    owner: SessionSchema.Info | undefined,
    trigger: Trigger,
    directory: string,
    projectID: ProjectID,
    invocation?: Invocation,
    retained?: Action,
  ) {
    const action = retained ?? input.action
    switch (action.type) {
      case "prompt": {
        const to = defaultTarget(action.to, owner)
        if (to === undefined)
          return yield* new InvalidError({ reason: "A prompt action needs `to` when there is no session" })
        // Another project's Session is out of reach, as it is for the automation tools.
        if (to.session !== undefined && (yield* sessions.get(to.session)).projectID !== projectID)
          return yield* new InvalidError({ reason: `Session ${to.session} is in another project` })
        if (to.subagent !== undefined) {
          // The child of each run hangs off the creating Session.
          if (owner === undefined)
            return yield* new InvalidError({ reason: "A prompt to a subagent needs a session to be its parent" })
          yield* subagent(owner, to.subagent, invocation, to.model, retained === undefined)
        }
        return { type: "prompt" as const, prompt: action.prompt, to }
      }
      case "shell": {
        if (!owner) return yield* new InvalidError({ reason: "A shell action needs a session" })
        if (retained === undefined) {
          yield* AutomationShell.authorize(owner, input.name, trigger, action, invocation).pipe(
            instances.provide(owner),
            Effect.mapError((error) => (typeof error === "string" ? new InvalidError({ reason: error }) : error)),
          )
        }
        return action
      }
      case "code": {
        // Tool permissions are asked in, and checked against, the creating Session.
        if (owner === undefined) return yield* new InvalidError({ reason: "A code action needs a session" })
        if (retained !== undefined) return action
        const code = { type: "code" as const, code: action.code, args: action.args }
        yield* AutomationCode.authorize(owner, input.name, trigger, code, invocation).pipe(
          inDirectory(directory),
          Effect.mapError((error) => (typeof error === "string" ? new InvalidError({ reason: error }) : error)),
        )
        return code
      }
      default:
        return absurd<Action>(action)
    }
  })

  const assertAuthor = Effect.fnUntraced(function* (owner: SessionSchema.Info, invocation: Invocation, reason: string) {
    yield* Plugin.awaitActivation
    const agents = yield* Agent.Service
    const agent = yield* agents.select(owner.agent)
    if (!matchesAuthor(owner, agent.info, invocation)) return yield* new InvalidError({ reason })
  })

  /**
   * Validates an automation's definition and authorizes it when it changed as create runs it. An update passes its
   * `previous` record, whose directory, project and, while the trigger and action are unchanged, zone and approval
   * it keeps. The schedule is left to AutomationLifecycle, which applies the definition to the automation as it is
   * when it's written.
   */
  const prepare = Effect.fnUntraced(function* (
    input: PrepareInput,
    invocation?: Invocation,
    previous?: AutomationRecord,
  ) {
    const owner = input.sessionID === undefined ? undefined : yield* sessions.get(input.sessionID)
    // Every action type outlives its creating session and runs against this server, so a session
    // confined to a workspace environment may not create one.
    if (owner?.location.workspaceID !== undefined)
      return yield* new InvalidError({
        reason: "Create or update an automation from a local session, not one in a workspace environment",
      })
    const directory = previous?.directory ?? owner?.location.directory ?? input.directory ?? os.homedir()
    if (!path.isAbsolute(directory))
      return yield* new InvalidError({ reason: `Directory must be an absolute path: ${directory}` })
    const missingDirectory = () => Effect.fail(new InvalidError({ reason: `Directory does not exist: ${directory}` }))
    const config = yield* settings(directory).pipe(
      Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory),
    )
    if (!config.enabled) return yield* new DisabledError()
    const kept = previous !== undefined && sameTrigger(input.trigger, previous.schedule.trigger)
    const trigger = kept ? previous.schedule.trigger : input.trigger
    const unchanged = kept && sameAction(input.action, previous.action, owner)
    // A kept approval still requires a tool call to come from the session's current agent. Subagent prompts check
    // this in `subagent`; session prompts never did.
    if (unchanged && owner && invocation && (trigger.type === "event" || previous.action.type !== "prompt"))
      yield* assertAuthor(
        owner,
        invocation,
        `Use the session's current agent for the ${trigger.type === "event" ? "watch" : "automation"}`,
      ).pipe(instances.provide(owner), Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory))
    const zone = yield* resolveZone(
      kept ? previous.tz : ((trigger.type === "event" ? undefined : trigger.tz) ?? config.timezone),
    )
    const authorizeWatch = Effect.fnUntraced(function* (trigger: Extract<Trigger, { type: "event" }>) {
      if (!owner || !invocation)
        return yield* new InvalidError({
          reason: "Create or update an event automation from a tool call in a local session",
        })
      yield* Effect.gen(function* () {
        const agents = yield* Agent.Service
        const agent = yield* agents.select(owner.agent)
        if (!matchesAuthor(owner, agent.info, invocation))
          return yield* new InvalidError({
            reason: "Use the session's current agent for the watch",
          })
        const permission = yield* Permission.Service
        yield* permission.assert({
          ...invocation,
          action: "mai_watch_mcp_event",
          resources: [trigger.server],
          metadata: { automation: input.name, trigger },
        })
        yield* AutomationEvent.check(trigger).pipe(
          Effect.mapError((error) => new InvalidError({ reason: error.message })),
        )
      }).pipe(inDirectory(directory), Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory))
      return AutomationLifecycle.WatchPlan.make({ trigger, agent: invocation.agent })
    })
    const plan =
      trigger.type === "event"
        ? unchanged && previous.schedule._tag === "Watch"
          ? AutomationLifecycle.WatchPlan.make({ trigger, agent: previous.schedule.agent })
          : yield* authorizeWatch(trigger)
        : // A kept `at` may already be past, so only an interval or cron is checked again.
          kept && previous.schedule._tag === "Timer" && previous.schedule.trigger.type === "at"
          ? AutomationLifecycle.TimerPlan.make({ trigger: previous.schedule.trigger })
          : yield* firstDue(trigger, input.action, zone, yield* Clock.currentTimeMillis)
    const now = yield* Clock.currentTimeMillis
    // An update leaves out what it keeps and passes false for what it removes.
    const expires = input.expires
    const expiresAt =
      expires === undefined
        ? previous?.expiresAt
        : expires === false
          ? undefined
          : yield* Option.match(parseTime(expires, zone, now), {
              onNone: () => Effect.fail(new InvalidError({ reason: invalidTime(expires) })),
              onSome: Effect.succeed,
            })
    if (AutomationLifecycle.expiresFirst(previous, { plan, expiresAt, expires }, now))
      return yield* new InvalidError({
        reason: "The automation expires before it first runs",
      })
    const timeout =
      input.timeout === undefined
        ? previous?.timeout
        : input.timeout === false && previous !== undefined
          ? undefined
          : input.timeout
    if (timeout !== undefined) {
      if (input.action.type === "prompt")
        return yield* new InvalidError({
          reason:
            input.timeout === undefined && previous !== undefined
              ? "timeout is only allowed for code and shell actions; pass timeout: false when switching to prompt"
              : "timeout is only allowed for code and shell actions",
        })
      if (typeof timeout !== "string" || Option.isNone(Option.filter(durationMillis(timeout), (value) => value > 0)))
        return yield* new InvalidError({
          reason: `Invalid timeout: ${timeout}. Use a positive duration like "10 minutes", or omit for no limit.`,
        })
    }
    const projectID =
      previous?.projectID ?? owner?.projectID ?? (yield* projects.resolve(AbsolutePath.make(directory))).id
    const action = yield* resolveAction(
      input,
      owner,
      plan.trigger,
      directory,
      projectID,
      invocation,
      unchanged ? previous.action : undefined,
    ).pipe(Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory))
    const sessionID = previous?.sessionID ?? owner?.id
    const definition: AutomationLifecycle.Definition = {
      ...(sessionID !== undefined && { sessionID }),
      name: input.name,
      tz: DateTime.zoneToString(zone),
      action,
      ...(timeout !== undefined && { timeout }),
      ...(expiresAt !== undefined && { expiresAt }),
      plan,
    }
    return { projectID, directory, definition, now }
  })

  return { prepare }
}

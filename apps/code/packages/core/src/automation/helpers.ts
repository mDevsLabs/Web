import { isDeepStrictEqual } from "node:util"
import {
  type Action,
  type ActionInput,
  type Info,
  type Target,
  type Trigger,
  durationMillis,
} from "@mdevs/mai-schema/automation"
import { Clock, DateTime, Effect, Option } from "effect"
import type { Agent } from "../agent.js"
import { AutomationLifecycle } from "./lifecycle.js"
import type { SessionSchema } from "../session/schema.js"
import { type AutomationRecord, InvalidError, RELATIVE } from "./types.js"

const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|([+-])(\d{2}):?(\d{2}))?$/i
const MINUTE = 60_000

export const invalidTime = (raw: string) =>
  `Invalid time: ${raw}. Use "in 10 minutes", an ISO 8601 timestamp with offset (2026-10-27T14:00:00Z), or a wall-clock time (2026-10-27T09:00).`

export const duration = (value: string) =>
  Option.match(durationMillis(value), {
    onNone: () => Effect.fail(new InvalidError({ reason: `Invalid duration: ${value}` })),
    onSome: (millis) =>
      millis > 0
        ? Effect.succeed(millis)
        : Effect.fail(new InvalidError({ reason: `Duration must be positive: ${value}` })),
  })

/** Parses "in 10 minutes", an ISO 8601 instant with an offset, or an ISO 8601 wall-clock time in `zone`. */
export const parseTime = (raw: string, zone: DateTime.TimeZone, now: number) => {
  const input = raw.trim()
  const relative = RELATIVE.exec(input)
  if (relative) {
    return Option.flatMap(durationMillis(relative[1]), (delay) =>
      delay > 0 ? Option.map(DateTime.make(now + delay), DateTime.toEpochMillis) : Option.none(),
    )
  }
  const match = ISO_TIME.exec(input)
  if (!match) return Option.none()
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] === undefined ? 0 : Number(match[6])
  const millisecond = match[7] === undefined ? 0 : Number(match[7].slice(0, 3).padEnd(3, "0"))
  // Build from UTC parts and check them back so parsing never depends on host TZ,
  // engine-specific Date string rules, or silent calendar rollover (such as Feb 30).
  const utc = DateTime.make({ year, month, day, hour, minute, second, millisecond })
  if (Option.isNone(utc)) return Option.none()
  const parts = DateTime.toPartsUtc(utc.value)
  if (
    parts.year !== year ||
    parts.month !== month ||
    parts.day !== day ||
    parts.hour !== hour ||
    parts.minute !== minute ||
    parts.second !== second
  ) {
    return Option.none()
  }
  if (match[8] === undefined) {
    return Option.map(
      DateTime.makeZoned(utc.value, { timeZone: zone, adjustForTimeZone: true }),
      DateTime.toEpochMillis,
    )
  }
  if (match[9] === undefined) return Option.some(DateTime.toEpochMillis(utc.value))
  const offsetHour = Number(match[10])
  const offsetMinute = Number(match[11])
  if (offsetHour > 23 || offsetMinute > 59) return Option.none()
  const offset = (match[9] === "+" ? 1 : -1) * (offsetHour * 60 + offsetMinute) * MINUTE
  return Option.map(
    DateTime.makeZoned(utc.value, { timeZone: offset, adjustForTimeZone: true }),
    DateTime.toEpochMillis,
  )
}

export const timedOut = (timeout: string) => `Timed out after ${timeout}`

/** Runs `effect`, switching to `orElse` once `timeout` has passed since the run started at `now`. */
export const limited = <A, E, R, A2, E2, R2>(
  timeout: string | undefined,
  now: number,
  effect: Effect.Effect<A, E, R>,
  orElse: (timeout: string) => Effect.Effect<A2, E2, R2>,
) => {
  if (timeout === undefined) return effect
  return Clock.currentTimeMillis.pipe(
    Effect.flatMap((at) =>
      Effect.timeoutOrElse(effect, {
        duration: Math.max(0, now + AutomationLifecycle.millis(timeout) - at),
        orElse: () => orElse(timeout),
      }),
    ),
  )
}

export const optionalTime = (value: number | undefined) =>
  value === undefined ? undefined : DateTime.makeUnsafe(value)

export const defaultTarget = (to: Target | undefined, owner?: SessionSchema.Info) =>
  to ?? (owner === undefined ? undefined : { session: owner.id })

/**
 * Whether an update supplies the same action as the stored definition, after defaults are applied. Must compare every
 * stored field: when true the stored action is kept, so an ignored field would be silently discarded.
 */
export const sameAction = (next: ActionInput, previous: Action, owner?: SessionSchema.Info) => {
  if (next === previous) return true
  switch (next.type) {
    case "code":
      return previous.type === "code" && next.code === previous.code && isDeepStrictEqual(next.args, previous.args)
    case "shell":
      return previous.type === "shell" && next.command === previous.command
    case "prompt": {
      if (previous.type !== "prompt" || next.prompt !== previous.prompt) return false
      const to = defaultTarget(next.to, owner)
      if (to === undefined) return false
      return (
        to.session === previous.to.session && to.subagent === previous.to.subagent && to.model === previous.to.model
      )
    }
  }
}

/**
 * Whether an update supplies the same trigger as the stored schedule. Must compare every stored field: when true the
 * stored trigger is kept, so an ignored field would be silently discarded.
 */
export const sameTrigger = (next: Trigger, previous: Trigger) => {
  if (next === previous) return true
  switch (next.type) {
    case "at":
      return previous.type === "at" && next.at === previous.at && next.tz === previous.tz
    case "every":
      return previous.type === "every" && next.every === previous.every && next.tz === previous.tz
    case "cron":
      return previous.type === "cron" && next.cron === previous.cron && next.tz === previous.tz
    case "event":
      return (
        previous.type === "event" &&
        next.server === previous.server &&
        next.event === previous.event &&
        isDeepStrictEqual(next.args, previous.args)
      )
  }
}

export const deliverySummary = (sessionID: SessionSchema.ID, subagent?: Agent.ID) =>
  `${subagent === undefined ? "Prompted" : "Started subagent"} ${sessionID}`

export const pauseNotice = (record: AutomationRecord, reason: string) =>
  `Automation "${record.name}" (${record.id}) paused${reason ? `: ${reason}` : ""}`

export const toInfo = (record: AutomationRecord, running: boolean): Info => ({
  id: record.id,
  name: record.name,
  projectID: record.projectID,
  sessionID: record.sessionID,
  directory: record.directory,
  trigger: record.schedule.trigger,
  tz: record.tz,
  action: record.action,
  expires: optionalTime(record.expiresAt),
  status: AutomationLifecycle.status(record.schedule),
  nextDueAt: optionalTime(AutomationLifecycle.nextDue(record.schedule)),
  runCount: record.history.runCount,
  lastRunAt: optionalTime(record.history.lastRunAt),
  lastOutcome: record.history.lastOutcome,
  lastOutput: record.history.lastOutput,
  timeout: record.timeout,
  ...(running && { running }),
  state: record.state ?? undefined,
  time: { created: DateTime.makeUnsafe(record.created), updated: DateTime.makeUnsafe(record.updated) },
})

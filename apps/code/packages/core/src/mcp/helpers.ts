import type { Mcp } from "@mdevs/mai-schema/mcp"
import { Cause, Clock, type Duration, Effect, Exit, Queue, Result, Schedule, Stream, type Types } from "effect"
import type { Form } from "../form.js"
import { Identity } from "../identity.js"
import type { McpClient } from "./client.js"
import type { McpConnection } from "./connection.js"
import { EventStreamRejectedError, EventStreamTerminatedError, reopen } from "./event-stream.js"
import { McpLifecycle } from "./lifecycle.js"
import {
  type EventPosition,
  type EventUpdate,
  EventsUnavailableError,
  type Interface,
  MAX_CURSOR,
  Resource,
  ResourceCatalog,
  ResourceTemplate,
  SEEN_EVENTS,
  type ServerEntry,
  type ServerName,
  type Status,
  type Tool,
} from "./types.js"

// Where a server's credentials live: its identity's for a server that uses one, otherwise its own integration's.
export const credentialsOf = (entry: ServerEntry) =>
  entry.identity ? Identity.integrationID(entry.identity) : entry.integrationID

// Only a remote server whose config parsed can sign in.
export const remoteTarget = (entry: ServerEntry) =>
  Result.isSuccess(entry.target) && entry.target.success.type === "remote" ? entry.target.success : undefined

// Every phase change goes through here. The phase changes before a latch opens, which can resume a waiter at once.
// Returns whether retained tools changed, so callers can publish ToolsChanged when tools appear or vanish.
export const advance = (entry: ServerEntry, transition: McpLifecycle.Transition) => {
  const previous = entry.phase
  const updated = McpLifecycle.next(previous, transition)
  entry.phase = updated
  if (updated !== previous) McpLifecycle.settle(previous)
  const hadRetained = McpLifecycle.retained(previous) !== undefined
  const hasRetained = McpLifecycle.retained(updated) !== undefined
  if (
    (hadRetained && !hasRetained) ||
    transition._tag === "Disabled" ||
    ((transition._tag === "Reset" || transition._tag === "Retain") && transition.retained === undefined)
  )
    entry.tagged = undefined
  return hadRetained !== hasRetained
}

export const status = (entry: ServerEntry): Status =>
  entry.phase._tag === "Idle" && entry.connection.client ? { status: "connected" } : McpLifecycle.offline(entry.phase)

export const isEnded = (error: Error) =>
  error instanceof EventStreamRejectedError ||
  error instanceof EventStreamTerminatedError ||
  error instanceof EventsUnavailableError

export const cloneConfig = (config: Mcp.ServerConfig) => structuredClone(config) as Types.DeepMutable<Mcp.ServerConfig>

// The identity a server signs in with: the one it names.
export const identityOf = (config: Mcp.ServerConfig | undefined) =>
  config?.type === "remote" && config.identity ? config.identity : undefined

export const toAttachedTools = (server: ServerName, tools: ReadonlyArray<McpClient.Tool>) =>
  tools.map((tool): Tool => ({ ...tool, server }))

export const toCatalog = (name: ServerName, catalog: McpConnection.Catalog) =>
  ResourceCatalog.make({
    resources: catalog.resources.map((resource) =>
      Resource.make({
        server: name,
        name: resource.name,
        uri: resource.uri,
        description: resource.description,
        mimeType: resource.mimeType,
      }),
    ),
    templates: catalog.templates.map((template) =>
      ResourceTemplate.make({
        server: name,
        name: template.name,
        uriTemplate: template.uriTemplate,
        description: template.description,
        mimeType: template.mimeType,
      }),
    ),
  })

export function mergeCatalogs(catalogs: ReadonlyArray<ResourceCatalog>) {
  return ResourceCatalog.make({
    resources: catalogs
      .flatMap((catalog) => catalog.resources)
      .toSorted(
        (a, b) => a.server.localeCompare(b.server) || a.name.localeCompare(b.name) || a.uri.localeCompare(b.uri),
      ),
    templates: catalogs
      .flatMap((catalog) => catalog.templates)
      .toSorted(
        (a, b) =>
          a.server.localeCompare(b.server) ||
          a.name.localeCompare(b.name) ||
          a.uriTemplate.localeCompare(b.uriTemplate),
      ),
  })
}

/**
 * Follows an event type through the server's events `open` gives, as `Mcp.follow` does. `open` fails with
 * EventsUnavailableError when following can't go on, and with another error to retry later.
 */
export const followEvents = (
  server: ServerName,
  input: Parameters<Interface["follow"]>[1],
  open: Effect.Effect<McpClient.Events, Error>,
  wake?: Effect.Effect<void>,
  reopenSchedule: Schedule.Schedule<Duration.Duration> = reopen,
) =>
  Stream.callback<EventUpdate, Error>((queue) =>
    Effect.gen(function* () {
      let position = input.position ?? { cursor: null, seen: [] }
      let gap = false
      const move = (next: EventPosition) => {
        const moved = next.cursor !== position.cursor
        position = next
        return moved ? Queue.offer(queue, { type: "position", position }) : Effect.void
      }
      let step = yield* Schedule.toStep(reopenSchedule)
      while (true) {
        let activated = false
        const exit = yield* Stream.unwrap(
          open.pipe(
            Effect.map((events) =>
              events.stream({ name: input.name, arguments: input.arguments, cursor: position.cursor }),
            ),
          ),
        ).pipe(
          Stream.tap((message) => {
            if (message.type === "error")
              return Effect.logWarning("mcp event stream error", {
                server,
                name: input.name,
                code: message.error.code,
              })
            // A cursor is kept and sent back on every reopen, so a server can't make it arbitrarily large.
            if ((message.cursor?.length ?? 0) > MAX_CURSOR)
              return Effect.fail(
                new EventsUnavailableError({ server, message: "The MCP server sent an oversized event cursor." }),
              )
            if (message.type === "heartbeat") return move({ ...position, cursor: message.cursor })
            if (message.type === "active") {
              activated = true
              gap ||= message.cursor !== null && message.truncated
              position = { ...position, cursor: message.cursor }
              return Queue.offer(queue, { type: "position", position })
            }
            // A server replaying from an older cursor can send an event again; the last ones are remembered.
            if (position.seen.includes(message.eventId)) return move({ ...position, cursor: message.cursor })
            position = { cursor: message.cursor, seen: [...position.seen, message.eventId].slice(-SEEN_EVENTS) }
            const update = {
              type: "event" as const,
              event: message,
              position,
              ...(gap ? { truncated: true as const } : {}),
            }
            gap = false
            return Queue.offer(queue, update)
          }),
          Stream.concat(Stream.fail(new Error(`MCP server ${server} closed the event stream`))),
          Stream.runDrain,
          Effect.exit,
        )
        if (Exit.isSuccess(exit)) return
        if (Cause.hasInterruptsOnly(exit.cause)) return yield* Effect.failCause(exit.cause)
        const error = Cause.squash(exit.cause)
        if (!(error instanceof Error) || isEnded(error)) return yield* Effect.failCause(exit.cause)
        yield* Queue.offer(queue, { type: "pending" })
        // Only a confirmed open resets the backoff delay, not a failed attempt.
        if (activated) step = yield* Schedule.toStep(reopenSchedule)
        const [, delay] = yield* step(yield* Clock.currentTimeMillis, undefined).pipe(Effect.orDie)
        const sleep = Effect.sleep(delay)
        yield* wake ? Effect.raceFirst(sleep, wake) : sleep
      }
    }),
  )

// Schema `optional` strips undefined-valued properties on encode, so fields can assign
// optional properties directly instead of conditionally spreading them.
export function toElicitationField(key: string, property: ElicitationProperty, required: boolean): Form.Field {
  // Some servers emit machine titles like "string with format email"; prefer description/key over those.
  const machineTitle = /^(boolean|string|number|integer|array|object)(\s+with\b.*|\s+in\b.*)?$/i
  const title =
    property.title && !machineTitle.test(property.title.trim()) ? property.title : (property.description ?? key)
  const base = {
    key,
    title,
    description: property.description === title ? undefined : property.description,
    required: required || undefined,
  }
  switch (property.type) {
    case "boolean":
      return { ...base, type: "boolean", default: property.default }
    case "number":
    case "integer":
      return {
        ...base,
        type: property.type,
        minimum: property.minimum,
        maximum: property.maximum,
        default: property.default,
      }
    case "array":
      return {
        ...base,
        type: "multiselect",
        options:
          "anyOf" in property.items
            ? property.items.anyOf.map((option) => ({ value: option.const, label: option.title }))
            : property.items.enum.map((value) => ({ value, label: value })),
        custom: false,
        minItems: property.minItems,
        maxItems: property.maxItems,
        default: property.default,
      }
    case "string": {
      const options =
        "oneOf" in property
          ? property.oneOf.map((option) => ({ value: option.const, label: option.title }))
          : "enum" in property
            ? property.enum.map((value, index) => ({
                value,
                label: ("enumNames" in property ? property.enumNames?.[index] : undefined) ?? value,
              }))
            : undefined
      return {
        ...base,
        type: "string",
        format: "format" in property ? property.format : undefined,
        minLength: "minLength" in property ? property.minLength : undefined,
        maxLength: "maxLength" in property ? property.maxLength : undefined,
        default: property.default,
        options,
        custom: options ? false : undefined,
      }
    }
  }
}

type ElicitationProperty = McpClient.ElicitationFormParams["requestedSchema"]["properties"][string]

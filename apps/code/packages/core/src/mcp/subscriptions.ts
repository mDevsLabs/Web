import { McpEvent } from "@mdevs/mai-schema/mcp-event"
import type { Mcp } from "@mdevs/mai-schema/mcp"
import { Effect, FiberMap, type Schema, Stream } from "effect"
import { Hash } from "@mdevs/mai-util/hash"
import type { Bus } from "../bus.js"
import { canonicalJson } from "../util/canonical-json.js"
import { EventStreamRejectedError, EventStreamTerminatedError } from "./event-stream.js"
import {
  type EventPosition,
  type EventUpdate,
  type Interface,
  NotFoundError,
  ServerName,
  type Subscription,
} from "./types.js"

type Followed = { -readonly [K in Exclude<keyof Subscription, "cursor">]: Subscription[K] } & {
  position: EventPosition
}

/** Manages experimental MCP Event subscriptions backed by a FiberMap. */
export const createSubscriptionManager = (deps: {
  bus: Bus.Interface
  follow: Interface["follow"]
  requireServer: (name: ServerName) => Effect.Effect<unknown, NotFoundError>
}) =>
  Effect.gen(function* () {
    const followed = new Map<string, Followed>()
    const streams = yield* FiberMap.make<string>()
    const runStream = yield* FiberMap.runtime(streams)<never>()

    const view = (sub: Followed): Subscription => ({
      id: sub.id,
      server: sub.server,
      name: sub.name,
      arguments: sub.arguments,
      status: sub.status,
      cursor: sub.position.cursor,
    })

    const setStatus = (sub: Followed, status: Mcp.SubscriptionStatus) =>
      Effect.suspend(() => {
        if (sub.status.status === status.status) return Effect.void
        sub.status = status
        return deps.bus.publish(McpEvent.ExperimentalSubscriptionChanged, { id: sub.id })
      })

    const publish = (sub: Followed) =>
      deps.follow(sub.server, { name: sub.name, arguments: sub.arguments, position: sub.position }).pipe(
        Stream.runForEach((update: EventUpdate) => {
          if (update.type === "pending") return setStatus(sub, { status: "pending" })
          // The position moves past an event only once it is published.
          const publishEvent =
            update.type === "event"
              ? deps.bus.publish(McpEvent.ExperimentalEvent, {
                  id: sub.id,
                  server: sub.server,
                  name: sub.name,
                  eventId: update.event.eventId,
                  timestamp: update.event.timestamp,
                  data: update.event.data,
                  cursor: update.event.cursor,
                  ...(update.truncated ? { truncated: true } : {}),
                })
              : Effect.void
          return publishEvent.pipe(
            Effect.andThen(
              Effect.sync(() => {
                sub.position = update.position
              }),
            ),
            Effect.andThen(setStatus(sub, { status: "active" })),
          )
        }),
        Effect.catch((error) =>
          setStatus(
            sub,
            error instanceof EventStreamRejectedError || error instanceof EventStreamTerminatedError
              ? {
                  status: "ended",
                  reason: error instanceof EventStreamRejectedError ? "rejected" : "terminated",
                  error: { code: error.code, message: error.message },
                }
              : { status: "ended", reason: "unavailable" },
          ),
        ),
      )

    const subscribe = (
      server: string,
      input: { name: string; arguments?: Schema.JsonObject; cursor?: string | null },
    ) =>
      Effect.gen(function* () {
        const name = ServerName.make(server)
        yield* deps.requireServer(name)
        const id = "mcpsub_" + Hash.sha256(canonicalJson([name, input.name, input.arguments ?? {}])).slice(0, 24)
        const existing = followed.get(id)
        if (existing && existing.status.status !== "ended") return view(existing)
        const sub: Followed = {
          id,
          server: name,
          name: input.name,
          arguments: input.arguments,
          status: { status: "pending" },
          // Only a resumed subscription keeps the event IDs it delivered; one given a cursor starts over from it.
          position:
            input.cursor === undefined
              ? (existing?.position ?? { cursor: null, seen: [] })
              : { cursor: input.cursor, seen: [] },
        }
        followed.set(id, sub)
        yield* deps.bus.publish(McpEvent.ExperimentalSubscriptionChanged, { id })
        runStream(id, publish(sub))
        return view(sub)
      })

    const unsubscribe = (id: string) =>
      Effect.gen(function* () {
        if (!followed.delete(id)) return
        yield* FiberMap.remove(streams, id)
        yield* deps.bus.publish(McpEvent.ExperimentalSubscriptionChanged, { id })
      })

    const subscriptions = () => Effect.sync(() => Array.from(followed.values(), view))

    return { subscribe, unsubscribe, subscriptions }
  })

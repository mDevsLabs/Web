import { isDeepStrictEqual } from "node:util"
import { McpEvent } from "@mdevs/mai-schema/mcp-event"
import type { Transport } from "@modelcontextprotocol/client"
import { Effect, Exit, Scope } from "effect"
import type { Bus } from "../bus.js"
import type { KeyedMutex } from "../effect/keyed-mutex.js"
import { Environment } from "../environment/index.js"
import type { Location } from "../location.js"
import type { McpClient } from "./client.js"
import { toAttachedTools } from "./helpers.js"
import { type AttachedEntry, FALLBACK_LIST_TIMEOUT, type Options, SkillsChanged, type ServerName } from "./types.js"

export function createAttachedManager({
  attached,
  attachedLocks,
  bus,
  elicitation,
  environment,
  fork,
  location,
  options,
  root,
}: {
  attached: Map<ServerName, AttachedEntry[]>
  attachedLocks: KeyedMutex.KeyedMutex<ServerName>
  bus: Bus.Interface
  elicitation: McpClient.ElicitationHandler
  environment: Environment.Interface
  fork: (effect: Effect.Effect<void, never, never>) => void
  location: Location.Interface
  options?: Options
  root: Scope.Scope
}) {
  const detach = Effect.fnUntraced(function* (name: ServerName, entry: AttachedEntry) {
    const stack = attached.get(name) ?? []
    if (!stack.includes(entry)) return
    const remaining = stack.filter((item) => item !== entry)
    const next = remaining.at(-1)
    if (!next) {
      attached.delete(name)
      yield* Scope.close(entry.scope, Exit.void)
      yield* bus.publish(McpEvent.ToolsChanged, { server: name })
      if (entry.client.skills) yield* bus.publish(SkillsChanged, { server: name })
      return
    }
    // Unlocked reads must never pick a closing connection, so update the stack before closing it.
    attached.set(name, remaining)
    yield* Scope.close(entry.scope, Exit.void)
    // Closing an idle connection changes nothing visible.
    if (stack.at(-1) !== entry) return
    // Idle connections ignore tool list changes, so the one taking over lists its tools again. A short
    // timeout keeps a half-open connection from holding the lock; it then keeps its stored tools.
    const previous = next.tools
    yield* next.client.tools().pipe(
      Effect.timeout(FALLBACK_LIST_TIMEOUT),
      Effect.map((tools) => {
        next.tools = toAttachedTools(name, tools)
      }),
      Effect.ignore,
    )
    // Readers may have seen the stored tools in the meantime, so compare against both.
    if (!isDeepStrictEqual(entry.tools, next.tools) || !isDeepStrictEqual(previous, next.tools))
      yield* bus.publish(McpEvent.ToolsChanged, { server: name })
    const previousSkills = next.skills
    if (next.client.skills)
      yield* next.client.skills.list().pipe(
        Effect.timeout(FALLBACK_LIST_TIMEOUT),
        Effect.map((skills) => {
          next.skills = skills
        }),
        Effect.ignore,
      )
    if (!isDeepStrictEqual(entry.skills, next.skills) || !isDeepStrictEqual(previousSkills, next.skills))
      yield* bus.publish(SkillsChanged, { server: name })
  })

  // The handshake runs interruptibly and outside the lock, so a stalled client never blocks detach or
  // fallback for its name; the lock only guards adding the finished connection to the stack.
  const attach = Effect.fnUntraced(function* (name: ServerName, transport: Transport) {
    const { McpClient } = yield* Effect.promise(() => import("./client.js"))
    const scope = yield* Effect.acquireRelease(Scope.fork(root), (scope) => Scope.close(scope, Exit.void))
    // The client registers its own close only once initialized; closing the scope mid-handshake (caller
    // interruption or Location shutdown) must still close the transport right away.
    yield* Scope.addFinalizer(scope, Effect.promise(() => transport.close()).pipe(Effect.ignore))
    let closed = false
    const result = yield* McpClient.connect({
      server: name,
      target: { type: "attached", transport },
      directory: location.directory,
      elicitation,
      clientInfo: options?.clientInfo,
      skills: true,
    }).pipe(
      Effect.tap((connection) =>
        Effect.sync(() =>
          connection.onClose(() => {
            closed = true
          }),
        ),
      ),
      Effect.flatMap((connection) =>
        Effect.gen(function* () {
          const tools = yield* connection.tools()
          const skills: ReadonlyArray<McpClient.Skill> = connection.skills
            ? yield* connection.skills.list().pipe(
                // A failed list keeps the client attached without skills, matching configured connections.
                Effect.catch((error) =>
                  Effect.logWarning("mcp skills list failed", { server: name, error: error.message }).pipe(
                    Effect.as([]),
                  ),
                ),
              )
            : []
          return { connection, tools, skills }
        }),
      ),
      Effect.provideService(Environment.Service, environment),
      Scope.provide(scope),
      Effect.onError(() => Scope.close(scope, Exit.void)),
      Effect.mapError((error) =>
        error instanceof McpClient.ConnectError
          ? error
          : new McpClient.ConnectError({ server: name, message: error.message }),
      ),
    )
    const register = Effect.gen(function* () {
      if (closed) {
        yield* Scope.close(scope, Exit.void)
        return yield* new McpClient.ConnectError({ server: name, message: "Connection closed" })
      }
      const previous = attached.get(name)?.at(-1)
      const entry: AttachedEntry = {
        scope,
        client: result.connection,
        tools: toAttachedTools(name, result.tools),
        skills: result.skills,
      }
      attached.set(name, [...(attached.get(name) ?? []), entry])
      const locked = <E>(effect: Effect.Effect<void, E>) =>
        fork(effect.pipe(attachedLocks.withLock(name), Effect.ignore))
      result.connection.onClose(() => locked(detach(name, entry)))
      // Bounded like fallback so a connection that stalls after announcing a change cannot hold the lock.
      const refresh = result.connection.tools().pipe(
        Effect.timeout(FALLBACK_LIST_TIMEOUT),
        Effect.map((tools) => {
          entry.tools = toAttachedTools(name, tools)
        }),
        Effect.andThen(bus.publish(McpEvent.ToolsChanged, { server: name })),
      )
      result.connection.onToolsChanged(() =>
        locked(Effect.suspend(() => (attached.get(name)?.at(-1) === entry ? refresh : Effect.void))),
      )
      const skills = result.connection.skills
      if (skills) {
        const refreshSkills = skills.list().pipe(
          Effect.timeout(FALLBACK_LIST_TIMEOUT),
          Effect.flatMap((listed) => {
            if (isDeepStrictEqual(entry.skills, listed)) return Effect.void
            entry.skills = listed
            return bus.publish(SkillsChanged, { server: name })
          }),
          Effect.catch((error) => Effect.logWarning("mcp skills list failed", { server: name, error: error.message })),
        )
        // MCP Skills announces a changed skill list as a resource list change.
        result.connection.onResourcesChanged(() =>
          locked(Effect.suspend(() => (attached.get(name)?.at(-1) === entry ? refreshSkills : Effect.void))),
        )
      }
      yield* Effect.logInfo("mcp client attached", { server: name, tools: entry.tools.length })
      yield* bus.publish(McpEvent.ToolsChanged, { server: name })
      if (!isDeepStrictEqual(previous?.skills ?? [], entry.skills)) yield* bus.publish(SkillsChanged, { server: name })
      return entry
    })
    yield* Effect.acquireRelease(register.pipe(attachedLocks.withLock(name)), (entry) =>
      detach(name, entry).pipe(attachedLocks.withLock(name)),
    )
  })

  return { attach }
}

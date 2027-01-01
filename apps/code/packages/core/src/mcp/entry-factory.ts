import type { Mcp } from "@mdevs/mai-schema/mcp"
import { McpEvent } from "@mdevs/mai-schema/mcp-event"
import { Clock, Effect, Latch, Result, type Scope } from "effect"
import type { Bus } from "../bus.js"
import type { Credential } from "../credential.js"
import type { KeyedMutex } from "../effect/keyed-mutex.js"
import type { Environment } from "../environment/index.js"
import type { KV } from "../kv.js"
import type { Location } from "../location.js"
import { McpConnection } from "./connection.js"
import type { McpClient } from "./client.js"
import { McpLifecycle } from "./lifecycle.js"
import { McpPool } from "./pool.js"
import { McpResilience } from "./resilience.js"
import { McpTarget } from "./target.js"
import { advance, identityOf, remoteTarget } from "./helpers.js"
import { type Options, type ServerEntry, type ServerName, changes } from "./types.js"

export function createEntryFactory({
  apps,
  bus,
  callbacks,
  connectProvider,
  drop,
  elicitation,
  environment,
  fail,
  fetch,
  fork,
  kv,
  location,
  locks,
  options,
  pool,
  resolveCwd,
  retainedChanged,
  save,
  savedKeys,
  selectCredential,
  servers,
  snapshotOf,
}: {
  apps: boolean
  bus: Bus.Interface
  callbacks: (effect: Effect.Effect<void, never, never>) => void
  connectProvider: (
    name: ServerName,
    entry: ServerEntry,
    credential: Credential.Info | undefined,
  ) => Effect.Effect<McpConnection.Input["authProvider"] extends Effect.Effect<infer A, infer _E, infer _R> ? A : never>
  drop: (
    name: ServerName,
    entry: ServerEntry,
    failure: McpConnection.Failure,
    snapshot?: McpConnection.Snapshot,
  ) => Effect.Effect<void>
  elicitation: McpClient.ElicitationHandler
  environment: Environment.Interface
  fail: (
    failure: McpConnection.Failure,
    retained?: McpResilience.Retained,
    retry?: McpResilience.Retry,
  ) => McpLifecycle.Transition
  fetch: typeof globalThis.fetch
  fork: (effect: Effect.Effect<void, never, never>) => void
  kv: KV.Interface
  location: Location.Interface
  locks: KeyedMutex.KeyedMutex<ServerName>
  options?: Options
  pool: McpPool.Interface
  resolveCwd: (directory: string, cwd: string | undefined) => Promise<string>
  retainedChanged: (name: ServerName) => Effect.Effect<void>
  save: (entry: ServerEntry) => Effect.Effect<void>
  savedKeys: (entry: ServerEntry, credentialID?: string) => Effect.Effect<string[]>
  selectCredential: (
    name: ServerName,
    entry: ServerEntry,
    clear?: boolean,
  ) => Effect.Effect<Credential.Info | undefined>
  servers: Scope.Scope
  snapshotOf: (entry: ServerEntry, snapshot?: McpConnection.Snapshot) => McpResilience.Retained | undefined
}) {
  return (name: ServerName, config: Mcp.ServerConfig, started: number): ServerEntry => {
    const identity = identityOf(config)
    // Remote servers share unless they opt out. Local servers run on this Location's execution plane, so
    // only Locations on the host share them, and only when they opt in. A server that uses an identity is never
    // shared: the same identity name can stand for another account elsewhere.
    const pooled =
      identity === undefined &&
      config.protocol !== "legacy" &&
      (config.type === "remote" ? config.pool !== false : config.pool === true && environment.local === true)
    const base: Omit<McpConnection.Input, "endpointLoads" | "shared" | "spec"> = {
      authProvider: Effect.suspend(() =>
        selectCredential(name, entry).pipe(Effect.flatMap((credential) => connectProvider(name, entry, credential))),
      ),
      elicitation,
      environment,
      fetch,
      scope: servers,
      lock: locks.withLock(name),
      callbacks,
      fork,
      events: {
        connecting: Effect.gen(function* () {
          // A server still pending from creation keeps the window that started with its entry. Announce the
          // handshake so connect() and credential reconnects don't show a stale disabled/failed status for the
          // duration of the connection attempt.
          advance(entry, {
            _tag: "Connecting",
            started: yield* Clock.currentTimeMillis,
            settled: Latch.makeUnsafe(),
          })
          yield* bus.publish(McpEvent.StatusChanged, { server: name })
        }),
        connected: Effect.gen(function* () {
          // Only skills the connection has yet to list still show the retained ones, until it lists them.
          const kept = McpLifecycle.retained(entry.phase)
          entry.connected = true
          advance(entry, {
            _tag: "Reset",
            retained: kept && !entry.connection.skills ? { tools: [], skills: kept.skills } : undefined,
          })
          yield* save(entry)
          yield* Effect.logInfo("mcp connected", { server: name, tools: entry.connection.tools?.length })
          // Announce every list a consumer may read, since each reads them only on these events. A
          // connection another Location already holds has loaded its prompts, and no later change
          // would tell this one; prompts still loading read empty now and announce themselves later.
          for (const kind of McpConnection.KINDS) yield* bus.publish(changes[kind], { server: name })
          yield* bus.publish(McpEvent.StatusChanged, { server: name })
        }),
        failed: (failure, refusal) =>
          Effect.gen(function* () {
            const previous = McpLifecycle.retry(entry.phase)
            const now = yield* Clock.currentTimeMillis
            // A server that isn't there (a local command that doesn't exist, a URL that answers 404 or 410) is
            // gone: it isn't retried, and its saved tools go with it. Once a remote server has connected, a 404 is
            // a restart: the new instance doesn't know the session, so it is retried and keeps its tools. A first
            // start that a remote server answered and refused would fail the same way again, as would one that
            // needs auth or has an invalid config; a local process that exited, or a server that couldn't be reached
            // for now, may come back.
            const gone = refusal === "missing" && !(entry.connected && remoteTarget(entry))
            const kept = gone ? undefined : McpLifecycle.retained(entry.phase)
            const nextRetry = gone
              ? undefined
              : kept
                ? McpResilience.nextRetry(previous, now)
                : failure.status === "failed" &&
                    Result.isSuccess(entry.target) &&
                    !(refusal === "answered" && entry.target.success.type === "remote")
                  ? McpResilience.nextColdStartRetry(previous, now)
                  : undefined
            if (gone)
              yield* Effect.forEach(yield* savedKeys(entry, entry.credentialID ?? undefined), kv.remove, {
                discard: true,
              })
            const toolsChanged = advance(entry, fail(failure, kept, nextRetry))
            if (kept) yield* Effect.logWarning("mcp reconnect failed", { server: name, error: failure.error })
            else yield* Effect.logWarning("mcp connect failed", { server: name, status: failure })
            if (toolsChanged) yield* retainedChanged(name)
            yield* bus.publish(McpEvent.StatusChanged, { server: name })
          }),
        // An attempt interrupted before it reported an outcome stays pending, but no longer holds anyone up.
        settled: Effect.suspend(() => {
          advance(entry, { _tag: "Settled" })
          return entry.startup.open
        }),
        closed: (failure, snapshot) => drop(name, entry, failure, snapshot),
        // The connection performs the recovery itself, which is important when a pool owns that connection.
        expired: Effect.gen(function* () {
          advance(entry, {
            _tag: "Failed",
            error: "MCP session expired",
            retained: snapshotOf(entry),
            retry: { failures: 0, retryAt: 0 },
          })
          yield* bus.publish(McpEvent.StatusChanged, { server: name })
        }),
        changed: (kind) =>
          Effect.gen(function* () {
            if (kind === "skills" && entry.connection.skills && McpLifecycle.retained(entry.phase))
              advance(entry, { _tag: "Retain" })
            if (kind === "tools" || kind === "skills") yield* save(entry)
            yield* bus.publish(changes[kind], { server: name })
          }),
      },
    }
    const connection = (spec: McpConnection.Spec) =>
      pooled
        ? pool.connection({
            ...base,
            spec,
            select: Effect.gen(function* () {
              if (spec.target.type === "remote") {
                const credential = yield* selectCredential(name, entry)
                return {
                  key: McpPool.key({ ...spec, config: spec.target.config, credential: credential?.id }),
                  authProvider: connectProvider(name, entry, credential),
                }
              }
              // Resolved exactly as the spawn resolves it, `~` included, so the key matches where the server runs.
              const configuredCwd = spec.target.config.cwd
              const cwd = yield* Effect.promise(() => resolveCwd(spec.directory, configuredCwd))
              return {
                key: McpPool.key({
                  ...spec,
                  config: spec.target.config,
                  cwd,
                }),
                authProvider: base.authProvider,
              }
            }),
          })
        : McpConnection.make({ ...base, spec, endpointLoads: pool.endpointLoads })
    const target = McpTarget.parse(name, config)
    const entry: ServerEntry = {
      config,
      target,
      identity,
      phase: { _tag: "Starting", started, settled: Latch.makeUnsafe() },
      startup: Latch.makeUnsafe(),
      connection: Result.isFailure(target)
        ? McpConnection.invalid(base.events, target.failure)
        : connection({
            name,
            target: target.success,
            directory: location.directory,
            clientInfo: options?.clientInfo,
            skills: true,
            apps,
          }),
    }
    return entry
  }
}

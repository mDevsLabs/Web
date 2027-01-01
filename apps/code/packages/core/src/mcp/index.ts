export * as Mcp from "./index.js"

import type { Mcp } from "@mdevs/mai-schema/mcp"
import { McpEvent } from "@mdevs/mai-schema/mcp-event"
import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { Clock, Effect, Exit, Fiber, FiberSet, Layer, Option, Schedule, Scope, Semaphore, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { httpFetch } from "@mdevs/mai-util/effect/app-node-platform"
import { isRecord } from "@mdevs/mai-util/record"
import { Bus } from "../bus.js"
import { Credential } from "../credential.js"
import { KeyedMutex } from "../effect/keyed-mutex.js"
import { Environment } from "../environment/index.js"
import { Flag } from "../flag.js"
import { Form } from "../form.js"
import { Identity } from "../identity.js"
import { Integration } from "../integration.js"
import { KV } from "../kv.js"
import { Location } from "../location.js"
import { State } from "../state.js"
import { createAttachedManager } from "./attach.js"
import type { McpClient } from "./client.js"
import type { McpConnection } from "./connection.js"
import { createElicitationHandler } from "./elicitation.js"
import { createEntryFactory } from "./entry-factory.js"
import { McpError } from "./errors.js"
import { createSubscriptionManager } from "./subscriptions.js"
import {
  advance,
  cloneConfig,
  credentialsOf,
  followEvents,
  mergeCatalogs,
  remoteTarget,
  status,
  toCatalog,
} from "./helpers.js"
import { McpLifecycle } from "./lifecycle.js"
import { McpPool } from "./pool.js"
import { McpResilience } from "./resilience.js"
import {
  AppCallResult,
  type AttachedEntry,
  type Data,
  type Editor,
  type EventPosition,
  type EventUpdate,
  EventsUnavailableError,
  type Interface,
  NotFoundError,
  Options,
  type Prompt,
  type PromptResult,
  PromptsChanged,
  Resource,
  ResourceCatalog,
  ResourceContent,
  ResourceTemplate,
  type ServerEntry,
  type ServerInfo,
  type ServerInstructions,
  ServerName,
  Service,
  type Skill,
  SkillsChanged,
  STARTUP_GRACE_MS,
  Status,
  type Subscription,
  type Tool,
  ToolCallError,
  type ToolResult,
  type ToolResultContent,
} from "./types.js"

export {
  AppCallResult,
  EventsUnavailableError,
  NotFoundError,
  Options,
  PromptsChanged,
  Resource,
  ResourceCatalog,
  ResourceContent,
  ResourceTemplate,
  ServerName,
  Service,
  SkillsChanged,
  Status,
  ToolCallError,
  followEvents,
  type Editor,
  type EventPosition,
  type EventUpdate,
  type Interface,
  type Prompt,
  type PromptResult,
  type ServerInfo,
  type ServerInstructions,
  type Skill,
  type Subscription,
  type Tool,
  type ToolResult,
  type ToolResultContent,
}

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const location = yield* Location.Service
      const reopenSchedule =
        options?.reopen === undefined
          ? undefined
          : Schedule.min([Schedule.exponential(options.reopen), Schedule.spaced("30 seconds")]).pipe(Schedule.jittered)
      const environment = yield* Environment.Service
      const apps = yield* Flag.enabled("mcp_apps")
      const bus = yield* Bus.Service
      const forms = yield* Form.Service
      const integration = yield* Integration.Service
      const credentials = yield* Credential.Service
      const identities = yield* Identity.Service
      const fetch = yield* FetchHttpClient.Fetch
      const pool = yield* McpPool.Service
      const kv = yield* KV.Service
      const root = yield* Effect.scope
      const fork = yield* FiberSet.makeRuntime<never, void, never>()
      // Server scopes close in parallel on shutdown, so one slow server's stop grace does not delay
      // the rest past a service restart's kill deadline and leave them orphaned.
      const servers = yield* Scope.fork(root, "parallel")
      // Connection callbacks run here. Created after `servers`, so the layer scope closes this set first
      // (finalizers run in reverse): in-flight callbacks are interrupted and later ones never start, so
      // connections closing with the Location publish nothing. Clients re-fetch on MCP events, which
      // would boot the Location straight back up.
      const callbacks = yield* FiberSet.makeRuntime<never, void, never>()
      fork(pool.maintenance)

      const entries = new Map<ServerName, ServerEntry>()
      const attached = new Map<ServerName, AttachedEntry[]>()
      // Serializes lifecycle operations per server. Anything taking this lock from a connection
      // callback must stay forked: lifecycle operations close scopes while holding it, firing onClose.
      const locks = KeyedMutex.makeUnsafe<ServerName>()
      // Runs a requested lifecycle operation to the end even if its caller is interrupted, such as by a
      // client dropping the HTTP request. Stopped halfway, a server stays "pending" after a cancelled
      // connect, or "connected" with no connection after a cancelled disconnect. Location shutdown
      // still interrupts it.
      const transition = <E>(effect: Effect.Effect<void, E>) =>
        Effect.forkIn(effect, root, { startImmediately: true }).pipe(Effect.flatMap(Fiber.join))
      // Attached connections lock separately so a configured server of the same name never contends.
      const attachedLocks = KeyedMutex.makeUnsafe<ServerName>()
      // Legacy era only: pending URL-mode elicitation forms, settled by notifications/elicitation/complete.
      const urlElicitations = new Map<string, Form.ID>()

      const follow: Interface["follow"] = (server, input) => {
        const name = ServerName.make(server)
        return Stream.unwrap(
          requireServer(name).pipe(
            Effect.as(
              followEvents(
                name,
                input,
                Effect.gen(function* () {
                  const entry = entries.get(name)
                  if (!entry || McpLifecycle.disabled(entry.phase))
                    return yield* new EventsUnavailableError({
                      server: name,
                      message: "The MCP server was removed or disabled.",
                    })
                  yield* ensureReady(name, entry)
                  const client = entry.connection.client
                  if (!client) return yield* Effect.fail(new Error(`MCP server ${name} is not connected`))
                  const events = client.events
                  if (!events)
                    return yield* new EventsUnavailableError({
                      server: name,
                      message: "The MCP server offers no events.",
                    })
                  return events
                }),
                // Wake waiting subscriptions as soon as the server connects instead of sleeping out the backoff timer.
                bus.subscribe(McpEvent.StatusChanged).pipe(
                  Stream.filter(
                    (event) => event.data.server === name && entries.get(name)?.connection.client !== undefined,
                  ),
                  Stream.runHead,
                  Effect.asVoid,
                ),
                reopenSchedule,
              ),
            ),
          ),
        )
      }

      // Experimental MCP Events subscriptions, by ID. Each follows its event type while this service lives.
      const subscriptionManager = yield* createSubscriptionManager({
        bus,
        follow,
        requireServer: (name) => requireServer(name),
      })

      // Register every remote server as an OAuth integration so credentials live in the global store
      // rather than in committed config. Servers that connect anonymously simply never use the method.
      const register = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        const identity = entry.identity ? yield* identities.get(entry.identity) : undefined
        entry.definition = identity
        const target = remoteTarget(entry)
        if (!target) return
        // A server that uses an identity signs in only through it: an `oidc` identity's shared sign-in, or none for a
        // command identity, which needs no sign-in.
        if (entry.identity && identity?.type !== "oidc") return
        if (!entry.identity && target.config.oauth === false) return
        // Key identity on name + url, not url alone: two configs for the same url under different names are
        // distinct logical servers that may hold different accounts, so they must not share a credential row.
        const suffix =
          "mcp_" +
          createHash("sha1")
            .update(name + "\u0000" + target.config.url)
            .digest("hex")
            .slice(0, 16)
        const integrationID = Integration.ID.make(suffix)
        entry.integrationID = integrationID
        const methodID = Integration.MethodID.make(suffix)
        // Each registration gets its own child scope so disposal detaches it from the root scope
        // entirely; registering directly on root would accumulate a dead finalizer per replaced or
        // removed server for the lifetime of the layer.
        const scope = yield* Scope.fork(root)
        entry.registration = { dispose: Scope.close(scope, Exit.void) }
        yield* integration
          .transform((editor) => {
            editor.update(integrationID, (ref) => {
              ref.name = name
              ref.metadata = { source: "mcp" }
            })
            editor.method.update(
              entry.identity && identity?.type === "oidc"
                ? Identity.signIn({ integrationID, id: entry.identity, identity, fetch })
                : {
                    integrationID,
                    method: { id: methodID, type: "oauth", label: name },
                    authorize: () =>
                      Effect.gen(function* () {
                        const { McpOAuth } = yield* Effect.promise(() => import("./oauth.js"))
                        return yield* McpOAuth.authorize({ name, target, integrationID, methodID }).pipe(
                          Effect.provideService(Credential.Service, credentials),
                          Effect.provideService(FetchHttpClient.Fetch, fetch),
                        )
                      }),
                  },
            )
          })
          .pipe(Scope.provide(scope))
      })
      // Retained tools and skills appear and vanish together.
      const retainedChanged = (name: ServerName) =>
        bus
          .publish(McpEvent.ToolsChanged, { server: name })
          .pipe(Effect.andThen(bus.publish(SkillsChanged, { server: name })))

      const requireServer = Effect.fnUntraced(function* (name: ServerName) {
        const entry = entries.get(name)
        if (!entry) return yield* new NotFoundError({ server: name })
        return entry
      })
      const ensureReady = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        if (McpLifecycle.retry(entry.phase)) yield* transition(revive(entry).pipe(locks.withLock(name)))
        else if (McpLifecycle.needsAuth(entry.phase))
          yield* transition(reauthenticate(name, entry).pipe(locks.withLock(name)))
      })

      const connected = Effect.fnUntraced(function* (name: ServerName) {
        const entry = yield* requireServer(name)
        yield* entry.startup.await
        yield* ensureReady(name, entry)
        return { entry, client: entry.connection.client }
      })

      // The credential one start connects with: the integration's latest, or none. Read it once per start and
      // pass the result along, so anything keyed on it and the provider it builds agree on the account. If another
      // process switched accounts, drop the previous account's retained tools at the source.
      const selectCredential = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry, clear = true) {
        const owner = credentialsOf(entry)
        if (entry.config.type !== "remote" || !owner) return undefined
        const rows = yield* credentials.list(owner)
        const credential = rows.at(-1)
        const selected = credential?.id ?? null
        const previous = entry.credentialID
        entry.credentialID = selected
        if (clear && previous !== undefined && selected !== previous && advance(entry, { _tag: "Retain" }))
          yield* retainedChanged(name)
        return credential
      })

      const connectProvider = Effect.fnUntraced(function* (
        name: ServerName,
        entry: ServerEntry,
        credential: Credential.Info | undefined,
      ) {
        const target = remoteTarget(entry)
        if (!target || (!entry.integrationID && !entry.identity)) return undefined
        const { McpOAuth } = yield* Effect.promise(() => import("./oauth.js"))
        if (entry.identity)
          return yield* McpOAuth.identityProvider({ server: name, identity: entry.identity, identities })
        return yield* McpOAuth.connectProvider({ server: name, target, credential }).pipe(
          Effect.provideService(Credential.Service, credentials),
          Effect.provideService(FetchHttpClient.Fetch, fetch),
        )
      })

      // Reconnect only when a request needs the server. The caller holds the server lock, so concurrent requests
      // share one attempt; a failed attempt leaves its backoff in place for the others to observe.
      const revive = Effect.fnUntraced(function* (entry: ServerEntry) {
        const scheduled = McpLifecycle.retry(entry.phase)
        if (!scheduled || entry.connection.client) return
        if ((yield* Clock.currentTimeMillis) < scheduled.retryAt) return
        yield* entry.connection.start
      })

      // Credential events reach only this process, so a server waiting for sign-in also checks for an account another
      // process selected. Runs under the server lock.
      const reauthenticate = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        if (entries.get(name) !== entry || !McpLifecycle.needsAuth(entry.phase)) return
        const previous = entry.credentialID
        if (((yield* selectCredential(name, entry))?.id ?? null) === previous) return
        yield* switchCredential(name, entry)
      })

      const resolveCwd = async (directory: string, cwd: string | undefined) => {
        if (!cwd) return directory
        const { McpStdio } = await import("./stdio.js")
        return McpStdio.resolveCwd(directory, cwd)
      }

      const savedKeys = Effect.fnUntraced(function* (entry: ServerEntry, credentialID?: string) {
        const key = (cwd?: string) =>
          McpResilience.savedKey({
            workspaceID: location.workspaceID,
            config: entry.config,
            credential: credentialID,
            cwd,
          })
        if (entry.config.type !== "local") return [key()]
        const configuredCwd = entry.config.cwd
        const cwd = yield* Effect.promise(() => resolveCwd(location.directory, configuredCwd))
        return [key(cwd), key()]
      })

      // A server that uses an identity keeps no listing across restarts: another account (or none) could load it.
      const readSaved = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        if (entry.config.disabled || entry.identity) return undefined
        const credential = yield* selectCredential(name, entry, false)
        for (const key of yield* savedKeys(entry, credential?.id)) {
          const saved = Option.getOrUndefined(McpResilience.decodeSaved(yield* kv.get(key)))
          if (!saved) continue
          // Saved skills are checked with the SDK's skill schema, so the SDK loads only when there are some to use.
          if (saved.skills.length === 0) return { tools: saved.tools, instructions: saved.instructions, skills: [] }
          const { McpClient } = yield* Effect.promise(() => import("./client.js"))
          return { tools: saved.tools, instructions: saved.instructions, skills: McpClient.decodeSkills(saved.skills) }
        }
        return undefined
      })

      const load = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        const saved = yield* readSaved(name, entry)
        if (saved && advance(entry, { _tag: "Retain", retained: saved })) yield* retainedChanged(name)
      })

      // Capture the listing and its credential identity before writing, so a later reconnect cannot save one
      // connection's tools under another connection's key.
      const save = Effect.fnUntraced(function* (entry: ServerEntry) {
        const tools = entry.connection.tools
        if (!tools || entry.identity) return
        const value = McpResilience.encodeSaved({
          updated: yield* Clock.currentTimeMillis,
          tools,
          instructions: entry.connection.client?.instructions,
          skills: entry.connection.skills ?? McpLifecycle.retained(entry.phase)?.skills ?? [],
        })
        const keys = yield* savedKeys(entry, entry.credentialID ?? undefined)
        // Connection callbacks are ordered. Awaiting both writes keeps a later skills/tools change from overtaking them.
        yield* Effect.forEach(keys, (key) => kv.set(key, value), { discard: true })
      })

      // Captures the last listed tools, instructions and skills for retention across a drop or restart.
      // A shared connection may already have emptied its catalogs, so fall back to the last tagged list too.
      const snapshotOf = (
        entry: ServerEntry,
        snapshot?: McpConnection.Snapshot,
      ): McpResilience.Retained | undefined => {
        const kept = McpLifecycle.retained(entry.phase)
        const tools = snapshot ? snapshot.tools : (entry.connection.tools ?? kept?.tools ?? entry.tagged?.source)
        const instructions = snapshot
          ? snapshot.instructions
          : (entry.connection.client?.instructions ?? kept?.instructions)
        const skills = (snapshot ? snapshot.skills : entry.connection.skills) ?? kept?.skills ?? []
        return tools ? { tools, instructions, skills } : undefined
      }

      const fail = (
        failure: McpConnection.Failure,
        retained?: McpResilience.Retained,
        retry?: McpResilience.Retry,
      ): McpLifecycle.Transition =>
        failure.status === "needs_auth"
          ? { _tag: "NeedsAuth", error: failure.error, retained }
          : { _tag: "Failed", error: failure.error, retained, retry }

      const restart = Effect.fnUntraced(function* (entry: ServerEntry) {
        advance(entry, { _tag: "Reset", retained: snapshotOf(entry) })
        yield* entry.connection.stop
        yield* entry.connection.reconnect
      })

      // Runs under the server lock. Another account's tools never carry over, even when the new start ends in
      // needs_auth; swap directly to a listing saved for the new credential (or none) in one step.
      const switchCredential = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        yield* entry.connection.stop
        const previous = McpLifecycle.retained(entry.phase)
        const saved = yield* readSaved(name, entry)
        advance(entry, { _tag: "Reset", retained: saved })
        if (previous !== undefined || saved !== undefined) yield* retainedChanged(name)
        yield* entry.connection.start
      })

      // A connection that ended on its own keeps its last tools unless it needs auth. Only a request may revive it.
      const drop = Effect.fnUntraced(function* (
        name: ServerName,
        entry: ServerEntry,
        failure: McpConnection.Failure,
        snapshot?: McpConnection.Snapshot,
      ) {
        const toolsChanged = advance(entry, fail(failure, snapshotOf(entry, snapshot), { failures: 0, retryAt: 0 }))
        yield* entry.connection.stop
        yield* Effect.logWarning("mcp connection dropped", { server: name, error: failure.error })
        if (toolsChanged) yield* retainedChanged(name)
        yield* bus.publish(McpEvent.StatusChanged, { server: name })
      })

      const elicitation = createElicitationHandler({ forms, location, urlElicitations })
      const makeEntry = createEntryFactory({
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
      })

      // MCP.tools() runs every step and the tool registry compares tools by identity, so tag the
      // connection's list once per listing instead of on every read.
      const serverTools = (name: ServerName, entry: ServerEntry) => {
        const source = entry.connection.tools ?? McpLifecycle.retained(entry.phase)?.tools
        if (!source) return []
        if (entry.tagged?.source !== source)
          entry.tagged = {
            source,
            tools: source.map(
              (tool): Tool => ({
                ...tool,
                server: name,
                codemode: entry.config.codemode,
              }),
            ),
          }
        return entry.tagged.tools
      }

      const disposeServer = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        const toolsChanged = advance(entry, { _tag: "Reset" })
        yield* entry.connection.stop
        if (toolsChanged) yield* retainedChanged(name)
        if (entry.registration) yield* entry.registration.dispose
      })

      // An identity's definition isn't part of the server's config. When it changes, the sign-in the server offers is
      // registered again. A connection reads the identity's token as it goes, so it stays up; only a server waiting for
      // sign-in tries again, as the changed identity may now give it a token.
      const reregister = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        const previous = entry.integrationID
        if (entry.registration) yield* entry.registration.dispose
        entry.registration = undefined
        entry.integrationID = undefined
        yield* register(name, entry)
        if (McpLifecycle.needsAuth(entry.phase)) return yield* restart(entry)
        if (entry.integrationID !== previous) yield* bus.publish(McpEvent.StatusChanged, { server: name })
      })

      const replaceServer = Effect.fnUntraced(function* (name: ServerName, serverConfig: Mcp.ServerConfig) {
        const previous = entries.get(name)
        if (previous) yield* disposeServer(name, previous)
        const entry = makeEntry(name, serverConfig, yield* Clock.currentTimeMillis)
        entries.set(name, entry)
        yield* Effect.gen(function* () {
          yield* register(name, entry)
          yield* load(name, entry)
          if (serverConfig.disabled) {
            advance(entry, { _tag: "Disabled" })
            yield* bus.publish(McpEvent.StatusChanged, { server: name })
            return
          }
          yield* entry.connection.start
        }).pipe(
          // Settle startup even when registration fails or replacement is interrupted, so readers cannot hang.
          Effect.ensuring(
            Effect.suspend(() => {
              advance(entry, { _tag: "Settled" })
              return entry.startup.open
            }),
          ),
        )
      })

      const removeServer = Effect.fnUntraced(function* (name: ServerName, entry: ServerEntry) {
        yield* disposeServer(name, entry)
        // Credentials are keyed by name + URL and intentionally survive removal for a later re-add.
        entries.delete(name)
        yield* bus.publish(McpEvent.StatusChanged, { server: name })
      })

      const { attach } = createAttachedManager({
        attached,
        attachedLocks,
        bus,
        elicitation,
        environment,
        fork,
        location,
        options,
        root,
      })

      let booted = false
      const overrides = new Map<ServerName, Mcp.ServerConfig | false>()
      const reconcileLock = Semaphore.makeUnsafe(1)
      const reconcile = Effect.fnUntraced(function* () {
        const servers = state.get()
        if (!booted) {
          booted = true
          const started = yield* Clock.currentTimeMillis
          for (const [name, server] of servers) {
            entries.set(name, makeEntry(name, server, started))
          }
          yield* Effect.forEach(entries, ([name, entry]) => register(name, entry), { discard: true })
          // Saved tools are available before any connection starts, so the first step need not wait for them.
          yield* Effect.forEach(entries, ([name, entry]) => load(name, entry), {
            concurrency: "unbounded",
            discard: true,
          })

          // Initial connections stay asynchronous so one slow server does not block Location startup.
          for (const [name, entry] of entries) {
            if (entry.config.disabled) {
              advance(entry, { _tag: "Disabled" })
              entry.startup.openUnsafe()
              yield* bus.publish(McpEvent.StatusChanged, { server: name })
              continue
            }
            fork(
              Effect.gen(function* () {
                // connect() or disconnect() may have settled the server while this startup waited to run.
                if (!McpLifecycle.starting(entry.phase)) return yield* entry.startup.open
                yield* entry.connection.start
              }).pipe(locks.withLock(name)),
            )
          }
          return
        }

        for (const [name, entry] of entries) {
          const updated = servers.get(name)
          if (isDeepStrictEqual(entry.config, updated)) {
            if (entry.identity && !isDeepStrictEqual(entry.definition, yield* identities.get(entry.identity)))
              yield* reregister(name, entry).pipe(locks.withLock(name))
            continue
          }
          yield* (updated ? replaceServer(name, updated) : removeServer(name, entry)).pipe(locks.withLock(name))
        }
        for (const [name, updated] of servers) {
          if (!entries.has(name)) yield* replaceServer(name, updated).pipe(locks.withLock(name))
        }
      })

      // Bring a server online (or back to needs_auth) when its integration's credential changes, so an
      // OAuth login takes effect without a restart. Only fires for the integrations we registered.
      // Every server that uses one identity follows its sign-in.
      const reconnect = (integrationID: Integration.ID) =>
        Effect.forEach(
          Array.from(entries).flatMap(([name, entry]) => (credentialsOf(entry) === integrationID ? [name] : [])),
          (name) =>
            Effect.gen(function* () {
              // add() or remove() may have replaced or deleted the entry while we waited for the lock.
              const entry = entries.get(name)
              if (!entry || credentialsOf(entry) !== integrationID) return
              if (McpLifecycle.disabled(entry.phase)) return
              yield* switchCredential(name, entry)
            }).pipe(locks.withLock(name)),
          { discard: true },
        )
      fork(
        bus
          .subscribe(Credential.Event.Switched)
          .pipe(Stream.runForEach((event) => Effect.sync(() => fork(reconnect(event.data.integrationID))))),
      )
      // Runtime `add`/`remove` overrides seed initial state so downstream transforms (codemode defaults,
      // plugin updates, and managed policy denials) still see and govern runtime-added servers. Skipping
      // `editor.set` only for runtime-removed names keeps third-party plugin `set` semantics unchanged
      // while eliminating separate `removed` tombstones from `Data`.
      const state: State.Interface<Data, Editor> = State.create<Data, Editor>({
        name: "mcp",
        initial: () =>
          new Map(
            Array.from(overrides).flatMap(([name, config]) =>
              config === false ? [] : [[name, cloneConfig(config)] as const],
            ),
          ),
        editor: (servers) => ({
          list: () => Array.from(servers),
          get: (server) => servers.get(ServerName.make(server)),
          set: (server, serverConfig) => {
            const name = ServerName.make(server)
            if (overrides.get(name) === false) return
            servers.set(name, cloneConfig(serverConfig))
          },
          update: (server, update) => {
            const current = servers.get(ServerName.make(server))
            if (!current) return
            update(current)
          },
          remove: (server) => servers.delete(ServerName.make(server)),
        }),
        notify: () => State.reconcile(root, fork, () => reconcileLock.withPermit(reconcile())),
      })

      return Service.of({
        transform: state.transform,
        reload: state.reload,
        servers: Effect.fn("MCP.servers")(function* () {
          return Array.from(entries)
            .toSorted(([a], [b]) => a.localeCompare(b))
            .map(
              ([name, entry]): ServerInfo => ({
                name,
                status: status(entry),
                title: entry.connection.client?.title,
                integrationID: entry.integrationID,
              }),
            )
        }),
        add: Effect.fn("MCP.add")(function* (server, config) {
          const name = ServerName.make(server)
          overrides.set(name, config)
          yield* state.reload()
        }),
        connect: Effect.fn("MCP.connect")(function* (server) {
          const name = ServerName.make(server)
          yield* transition(
            Effect.gen(function* () {
              const entry = yield* requireServer(name)
              yield* restart(entry)
            }).pipe(locks.withLock(name)),
          )
        }),
        disconnect: Effect.fn("MCP.disconnect")(function* (server) {
          const name = ServerName.make(server)
          yield* transition(
            Effect.gen(function* () {
              const entry = yield* requireServer(name)
              yield* entry.connection.stop
              const toolsChanged = advance(entry, { _tag: "Disabled" })
              if (toolsChanged) yield* retainedChanged(name)
              yield* bus.publish(McpEvent.StatusChanged, { server: name })
            }).pipe(locks.withLock(name)),
          )
        }),
        remove: Effect.fn("MCP.remove")(function* (server) {
          const name = ServerName.make(server)
          yield* requireServer(name)
          overrides.set(name, false)
          yield* state.reload()
        }),
        attach: Effect.fn("MCP.attach")(function* (client, transport) {
          yield* attach(ServerName.make(client), transport)
        }),
        // Reads report what is connected now; servers still starting contribute once they publish a change.
        tools: Effect.fn("MCP.tools")(function* () {
          const compare = (a: Tool, b: Tool) => a.server.localeCompare(b.server) || a.name.localeCompare(b.name)
          const configured = Array.from(entries).flatMap(([name, entry]) => serverTools(name, entry))
          if (attached.size === 0) return configured.sort(compare)
          const clients = Array.from(attached.values()).flatMap((stack) => stack.at(-1)?.tools ?? [])
          if (clients.length === 0) return configured.sort(compare)
          // Match callTool: an attached client's tool shadows a configured server's tool of the same name.
          const shadowed = new Set(clients.map((tool) => `${tool.server}\0${tool.name}`))
          return [...configured.filter((tool) => !shadowed.has(`${tool.server}\0${tool.name}`)), ...clients].sort(
            compare,
          )
        }),
        awaitStartup: Effect.fn("MCP.awaitStartup")(function* () {
          const now = yield* Clock.currentTimeMillis
          // Servers without retained tools have nothing a call could revive, so a due cold-start retry runs here.
          for (const [name, entry] of entries) {
            const retry = McpLifecycle.retry(entry.phase)
            if (!McpLifecycle.retained(entry.phase) && retry && now >= retry.retryAt)
              fork(revive(entry).pipe(locks.withLock(name)))
          }
          yield* Effect.all(
            Array.from(entries.values()).flatMap((entry) => {
              const attempt = McpLifecycle.starting(entry.phase)
              // Background retries never hold a step; only a first start or a manual reconnect does.
              if (!attempt || attempt.retained || attempt.retry) return []
              const remaining = attempt.started + STARTUP_GRACE_MS - now
              return remaining > 0 ? [attempt.settled.await.pipe(Effect.raceFirst(Effect.sleep(remaining)))] : []
            }),
            { concurrency: "unbounded", discard: true },
          )
        }),
        callTool: Effect.fn("MCP.callTool")(function* (input) {
          const server = ServerName.make(input.server)
          const call = (connection: McpClient.Connection) =>
            connection.callTool({ name: input.name, args: input.args, sessionID: input.sessionID })
          // A lost reply is final: the call had been sent and may have run, so it is not sent again.
          const failed = (owner: string) =>
            Effect.mapError((error: Error) =>
              error instanceof ToolCallError
                ? error
                : new ToolCallError({
                    server,
                    tool: input.name,
                    message:
                      error instanceof McpError.ReplyLostError
                        ? `MCP tool "${input.name}" on ${owner} "${server}" lost its reply before it finished. It may already have run, and mAICLI did not repeat it. Check before calling it again.`
                        : `MCP tool "${input.name}" on ${owner} "${server}" failed: ${error.message}`,
                  }),
            )
          // An attached client owns the tools it lists, even when a configured server shares its name, and
          // owns its name outright when no configured server has it.
          const client = attached.get(server)?.at(-1)
          if (client && (client.tools.some((tool) => tool.name === input.name) || !entries.has(server)))
            return yield* call(client.client).pipe(failed("client"))
          const target = yield* connected(server)
          if (!target.client)
            return yield* new ToolCallError({
              server,
              tool: input.name,
              message: McpLifecycle.unavailable(server, target.entry.phase),
            })
          // A call our own reconnect cut off had been sent and may have run, so it fails here instead of being sent again.
          const once = (connection: McpClient.Connection) =>
            call(connection).pipe(
              Effect.mapError((error) =>
                error instanceof McpError.RequestInterruptedError
                  ? new ToolCallError({
                      server,
                      tool: input.name,
                      message: `MCP tool "${input.name}" on server "${server}" was interrupted when the connection was replaced. It may already have run, and mAICLI did not repeat it. Check before calling it again.`,
                    })
                  : error,
              ),
            )
          return yield* target.entry.connection.recovering(target.client, once).pipe(failed("server"))
        }),
        instructions: Effect.fn("MCP.instructions")(function* () {
          // An attached client's instructions speak for its name, as its tools do; the newest live one serves.
          const clients = Array.from(attached).flatMap(([server, stack]) => {
            const instructions = stack.at(-1)?.client.instructions
            return instructions ? [{ server, instructions }] : []
          })
          const replaced = new Set(clients.map((client) => client.server))
          return Array.from(entries)
            .flatMap(([server, entry]) => {
              const instructions =
                entry.connection.client?.instructions ?? McpLifecycle.retained(entry.phase)?.instructions
              if (!instructions) return []
              return replaced.has(server) ? [] : [{ server, instructions }]
            })
            .concat(clients)
            .toSorted((a, b) => a.server.localeCompare(b.server))
        }),
        prompts: Effect.fn("MCP.prompts")(function* () {
          return Array.from(entries)
            .flatMap(([server, entry]) =>
              (entry.connection.prompts ?? []).map((prompt): Prompt => ({ ...prompt, server })),
            )
            .toSorted((a, b) => a.server.localeCompare(b.server) || a.name.localeCompare(b.name))
        }),
        prompt: Effect.fn("MCP.prompt")(function* (input) {
          const target = yield* connected(ServerName.make(input.server))
          if (!target.client) return undefined
          return yield* target.entry.connection.recovering(target.client, (connection) =>
            connection.prompt({ name: input.name, args: input.args }),
          )
        }),
        resourceCatalog: Effect.fn("MCP.resourceCatalog")(function* () {
          const empty = ResourceCatalog.make({ resources: [], templates: [] })
          const catalogs = yield* Effect.forEach(
            Array.from(entries),
            ([name, entry]) =>
              entry.connection.client
                ? entry.connection.catalog(entry.connection.client).pipe(
                    Effect.map((catalog) => toCatalog(name, catalog)),
                    Effect.orElseSucceed(() => empty),
                  )
                : Effect.succeed(empty),
            { concurrency: "unbounded" },
          )
          return mergeCatalogs(catalogs)
        }),
        resources: Effect.fn("MCP.resources")(function* (input) {
          const name = ServerName.make(input.server)
          const target = yield* connected(name)
          if (!target.client) return ResourceCatalog.make({ resources: [], templates: [] })
          return mergeCatalogs([toCatalog(name, yield* target.entry.connection.catalog(target.client))])
        }),
        readResource: Effect.fn("MCP.readResource")(function* (input) {
          const name = ServerName.make(input.server)
          const target = yield* connected(name)
          if (!target.client) return undefined
          const result = yield* target.entry.connection.recovering(target.client, (connection) =>
            connection.readResource({ uri: input.uri }),
          )
          if (!result) return undefined
          return ResourceContent.make({
            server: name,
            uri: input.uri,
            // MCP Apps keep a view's CSP and permissions in its `_meta`.
            contents: result.contents.map((part) => {
              const meta = isRecord(part._meta) ? { _meta: part._meta } : {}
              return "text" in part
                ? { type: "text", uri: part.uri, text: part.text, mimeType: part.mimeType, ...meta }
                : { type: "blob", uri: part.uri, blob: part.blob, mimeType: part.mimeType, ...meta }
            }),
          })
        }),
        skills: Effect.fn("MCP.skills")(function* () {
          const configured = Array.from(entries).flatMap(([server, entry]) =>
            (entry.connection.skills ?? McpLifecycle.retained(entry.phase)?.skills ?? []).map(
              (skill): Skill => ({ server, entry: skill }),
            ),
          )
          const clients = Array.from(attached).flatMap(([server, stack]) =>
            (stack.at(-1)?.skills ?? []).map((skill): Skill => ({ server, entry: skill })),
          )
          if (clients.length === 0) return configured
          const shadowed = new Set(clients.map((skill) => skill.server))
          return [...configured.filter((skill) => !shadowed.has(skill.server)), ...clients]
        }),
        getSkill: Effect.fn("MCP.getSkill")(function* (input) {
          const name = ServerName.make(input.server)
          const target = yield* connected(name)
          if (!target.client) return yield* Effect.fail(new Error(McpLifecycle.unavailable(name, target.entry.phase)))
          return yield* target.entry.connection.recovering(target.client, (connection) =>
            connection.skills
              ? connection.skills.get(input.uri)
              : Effect.fail(new Error(`MCP server "${name}" does not offer skills`)),
          )
        }),
        readSkill: Effect.fn("MCP.readSkill")(function* (input) {
          const name = ServerName.make(input.server)
          const target = yield* connected(name)
          if (!target.client) return yield* Effect.fail(new Error(McpLifecycle.unavailable(name, target.entry.phase)))
          return yield* target.entry.connection.recovering(target.client, (connection) =>
            connection.skills
              ? connection.skills.read(input.entry, input.ref)
              : Effect.fail(new Error(`MCP server "${name}" does not offer skills`)),
          )
        }),
        events: Effect.fn("MCP.events")(function* (server) {
          return (yield* connected(ServerName.make(server))).client?.events
        }),
        follow,
        subscribe: Effect.fn("MCP.subscribe")(function* (server, input) {
          return yield* subscriptionManager.subscribe(server, input)
        }),
        unsubscribe: Effect.fn("MCP.unsubscribe")(function* (id) {
          return yield* subscriptionManager.unsubscribe(id)
        }),
        subscriptions: Effect.fn("MCP.subscriptions")(function* () {
          return yield* subscriptionManager.subscriptions()
        }),
      })
    }),
  )

export function configured(options?: Options) {
  return makeLocationNode({
    service: Service,
    layer: layer(options),
    deps: [
      Location.node,
      Environment.node,
      Bus.node,
      Form.node,
      Integration.node,
      Credential.node,
      Identity.node,
      Flag.node,
      KV.node,
      httpFetch,
      McpPool.node,
    ],
  })
}

export const node = configured()

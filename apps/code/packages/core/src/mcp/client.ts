export * as McpClient from "./client.js"

import { pathToFileURL } from "node:url"
import {
  type AuthProvider,
  Client,
  InsufficientScopeError,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  UnsupportedProtocolVersionError,
  type CallToolRequestOptions,
  type Transport,
} from "@modelcontextprotocol/client"
import { SKILLS_EXTENSION_ID, SkillsClient, SkillVerificationError } from "@modelcontextprotocol/client/ext/skills"
import { Cause, Clock, Duration, Effect, Exit, Option, Queue, Schedule, Semaphore, Stream, type Types } from "effect"
import type { ConfigMCP } from "@mdevs/mai-schema/config/mcp"
import { Mcp } from "@mdevs/mai-schema/mcp"
import { isRecord } from "@mdevs/mai-util/record"
import { McpStdio } from "./stdio.js"
import { McpTarget } from "./target.js"
import { EventStreamRejectedError, EventStreamTerminatedError, reopen } from "./event-stream.js"
import {
  ConnectError,
  NeedsAuthError,
  ReplyLostError,
  RequestInterruptedError,
  SessionExpiredError,
  SkillMismatchError,
} from "./errors.js"
import {
  ATTACHED_EXECUTION_TIMEOUT,
  ActiveNotification,
  AnyValue,
  DEFAULT_CATALOG_TIMEOUT,
  DEFAULT_EXECUTION_TIMEOUT,
  DEFAULT_STARTUP_TIMEOUT,
  EVENT_LIST_PAGES,
  EVENT_STREAM_REJECTED,
  EVENTS,
  ErrorNotification,
  EventList,
  HEADER_MISMATCH,
  HeartbeatNotification,
  MISSED_HEARTBEATS,
  POLL_INTERVAL_FLOOR_MS,
  PollResult,
  ProbeTimeout,
  REPLAY_LIMIT_MS,
  SUBSCRIPTION_ID,
  TERMINATE_TIMEOUT,
  UNGRANTED_SILENCE,
  decodeEventType,
  EventNotification,
  type Connection,
  type ConnectOptions,
  type ElicitationHandler,
  type EventMessage,
  type EventType,
  type Events,
  type PerRequest,
  type Subscription,
  type Tool,
} from "./client/types.js"
import {
  canonicalize,
  decodeMethodNotFound,
  describe,
  type HeaderParam,
  headerParams,
  isTransient,
  matcher,
  missing,
  negotiated,
  negotiation,
  paramHeaders,
  repeats,
  toCallToolResult,
  withoutView,
} from "./client/helpers.js"
import { toError } from "./errors.js"

export {
  ConnectError,
  EventStreamRejectedError,
  EventStreamTerminatedError,
  NeedsAuthError,
  ReplyLostError,
  RequestInterruptedError,
  SessionExpiredError,
  SkillMismatchError,
}
export {
  EventType,
  ProbeTimeout,
  decodeSkills,
  type Attached,
  type CallToolContent,
  type CallToolResult,
  type Connection,
  type ConnectOptions,
  type ElicitationFormParams,
  type ElicitationHandler,
  type ElicitationParams,
  type ElicitationResult,
  type EventError,
  type EventMessage,
  type Events,
  type GetPromptResult,
  type PerRequest,
  type Prompt,
  type ReadResourceResult,
  type Resource,
  type ResourceTemplate,
  type Skill,
  type SkillFile,
  type Skills,
  type Tool,
} from "./client/types.js"

/**
 * Connects an MCP server; closing the calling scope tears down the transport and any spawned process.
 * A stdio server is spawned through the location's `Environment`, so it runs wherever the location's
 * shell commands run rather than always on the host.
 */
export const connect = Effect.fnUntraced(function* (options: ConnectOptions) {
  const server = options.server
  const target = options.target
  const elicitation = options.elicitation
  // The SDK takes list-changed handlers at construction, but consumers register after connect. On a
  // modern connection the SDK opens the subscriptions/listen stream behind these itself.
  const timeout: (typeof ConfigMCP.Server.Type)["timeout"] =
    target.type === "attached" ? { execution: ATTACHED_EXECUTION_TIMEOUT } : target.config.timeout
  const protocol = target.type === "attached" ? (target.protocol ?? "legacy") : (target.config.protocol ?? "auto")
  // A change announced before its consumer registers (e.g. during the first list) is replayed on registration.
  const missed = new Set<"tools" | "prompts" | "resources">()
  const changed: Record<"tools" | "prompts" | "resources", () => void> = {
    tools: () => missed.add("tools"),
    prompts: () => missed.add("prompts"),
    resources: () => missed.add("resources"),
  }
  const onChanged = (key: keyof typeof changed, callback: () => void) => {
    changed[key] = callback
    if (missed.delete(key)) callback()
  }
  const listChanged = (key: keyof typeof changed) => ({
    autoRefresh: false,
    debounceMs: 0,
    onChanged: () => changed[key](),
  })

  // Requests that bring their own elicitation handler, keyed by the signal each passes to the SDK.
  const callers = new WeakMap<AbortSignal, ElicitationHandler["create"]>()
  const claim = (signal: AbortSignal, input: PerRequest) => {
    if (input.elicitation) callers.set(signal, input.elicitation)
    return signal
  }

  // Open event streams, by the JSON-RPC id of their `events/stream` request. Every message pulses `heard` for the
  // watchdog, which fails the stream once `silence` passes without one.
  type OpenStream = {
    queue: Queue.Queue<EventMessage, Error | Cause.Done>
    heard: Queue.Queue<void>
    silence: Duration.Duration
  }
  const streams = new Map<string, OpenStream>()

  // The SDK fails pending requests with a bare "Connection closed"; the transport error before it says why.
  let lastError: string | undefined
  const explain = (error: unknown) =>
    error instanceof SdkError && error.code === SdkErrorCode.ConnectionClosed && lastError
      ? `${describe(error)}: ${lastError}`
      : describe(error)

  // Two more attempts, 250 ms and 1 s later, while the failure is transient and the deadline has not passed.
  const retrying = <A, E>(what: string, effect: Effect.Effect<A, E>, deadline = Infinity) =>
    Effect.retry(
      effect,
      Schedule.max([Schedule.exponential("250 millis", 4), Schedule.recurs(2)]).pipe(
        Schedule.setInputType<E>(),
        Schedule.while(({ input, now, duration }) =>
          !isTransient(input) || now + Duration.toMillis(duration) >= deadline
            ? Effect.succeed(false)
            : Effect.logWarning(`retrying ${what}`, { server, error: describe(input) }).pipe(Effect.as(true)),
        ),
      ),
    )

  const initialize = Effect.fnUntraced(function* (
    transport: Transport,
    protocol: ConfigMCP.Protocol,
    startup = timeout?.startup ?? DEFAULT_STARTUP_TIMEOUT,
  ) {
    // SDK callbacks run outside any fiber. They must run with this context so events they publish keep
    // the server's Location; clients drop unlocated `form.created` events and elicitations then hang.
    const context = yield* Effect.context()
    const runFork = Effect.runForkWith(context)
    const runPromise = Effect.runPromiseWith(context)
    const client = new Client(options.clientInfo ?? { name: "mai", version: "unknown" }, {
      capabilities: {
        ...(elicitation ? { elicitation: { form: {}, url: {} } } : {}),
        // Legacy era only: roots are deprecated as of 2026-07-28 and modern servers cannot request them.
        // Some legacy servers refuse to run without roots.
        ...(options.roots === false ? {} : { roots: {} }),
        ...(options.events || options.skills || options.apps
          ? {
              extensions: {
                ...(options.events ? { [EVENTS]: {} } : {}),
                ...(options.skills ? { [SKILLS_EXTENSION_ID]: {} } : {}),
                ...(options.apps ? { [Mcp.APP_EXTENSION]: { mimeTypes: [Mcp.APP_MIME] } } : {}),
              },
            }
          : {}),
      },
      versionNegotiation: negotiation(
        protocol,
        Math.min(yield* ProbeTimeout, timeout?.startup ?? DEFAULT_STARTUP_TIMEOUT),
      ),
      listChanged: {
        tools: listChanged("tools"),
        prompts: listChanged("prompts"),
        resources: listChanged("resources"),
      },
    })
    // Background work such as the standalone SSE stream reports failures only here; aborts come from close.
    client.onerror = (error) => {
      if (error.name === "AbortError") return
      if (error.message.startsWith("Received a response for an unknown message ID:")) {
        runFork(Effect.logDebug("unmatched MCP response", { server }))
        return
      }
      lastError = describe(error)
      runFork(Effect.logWarning("mcp transport error", { server, error: lastError }))
    }
    if (options.roots !== false)
      client.setRequestHandler("roots/list", () => ({ roots: [{ uri: pathToFileURL(options.directory).href }] }))
    if (options.events) {
      const opened = (meta: typeof Subscription.Type) => streams.get(String(meta[SUBSCRIPTION_ID]))
      const deliver = (meta: typeof Subscription.Type, message: EventMessage) => {
        const open = opened(meta)
        if (!open) return
        Queue.offerUnsafe(open.heard, undefined)
        Queue.offerUnsafe(open.queue, message)
      }
      client.setNotificationHandler("notifications/events/active", { params: ActiveNotification }, (params) => {
        const { _meta, heartbeatMs, ...active } = params
        // The server's grant is authoritative, and it comes with every `active`.
        const open = opened(_meta)
        if (open) open.silence = Duration.millis(heartbeatMs * MISSED_HEARTBEATS)
        deliver(_meta, { type: "active", ...active })
      })
      client.setNotificationHandler(
        "notifications/events/event",
        { params: EventNotification },
        ({ _meta, ...event }) => deliver(_meta, { type: "event", ...event }),
      )
      client.setNotificationHandler("notifications/events/heartbeat", { params: HeartbeatNotification }, (params) =>
        deliver(params._meta, { type: "heartbeat", cursor: params.cursor }),
      )
      client.setNotificationHandler("notifications/events/error", { params: ErrorNotification }, (params) =>
        deliver(params._meta, { type: "error", error: params.error }),
      )
      client.setNotificationHandler("notifications/events/terminated", { params: ErrorNotification }, (params) => {
        const open = opened(params._meta)
        if (open)
          Queue.failCauseUnsafe(open.queue, Cause.fail(new EventStreamTerminatedError({ server, ...params.error })))
      })
    }
    if (elicitation) {
      // A 2026-07-28 server asks for input in the result of the request that needs it. Our SDK patch puts
      // that request's options on the context (`mcpReq.origin`, see patches/@modelcontextprotocol%2Fclient),
      // so its signal finds the handler it brought. Anything else goes to the connection's handler.
      client.setRequestHandler("elicitation/create", (request, ctx) => {
        const origin = (ctx.mcpReq as { readonly origin?: { readonly options?: { readonly signal?: AbortSignal } } })
          .origin?.options?.signal
        const create = (origin && callers.get(origin)) ?? elicitation.create
        return runPromise(create({ server, params: request.params, signal: ctx.mcpReq.signal }))
      })
      client.setNotificationHandler("notifications/elicitation/complete", (notification) =>
        runPromise(elicitation.complete({ server, elicitationID: notification.params.elicitationId })),
      )
    }

    yield* Effect.tryPromise({
      try: (signal) => client.connect(transport, { timeout: startup, signal }),
      catch: (error) => error,
    }).pipe(Effect.onError(() => Effect.promise(() => transport.close()).pipe(Effect.ignore)))
    return client
  })

  // Legacy era only: the transport holds the Mcp-Session-Id the server minted, and the server answering
  // it with 404, or with the 400 a freshly restarted single-session server emits, means it no longer
  // knows this connection. Modern connections never carry a session id, so a modern 404 for an unknown
  // method is not mistaken for expiry. Other 400s pass through untouched.
  const session: { transport?: StreamableHTTPClientTransport; expired?: () => void; reported: boolean } = {
    reported: false,
  }
  // Closing a connection can still send requests, such as the legacy session's DELETE. They reuse the token last sent
  // instead of asking for one, which could start a refresh: a refresh that shutdown cuts off loses a rotated refresh
  // token the server has already committed.
  const auth = { closing: false, token: undefined as string | undefined }
  const provider = options.authProvider
  const unauthorized = provider?.onUnauthorized?.bind(provider)
  const authProvider: AuthProvider | undefined = provider && {
    token: async () => (auth.closing ? auth.token : (auth.token = await provider.token())),
    // Without onUnauthorized the transport answers a 401 with UnauthorizedError itself.
    ...(unauthorized && {
      onUnauthorized: (context) =>
        auth.closing ? Promise.reject(new UnauthorizedError("the connection is closing")) : unauthorized(context),
    }),
  }
  const failure = (error: unknown) => {
    // A tool call that relists first can fail with the list's already mapped expiry.
    if (error instanceof SessionExpiredError || error instanceof RequestInterruptedError) return error
    // The server refused the credential even after a refresh, or there is none it would take: only a new login helps.
    // A 403 for more scope is left to fail the one request: servers ask for it per tool, and a new login asks for the
    // scope of the first challenge, so ending the connection would only take the server's other tools down with it.
    if (
      error instanceof UnauthorizedError ||
      (error instanceof SdkHttpError && error.code === SdkErrorCode.ClientHttpAuthentication)
    )
      return new NeedsAuthError({ server, message: describe(error) })
    // Our SDK patch fails a request whose response stream ended once nothing is left to resume it from.
    if (error instanceof SdkError && error.code === SdkErrorCode.ResponseStreamEnded)
      return new ReplyLostError({ server })
    // Reconnecting after an expiry closes this client, aborting any other calls still in flight on it.
    if (session.reported && error instanceof SdkError && error.code === SdkErrorCode.ConnectionClosed)
      return new RequestInterruptedError({ server })
    if (!(error instanceof SdkHttpError) || session.transport?.sessionId === undefined) return new Error(explain(error))
    const body = typeof error.data.text === "string" ? error.data.text : ""
    // Some servers answer a method they don't implement with a 404 that carries a JSON-RPC method-not-found error.
    const expired =
      (error.status === 404 && Option.isNone(decodeMethodNotFound(body))) ||
      (error.status === 400 &&
        (body.includes("Bad Request: Server not initialized") || body.includes("No valid session ID provided")))
    if (!expired) return new Error(explain(error))
    if (!session.reported) {
      session.reported = true
      session.expired?.()
    }
    return new SessionExpiredError({ server })
  }

  const exit = yield* Effect.gen(function* () {
    if (target.type === "attached") return yield* initialize(target.transport, protocol)
    if (target.type === "local") {
      const command = target.command
      const spawn = (protocol: ConfigMCP.Protocol) =>
        McpStdio.make({
          server,
          command,
          args: target.args,
          cwd: McpStdio.resolveCwd(options.directory, target.config.cwd),
          environment: {
            ...(command === "mai" ? { BUN_BE_BUN: "1" } : {}),
            ...target.config.environment,
          },
        }).pipe(Effect.flatMap((transport) => initialize(transport, protocol)))
      return yield* spawn(protocol).pipe(
        Effect.catch((error) => {
          // The pool leaves a failed shared handshake to the Location's private connection.
          if (options.roots === false || protocol === "legacy") return Effect.fail(error)
          // A slow server can miss every auto probe. Pin its advertised version for the full startup timeout.
          if (protocol === "auto" && error instanceof UnsupportedProtocolVersionError)
            return spawn(error.supported.includes("2026-07-28") ? "2026-07-28" : "legacy")
          // A server that took the late probe for its handshake (Go SDK) rejects initialize as a duplicate.
          if (protocol === "auto" && error instanceof ProtocolError) return spawn("legacy")
          if (!(error instanceof SdkError)) return Effect.fail(error)
          if (protocol !== "auto")
            return error.code === SdkErrorCode.EraNegotiationFailed ? spawn(protocol) : Effect.fail(error)
          // Some legacy servers exit on the auto probe's unknown request (Python SDK 1.3 does).
          if (error.code === SdkErrorCode.ConnectionClosed || error.code === SdkErrorCode.EraNegotiationFailed)
            return spawn("legacy")
          return Effect.fail(error)
        }),
      )
    }
    const { McpOAuth } = yield* Effect.promise(() => import("./oauth.js"))
    const fetch = yield* McpOAuth.loggedFetch({ server, directory: options.directory })
    const dialed = McpTarget.dialUrl(target.url, target.config.codemode)
    const open = Effect.fnUntraced(function* (url: URL, protocol: ConfigMCP.Protocol, startup?: number) {
      session.transport = new StreamableHTTPClientTransport(url, {
        requestInit: target.config.headers ? { headers: target.config.headers } : undefined,
        authProvider,
        fetch,
      })
      return yield* initialize(session.transport, protocol, startup)
    })
    // Every attempt opens a fresh transport; no retry starts once the startup timeout has passed.
    const deadline = (yield* Clock.currentTimeMillis) + (timeout?.startup ?? DEFAULT_STARTUP_TIMEOUT)
    // Over HTTP the SDK treats an unanswered auto probe as an outage and a 5xx answer as a failed connect, but slow
    // legacy servers may still initialize within what is left of the startup timeout, and many (Spring AI among
    // them) answer the unknown server/discover with a 500.
    const negotiate = (url: URL) =>
      open(url, protocol).pipe(
        Effect.catchIf(
          (error) =>
            protocol === "auto" &&
            error instanceof SdkError &&
            (error.code === SdkErrorCode.RequestTimeout ||
              (error instanceof SdkHttpError && error.code === SdkErrorCode.EraNegotiationFailed)),
          (error) =>
            Clock.currentTimeMillis.pipe(
              Effect.flatMap((now) => (now < deadline ? open(url, "legacy", deadline - now) : Effect.fail(error))),
            ),
        ),
      )

    return yield* retrying(
      "MCP connect",
      negotiate(dialed ?? target.url).pipe(
        Effect.catch((error) => {
          if (!dialed || !(error instanceof SdkHttpError) || (error.status !== 400 && error.status !== 404))
            return Effect.fail(error)
          // Servers that reject unknown query params get one retry at the configured URL.
          return negotiate(target.url)
        }),
      ),
      deadline,
    )
  }).pipe(Effect.exit)
  if (Exit.isSuccess(exit)) {
    const client = exit.value
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        // Close only aborts streams; the legacy session lives on until the server expires it unless
        // terminated explicitly. Terminate first: close aborts the signal the DELETE shares.
        const transport = session.transport
        // Termination failures are logged below; onerror would report them a second time.
        client.onerror = undefined
        // On disconnect the SDK detaches the transport, then calls onclose before rejecting pending requests.
        // Their errors still need the cause, so clear it only when we initiate shutdown.
        if (client.transport !== undefined) lastError = undefined
        if (transport?.sessionId !== undefined && !session.reported)
          yield* Effect.tryPromise({ try: () => transport.terminateSession(), catch: toError }).pipe(
            Effect.timeoutOrElse({
              duration: TERMINATE_TIMEOUT,
              orElse: () => Effect.fail(new Error(`Timed out after ${TERMINATE_TIMEOUT}ms`)),
            }),
            Effect.tapError((error) =>
              Effect.logWarning("failed to terminate MCP session", { server, error: error.message }),
            ),
            Effect.ignore,
          )
        yield* Effect.tryPromise(() => client.close()).pipe(Effect.ignore)
      }),
    )
    const catalog = { timeout: timeout?.catalog ?? DEFAULT_CATALOG_TIMEOUT }
    const listed = new Map<string, Tool>()
    const execution = timeout?.execution ?? DEFAULT_EXECUTION_TIMEOUT
    const request = <A>(what: string, run: (signal: AbortSignal) => Promise<A>) =>
      Effect.tryPromise({ try: run, catch: failure }).pipe(
        Effect.tapError((error) => Effect.logWarning(`failed to ${what}`, { server, error: error.message })),
      )
    // Catalog listings and resource reads are safe to retry after transient failures.
    const read = <A>(what: string, run: (signal: AbortSignal) => Promise<A>, onError = failure) =>
      retrying(what, Effect.tryPromise({ try: run, catch: (error) => error })).pipe(
        Effect.mapError(onError),
        Effect.tapError((error) =>
          Effect.logWarning(`failed to ${what}`, {
            server,
            error: error.cause instanceof SdkError ? describe(error.cause) : error.message,
          }),
        ),
      )
    // The SDK answers a list for an unadvertised capability with a console.debug line plus an empty
    // result, so refreshing a tools-only server prints to stdout on every catalog load. Negotiate
    // first and leave the request unmade; the result is the same empty list without the noise.
    const advertised = (capability: "tools" | "prompts" | "resources") =>
      Boolean(client.getServerCapabilities()?.[capability])
    // Each listed event type with its `x-mcp-header` annotations, mirrored as `Mcp-Param-*` headers on its stream,
    // and checks for its arguments and data. One refresh runs at a time and swaps in a complete map, so a stream never
    // reads a half-built one.
    type Known = {
      readonly type: EventType
      readonly headers: ReadonlyArray<HeaderParam>
      readonly arguments: (value: unknown) => boolean
      readonly data: (value: unknown) => boolean
    }
    let eventTypes = new Map<string, Known>()
    const refresh = yield* Semaphore.make(1)
    const listEvents = Effect.fnUntraced(function* () {
      const events: unknown[] = []
      let cursor: string | undefined
      for (let page = 0; page < EVENT_LIST_PAGES; page++) {
        const result = yield* read("list MCP events", (signal) =>
          client.request({ method: "events/list", params: cursor === undefined ? {} : { cursor } }, EventList, {
            ...catalog,
            signal,
          }),
        )
        events.push(...result.events)
        cursor = result.nextCursor
        if (cursor === undefined) break
      }
      if (cursor !== undefined)
        yield* Effect.logWarning("MCP event list has more pages than read", { server, pages: EVENT_LIST_PAGES })
      const known = new Map<string, Known>()
      for (const raw of events) {
        const decoded = decodeEventType(raw)
        if (Option.isNone(decoded)) {
          yield* Effect.logWarning("skipping malformed MCP event type", {
            server,
            event: isRecord(raw) ? raw.name : undefined,
          })
          continue
        }
        const event = decoded.value
        const params = headerParams(event.inputSchema)
        if (typeof params === "string") {
          yield* Effect.logWarning("skipping MCP event type with an invalid x-mcp-header", {
            server,
            event: event.name,
            reason: params,
          })
          continue
        }
        const args = matcher(event.inputSchema)
        const data = matcher(event.payloadSchema)
        if (!args || !data) {
          yield* Effect.logWarning("skipping MCP event type with a schema that can't be checked", {
            server,
            event: event.name,
          })
          continue
        }
        known.set(event.name, { type: event, headers: params, arguments: args, data })
      }
      eventTypes = known
      return Array.from(known.values(), (entry) => entry.type)
    }, refresh.withPermit)
    const checkEvent: Events["check"] = Effect.fnUntraced(function* (input) {
      if (!eventTypes.has(input.name)) yield* listEvents()
      const known = eventTypes.get(input.name)
      const reject = (code: number, message: string) => new EventStreamRejectedError({ server, code, message })
      if (!known?.type.delivery.some((mode) => mode === "push" || mode === "poll"))
        return yield* reject(-32023, `No push or poll event type ${input.name} on MCP server ${server}`)
      if (!known.arguments(input.arguments ?? {}))
        return yield* reject(-32602, `Arguments for ${input.name} do not match its inputSchema`)
    })
    const pushEvents: Events["stream"] = (input) =>
      Stream.callback<EventMessage, Error>((queue) =>
        Effect.gen(function* () {
          const stream: OpenStream = {
            queue,
            heard: yield* Queue.sliding<void>(1),
            silence: UNGRANTED_SILENCE,
          }
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              for (const [id, open] of streams) if (open === stream) streams.delete(id)
            }),
          )
          // Heartbeats, not a request timeout, tell a quiet stream from a dead one. Each message restarts
          // the deadline, using the grant it may have just changed.
          yield* Effect.suspend(() => Queue.take(stream.heard).pipe(Effect.timeout(stream.silence))).pipe(
            Effect.forever,
            Effect.catch(() =>
              Queue.fail(queue, new Error(`MCP server ${server} stopped sending event stream heartbeats`)),
            ),
            Effect.forkScoped,
          )
          const params =
            typeof input.cursor === "string" && input.maxAgeMs === undefined
              ? { ...input, maxAgeMs: REPLAY_LIMIT_MS }
              : input
          // Interrupting the request cancels the stream; the server closing it resolves the request.
          const request = Effect.tryPromise({
            try: (signal) =>
              client.request({ method: "events/stream", params }, AnyValue, {
                signal,
                headers: paramHeaders(eventTypes.get(input.name)?.headers ?? [], input.arguments),
                timeout: Infinity,
                // Routes the stream's notifications, which can arrive before the request settles.
                onRequestId: (id) => streams.set(String(id), stream),
              }),
            catch: (error) => error,
          })
          // A modern server rejects headers mirrored from a stale or unlisted event type before opening
          // the stream, so relist and retry once with the fresh schema.
          yield* request.pipe(
            Effect.catchIf(
              (error) => error instanceof ProtocolError && error.code === HEADER_MISMATCH,
              () => listEvents().pipe(Effect.andThen(request)),
            ),
            Effect.mapError((error) =>
              error instanceof ProtocolError && EVENT_STREAM_REJECTED.has(error.code)
                ? new EventStreamRejectedError({ server, code: error.code, message: error.message })
                : failure(error),
            ),
            Effect.tapError((error) =>
              Effect.logWarning("failed to stream MCP events", { server, error: error.message }),
            ),
            Effect.matchEffect({
              onFailure: (error) => Queue.fail(queue, error),
              onSuccess: () => Queue.end(queue),
            }),
            Effect.forkScoped,
          )
        }),
      )
    const pollEvents: Events["stream"] = (input) =>
      Stream.callback<EventMessage, Error>((queue) =>
        Effect.gen(function* () {
          let cursor = input.cursor ?? null
          let initial = true
          yield* Effect.gen(function* () {
            while (true) {
              const params = {
                name: input.name,
                arguments: input.arguments,
                cursor,
                ...(initial && typeof input.cursor === "string" ? { maxAgeMs: input.maxAgeMs ?? REPLAY_LIMIT_MS } : {}),
              }
              const request = Effect.tryPromise({
                try: (signal) =>
                  client.request({ method: "events/poll", params }, PollResult, {
                    ...catalog,
                    signal,
                    headers: paramHeaders(eventTypes.get(input.name)?.headers ?? [], input.arguments),
                  }),
                catch: (error) => error,
              })
              const result = yield* request.pipe(
                Effect.catchIf(
                  (error) => error instanceof ProtocolError && error.code === HEADER_MISMATCH,
                  () =>
                    listEvents().pipe(
                      Effect.andThen(() => {
                        const delivery = eventTypes.get(input.name)?.type.delivery ?? []
                        if (delivery.some((mode) => mode === "poll")) return request
                        // follow reopens a cleanly ended stream and selects the newly advertised push delivery.
                        if (delivery.some((mode) => mode === "push")) return Effect.succeed(undefined)
                        return Effect.fail(
                          new EventStreamRejectedError({
                            server,
                            code: -32023,
                            message: `No push or poll event type ${input.name} on MCP server ${server}`,
                          }),
                        )
                      }),
                    ),
                ),
                Effect.mapError((error) =>
                  error instanceof EventStreamRejectedError
                    ? error
                    : error instanceof ProtocolError && EVENT_STREAM_REJECTED.has(error.code)
                      ? new EventStreamRejectedError({ server, code: error.code, message: error.message })
                      : failure(error),
                ),
              )
              if (!result) return yield* Queue.end(queue)
              const messages: EventMessage[] = [
                ...(initial || result.truncated
                  ? [
                      {
                        type: "active" as const,
                        // A batch cursor is safe only after every event before it has been delivered.
                        cursor: result.events.length === 0 ? result.cursor : cursor,
                        truncated: result.truncated,
                      },
                    ]
                  : []),
                ...result.events.map((event, index) => ({
                  type: "event" as const,
                  ...event,
                  cursor: index === result.events.length - 1 ? result.cursor : cursor,
                })),
                // The payload filter can drop the last event, so always finish the batch with its checkpoint.
                { type: "heartbeat", cursor: result.cursor },
              ]
              const progress = result.events.length > 0 || result.cursor !== cursor
              initial = false
              cursor = result.cursor
              yield* Effect.forEach(messages, (message) => Queue.offer(queue, message), { discard: true })
              if (!result.hasMore || !progress) yield* Effect.sleep(Math.max(POLL_INTERVAL_FLOOR_MS, result.nextPollMs))
            }
          }).pipe(
            Effect.tapError((error) =>
              Effect.logWarning("failed to poll MCP events", { server, error: error.message }),
            ),
            Effect.catch((error) => Queue.fail(queue, error)),
            Effect.forkScoped,
          )
        }),
      )
    // MCP Skills (SEP-2640), a beta extension, serves skill files as resources.
    const skills =
      options.skills && advertised("resources") ? new SkillsClient(client, { skipInvalid: true }) : undefined

    // Annotated rather than `satisfies`: the inferred SDK types are cyclic, so declaration emit needs the named type.
    const connection: Connection = {
      modern: client.getProtocolEra() === "modern",
      protocolVersion: client.getNegotiatedProtocolVersion(),
      title: client.getServerVersion()?.title?.trim() || undefined,
      instructions: client.getInstructions()?.trim() || undefined,
      // Events are defined for 2026-07-28 only.
      events:
        options.events && client.getProtocolEra() === "modern" && client.getServerCapabilities()?.extensions?.[EVENTS]
          ? {
              list: listEvents,
              check: checkEvent,
              stream: (input) =>
                Stream.unwrap(
                  checkEvent(input).pipe(
                    Effect.map(() =>
                      eventTypes.get(input.name)?.type.delivery.includes("push")
                        ? pushEvents(input)
                        : pollEvents(input),
                    ),
                    Effect.tapError((error) =>
                      Effect.logWarning("failed to stream MCP events", { server, error: error.message }),
                    ),
                  ),
                ).pipe(
                  Stream.filterEffect((message) =>
                    message.type !== "event" ||
                    (message.name === input.name && eventTypes.get(input.name)?.data(message.data) === true)
                      ? Effect.succeed(true)
                      : Effect.logWarning("dropping an MCP event that doesn't match its event type", {
                          server,
                          event: input.name,
                          eventId: message.eventId,
                        }).pipe(Effect.as(false)),
                  ),
                ),
            }
          : undefined,
      skills: skills?.supported
        ? {
            list: () =>
              read("list MCP skills", (signal) => skills.list({}, { ...catalog, signal })).pipe(
                Effect.tap((result) =>
                  Effect.forEach(
                    result.invalid,
                    (entry) =>
                      Effect.logWarning("skipping invalid MCP skill", { server, uri: entry.uri, reason: entry.reason }),
                    { discard: true },
                  ),
                ),
                Effect.map((result) => result.skills),
              ),
            read: (skill, ref) =>
              Effect.tryPromise({
                try: (signal) => skills.read(skill, ref, { signal, timeout: execution }),
                catch: (error) =>
                  error instanceof SkillVerificationError
                    ? new SkillMismatchError({ uri: error.uri, check: error.reason, message: error.message })
                    : failure(error),
              }).pipe(
                Effect.tapError((error) =>
                  Effect.logWarning("failed to read MCP skill file", { server, error: error.message }),
                ),
              ),
            get: (uri) =>
              request("get MCP skill", (signal) => skills.get(uri, { signal, timeout: execution })).pipe(
                Effect.map((result) => result.skill),
              ),
          }
        : undefined,
      // Tool lists skip the SDK response cache: it re-stringifies every list, and on the first tools/call
      // re-parses it and compiles an output validator for every listed tool. Each call passes its own
      // checked definition instead, so modern Mcp-Param-* header mirroring still sees the input schema.
      // Tools are relisted on connect, list_changed and a stale header declaration; the SDK cache never
      // relisted an expired list before a call either.
      tools: () =>
        advertised("tools")
          ? read("list MCP tools", (signal) =>
              client.listTools(undefined, { ...catalog, cacheMode: "bypass", signal }),
            ).pipe(
              // Our SDK patch leaves the listed tools unchecked, so one malformed tool doesn't fail the
              // whole list; each is checked here and copied, dropping fields of the wrong type.
              Effect.flatMap((result) => {
                const skipped: Array<{ tool: unknown; reason: string }> = []
                const tools = result.tools.flatMap((tool: unknown): Tool[] => {
                  const skip = (reason: string) => {
                    skipped.push({ tool: isRecord(tool) ? tool.name : undefined, reason })
                    return []
                  }
                  if (!isRecord(tool)) return skip("not an object")
                  if (typeof tool.name !== "string" || tool.name === "") return skip("name is not a non-empty string")
                  if (!isRecord(tool.inputSchema)) return skip("inputSchema is not an object")
                  if (tool.inputSchema.type !== undefined && tool.inputSchema.type !== "object")
                    return skip('inputSchema type is not "object"')
                  const canonical = canonicalize(tool.inputSchema) as Record<string, unknown>
                  // Match McpResilience.Saved's key order so switching to live tools preserves the prompt prefix.
                  // Providers reject malformed top-level fields.
                  const { type: _type, properties, required, ...rest } = canonical
                  const schema: Types.Mutable<Tool["inputSchema"]> = { type: "object" }
                  if (isRecord(properties)) schema.properties = properties
                  if (Array.isArray(required) && required.every((key): key is string => typeof key === "string"))
                    schema.required = required
                  return [
                    {
                      name: tool.name,
                      title: typeof tool.title === "string" ? tool.title : undefined,
                      description: typeof tool.description === "string" ? tool.description : undefined,
                      inputSchema: { ...schema, ...rest },
                      outputSchema: isRecord(tool.outputSchema) ? tool.outputSchema : undefined,
                      annotations: isRecord(tool.annotations) ? tool.annotations : undefined,
                      execution: isRecord(tool.execution) ? tool.execution : undefined,
                      _meta: isRecord(tool._meta)
                        ? advertised("resources")
                          ? tool._meta
                          : withoutView(tool._meta)
                        : undefined,
                    },
                  ]
                })
                listed.clear()
                for (const tool of tools) listed.set(tool.name, tool)
                return Effect.forEach(
                  skipped,
                  (entry) => Effect.logWarning("skipping invalid MCP tool", { server, ...entry }),
                  { discard: true },
                ).pipe(Effect.as(tools))
              }),
            )
          : Effect.succeed([]),
      // Prompts are cached by McpConnection and only listed on connect, list_changed, or explicit reconnect,
      // so skip the SDK response cache just like tools.
      prompts: () =>
        advertised("prompts")
          ? read("list MCP prompts", (signal) =>
              client.listPrompts(undefined, { ...catalog, cacheMode: "bypass", signal }),
            ).pipe(Effect.map((r) => r.prompts))
          : Effect.succeed([]),
      resources: (options) =>
        advertised("resources")
          ? read("list MCP resources", (signal) =>
              client.listResources(undefined, {
                ...catalog,
                ...(options?.refresh ? { cacheMode: "refresh" as const } : {}),
                signal,
              }),
            ).pipe(Effect.map((r) => r.resources))
          : Effect.succeed([]),
      resourceTemplates: (options) =>
        advertised("resources")
          ? read("list MCP resource templates", (signal) =>
              client.listResourceTemplates(undefined, {
                ...catalog,
                ...(options?.refresh ? { cacheMode: "refresh" as const } : {}),
                signal,
              }),
            ).pipe(Effect.map((r) => r.resourceTemplates))
          : Effect.succeed([]),
      readResource: (input) => {
        if (!advertised("resources")) return Effect.succeed(undefined)
        return read(
          "read MCP resource",
          (signal) => client.readResource({ uri: input.uri }, { signal: claim(signal, input), timeout: execution }),
          (error) =>
            error instanceof SdkError && error.code === SdkErrorCode.InvalidResult
              ? new Error(
                  "The MCP server returned an invalid response to resources/read. Other tools on this server may still work.",
                  { cause: error },
                )
              : failure(error),
        )
      },
      prompt: (input) =>
        request("get MCP prompt", (signal) =>
          client.getPrompt(
            { name: input.name, arguments: input.args ?? {} },
            { signal: claim(signal, input), timeout: execution },
          ),
        ),
      callTool: (input) => {
        const call = Effect.tryPromise({
          try: (signal) =>
            client.callTool(
              {
                name: input.name,
                arguments: input.args ?? {},
                ...(input.sessionID === undefined ? {} : { _meta: { "app.mai.officiel/sessionID": input.sessionID } }),
              },
              {
                signal: claim(signal, input),
                timeout: execution,
                // Only asks for a progress token: progress on the response stream can keep proxies from closing it.
                // The SDK timeout does not reset on progress; execution is the hard wall.
                onprogress: () => {},
                // Always passed, even for a tool we haven't listed, so the SDK never falls back to listing
                // and caching the raw tools itself. Its types are narrower than what it reads (JSON values,
                // a string `$schema`); ours keep the server's values. Leaving out `outputSchema` skips the
                // SDK's output check: servers return results that miss or break their own schema (Zoom
                // answers a 204 with nothing), and failing the call would report a completed action as failed.
                toolDefinition: {
                  ...(listed.get(input.name) ?? { name: input.name, inputSchema: { type: "object" } }),
                  outputSchema: undefined,
                } as CallToolRequestOptions["toolDefinition"],
              },
            ),
          catch: (error) => error,
        })
        // A modern server rejects headers mirrored from a stale definition before running the tool,
        // so relist and retry once with the fresh definition.
        return call.pipe(
          Effect.catchIf(
            (error) => connection.modern && error instanceof ProtocolError && error.code === HEADER_MISMATCH,
            () => connection.tools().pipe(Effect.andThen(call)),
          ),
          Effect.mapError(failure),
          Effect.tapError((error) => Effect.logWarning("failed to call MCP tool", { server, error: error.message })),
          Effect.map(toCallToolResult),
        )
      },
      onClose: (callback) => {
        client.onclose = () => callback(lastError ? `Connection closed: ${lastError}` : "Connection closed")
      },
      onSessionExpired: (callback) => {
        session.expired = callback
      },
      onToolsChanged: (callback) => onChanged("tools", callback),
      onPromptsChanged: (callback) => onChanged("prompts", callback),
      onResourcesChanged: (callback) => onChanged("resources", callback),
    }
    // On a modern connection list changes arrive on the `subscriptions/listen` stream the SDK opened during connect,
    // which it never reopens. Held for the connection's life like the event list listen below: a listen the server
    // ends or drops, or that failed to open, is reopened after the same backoff, then each list is relisted to catch
    // changes missed while it was closed. A refusal is not retried.
    const kinds = (["tools", "prompts", "resources"] as const).filter(
      (kind) => client.getServerCapabilities()?.[kind]?.listChanged,
    )
    if (connection.modern && kinds.length > 0) {
      const opened = { subscription: client.autoOpenedSubscription }
      yield* Effect.acquireRelease(
        Effect.suspend(() => {
          const subscription = opened.subscription
          opened.subscription = undefined
          if (subscription) return Effect.succeed(subscription)
          return Effect.tryPromise({
            try: (signal) =>
              client.listen(Object.fromEntries(kinds.map((kind) => [`${kind}ListChanged`, true])), {
                timeout: catalog.timeout,
                signal,
              }),
            catch: (error) => error,
          }).pipe(Effect.tap(() => Effect.sync(() => kinds.forEach((kind) => changed[kind]()))))
        }),
        (subscription) => Effect.sync(() => void subscription.close().catch(() => {})),
        { interruptible: true },
      ).pipe(
        Effect.flatMap((subscription) => Effect.promise(() => subscription.closed)),
        Effect.scoped,
        Effect.andThen(Effect.fail(new Error("the server closed the listen stream"))),
        Effect.tapError((error) =>
          Effect.logWarning("MCP list change listener stopped", { server, error: describe(error) }),
        ),
        Effect.retry(
          reopen.pipe(
            Schedule.setInputType<unknown>(),
            Schedule.while(({ input }) => !(input instanceof ProtocolError)),
          ),
        ),
        Effect.ignore,
        Effect.forkScoped,
      )
    }
    // A server whose event types change at runtime says so on a `subscriptions/listen` stream; relisting keeps each
    // type's mirrored headers current. Open streams keep running.
    const settings = client.getServerCapabilities()?.extensions?.[EVENTS]
    if (connection.events && isRecord(settings) && settings.listChanged === true) {
      // One scoped worker relists; changes that arrive while it runs collapse into one more relist.
      const changed = yield* Queue.sliding<void>(1)
      client.setNotificationHandler("notifications/events/list_changed", { params: AnyValue }, () => {
        Queue.offerUnsafe(changed, undefined)
      })
      yield* Queue.take(changed).pipe(Effect.andThen(listEvents()), Effect.ignore, Effect.forever, Effect.forkScoped)
      // The SDK's filter type predates Events; it sends the filter as given.
      const filter: Record<string, boolean> = { eventsListChanged: true }
      // Held for the connection's life: a listen the server ends or drops is reopened after a capped, jittered delay,
      // then relisted to catch changes missed while it was closed. A refusal is not retried. Closing never waits on
      // the server: opening aborts, and the cancellation is sent without waiting.
      yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: (signal) => client.listen(filter, { timeout: catalog.timeout, signal }),
          catch: (error) => error,
        }),
        (subscription) => Effect.sync(() => void subscription.close().catch(() => {})),
        // Opening waits for the server's ack; without this, closing the connection would wait for it too.
        { interruptible: true },
      ).pipe(
        Effect.tap(() => Queue.offer(changed, undefined)),
        Effect.flatMap((subscription) => Effect.promise(() => subscription.closed)),
        Effect.scoped,
        Effect.andThen(Effect.fail(new Error("the server closed the listen stream"))),
        Effect.tapError((error) =>
          Effect.logWarning("MCP event list change listener stopped", { server, error: describe(error) }),
        ),
        Effect.retry(
          reopen.pipe(
            Schedule.setInputType<unknown>(),
            Schedule.while(({ input }) => !(input instanceof ProtocolError)),
          ),
        ),
        Effect.ignore,
        Effect.forkScoped,
      )
    }
    // Registered last so it runs first: every request closing makes, listens included, sees it.
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        auth.closing = true
      }),
    )
    return connection
  }

  const error = Cause.squash(exit.cause)
  const cause = negotiated(error)
  // A server that refuses a token it just saw refreshed needs a new login; connecting again would refresh in a loop.
  if (
    cause instanceof UnauthorizedError ||
    cause instanceof InsufficientScopeError ||
    (cause instanceof SdkHttpError && cause.code === SdkErrorCode.ClientHttpAuthentication)
  )
    return yield* new NeedsAuthError({ server, message: cause.message })
  if (error instanceof UnsupportedProtocolVersionError)
    return yield* new ConnectError({
      server,
      refusal: "answered",
      message: `${error.message}; the server supports ${error.supported.join(", ")}. Set "protocol" for this server to one of those or to "legacy".`,
    })
  return yield* new ConnectError({
    server,
    message: explain(error),
    refusal: missing(cause) ? "missing" : repeats(cause) ? undefined : "answered",
  })
})

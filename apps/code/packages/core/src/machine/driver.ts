import { CrossSpawnSpawner } from "@mdevs/mai-util/cross-spawn-spawner"
import {
  Cause,
  Deferred,
  type Duration,
  Effect,
  PlatformError,
  Queue,
  type Redacted,
  Schema,
  Sink,
  Stream,
} from "effect"
import type { Scope } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import type { ChildProcessHandle } from "effect/process/ChildProcessSpawner"
import { Environment } from "../environment/index.js"
import { Failed, isValidReadRange, NotFound, WrongKind, type DirEntry, type FileInfo } from "../environment/files.js"
import { Frames } from "./frames.js"
import { Mux } from "./mux.js"
import { createBulkOps } from "./driver/bulk.js"
import {
  BULK_THRESHOLD,
  type Call,
  type ConnectOptions,
  type Connection,
  DRAIN_GRACE,
  type Interface,
  InvalidVersion,
  type Link,
  LostReason,
  MAX_STDIN_CHUNK_SIZE,
  NotSent,
  Offline,
  PeerFailed,
  type PeerRequest,
  type Process,
  ProcessLost,
  type ProcessQueues,
  Refusal,
  type RpcReply,
  START_GRACE,
  type Status,
  UPDATE_DEADLINE,
  Unknown,
  UpdateFailed,
  type UpdateOptions,
  UpdateResult,
  UpdateTimeout,
  Watched,
  WatchedSet,
  allowsRefusal,
  atLeast,
  describeRefusal,
  disconnected,
  matchesReply,
  reveal,
  rules,
  utf8,
} from "./driver/types.js"
import { ProcessID, Signal, Version, WORKER_VERSION, type FromWorker, type Hello, type ToWorker } from "./wire.js"

export {
  InvalidVersion,
  LostReason,
  NotSent,
  Offline,
  PeerFailed,
  ProcessLost,
  Refusal,
  Unknown,
  UpdateFailed,
  UpdateResult,
  UpdateTimeout,
  describeRefusal,
  rules,
  type ConnectOptions,
  type Connection,
  type Interface,
  type PeerRequest,
  type Status,
  type UpdateOptions,
}

/** A machine reached through a worker that dials in: its environment, and where the worker's connections arrive. */
export const make = (id: Environment.ID): Interface => {
  // Each change to this state, with the messages it sends, is one synchronous step: nothing else runs and nothing is
  // interrupted half-way through one, so a command is never reported unsent after it was sent. Hence the plain
  // variables and the `Unsafe` calls.
  // Every collection `busy` counts reports its changes, so no change is missed wherever it is made.
  const processes = new Watched<ProcessID, Process>(() => report())
  const draining = new Set<Link>()
  let state: Offline | { readonly _tag: "Connected"; readonly link: Link } = disconnected
  const link = () => (state._tag === "Connected" ? state.link : undefined)
  const report = () => {
    const current = link()
    if (!current?.busy) return
    const busy =
      processes.size > 0 ||
      current.pending.size > 0 ||
      current.links.size > 0 ||
      draining.size > 0 ||
      (current.mux?.openChannels() ?? 0) > 0
    if (current.told === busy) return
    current.told = busy
    current.busy(busy)
  }
  let next = Deferred.makeUnsafe<Link>()
  /** The newest hello, which says what kind of machine this is, kept while it is offline. */
  let reported: Hello | undefined
  let req = 0
  const notSent = () => new NotSent({ machine: id, offline: state._tag === "Connected" ? disconnected : state })
  const online = Effect.suspend(() => {
    const current = link()
    return current ? Effect.succeed(current) : Deferred.await(next)
  })
  const connected = Effect.suspend(() => {
    const current = link()
    return current ? Effect.succeed(current.hello) : Effect.fail(notSent())
  })
  const platform = (method: string) => (cause: Error) =>
    PlatformError.systemError({ _tag: "Unknown", module: "Machine", method, description: cause.message, cause })
  const unsupported = (what: string) =>
    PlatformError.badArgument({ module: "Machine", method: "spawn", description: `${what} not supported on ${id}` })

  // Idempotent, so a replaced or draining connection ending later changes nothing on the active link.
  const lose = (current: Link) => {
    const wasDraining = draining.delete(current)
    if (link() === current) state = disconnected
    Deferred.doneUnsafe(current.detached, Effect.succeed("lost"))
    Deferred.doneUnsafe(current.lost, Effect.void)
    const error = new Unknown({ machine: id })
    current.pending.forEach((entry) => entry.fail(error))
    current.pending.clear()
    current.links.clear()
    if (wasDraining) report()
  }

  const drainLink = (previous: Link) => {
    draining.add(previous)
    previous.mux?.goAway(Mux.ResetCode.Superseded, "link superseded")
    // Detach `previous` from `state` before process reconciliation runs so `processes.delete` never reports `busy` on it.
    if (link() === previous) state = disconnected
    Deferred.doneUnsafe(previous.detached, Effect.succeed("drain"))
  }

  const sendRequest = <A, E = never>(
    current: Link,
    message: (requestID: number) => ToWorker,
    match: (msg: RpcReply) => Effect.Effect<A, E> | undefined,
    stdinProcess?: ProcessID,
  ) => {
    const requestID = ++req
    const reply = Deferred.makeUnsafe<A, E | Unknown>()
    current.pending.set(requestID, {
      stdinProcess,
      deliver: (msg) => {
        const outcome = match(msg)
        if (!outcome) return false
        // Removed here, not when the waiter resumes, so a later frame with the same `req` is not matched again.
        current.pending.delete(requestID)
        Deferred.doneUnsafe(reply, outcome)
        return true
      },
      fail: (error) => Deferred.doneUnsafe(reply, Effect.fail(error)),
    })
    current.send(message(requestID))
    return Deferred.await(reply).pipe(Effect.ensuring(Effect.sync(() => current.pending.delete(requestID))))
  }

  const settleGone = (process: Process, error: Error) => {
    Deferred.doneUnsafe(process.started, Effect.fail(error))
    Deferred.doneUnsafe(process.exited, Effect.fail(error))
    if (process.output) {
      Object.values(process.output).forEach((queue) =>
        Queue.failCauseUnsafe(queue, Cause.fail(platform("output")(error))),
      )
    }
  }

  // The process will not be heard from again: whoever waits on it gets `error`.
  const gone = (processID: ProcessID, process: Process, error: Error) => {
    processes.delete(processID)
    settleGone(process, error)
  }

  // Nothing is served after this: the machine is gone, whatever connection is on its way.
  let closed = false

  // Loses the current connection and any draining links, and with them every process the worker held.
  const disconnect = (error: Error) => {
    const current = link()
    if (current) lose(current)
    for (const old of [...draining]) lose(old)
    for (const [processID, process] of processes) gone(processID, process, error)
  }

  const close = (error: Error) => {
    closed = true
    disconnect(error)
  }

  const connect = (connection: Connection, options?: ConnectOptions) =>
    Effect.suspend(() => {
      if (closed) return Effect.void
      const previous = link()
      const restarted = connection.hello.instance !== reported?.instance
      if (restarted) {
        if (previous) lose(previous)
        for (const old of [...draining]) lose(old)
      }
      if (!restarted && previous)
        (previous.pending.size > 0 || (previous.mux?.openChannels() ?? 0) > 0 ? drainLink : lose)(previous)
      // Links this home ended while the worker was away are not links of this connection: they are left out before
      // anything counts them busy, and closed once the connection is served.
      const ended = new Set(options?.closeLinks ?? [])
      const checkDrained = () => {
        if (draining.has(current) && current.pending.size === 0 && (current.mux?.openChannels() ?? 0) === 0)
          Deferred.doneUnsafe(current.drained, Effect.void)
        report()
      }
      const current: Link = {
        describe: connection.describe,
        busy: connection.busy,
        hello: connection.hello,
        send: connection.send,
        mux: connection.mux,
        closed: options?.linkClosed,
        detached: Deferred.makeUnsafe(),
        drained: Deferred.makeUnsafe(),
        lost: Deferred.makeUnsafe(),
        pending: new Watched(checkDrained),
        links: new WatchedSet(
          report,
          (connection.hello.links ?? []).filter((stale) => !ended.has(stale)),
        ),
      }
      reported = connection.hello
      const listed = new Map(connection.hello.processes.map((entry) => [entry.id, entry]))
      // Nothing here will ever read a process this home does not know, so it is stopped and forgotten. The worker
      // signals at once and the release drops it, so its exit is never reported. A release is safe to repeat.
      for (const entry of connection.hello.processes) {
        if (processes.has(entry.id)) continue
        if (entry.state === "running") current.send({ type: "kill", id: entry.id, signal: "SIGKILL" })
        current.send({ type: "release", id: entry.id })
      }
      const lost: Array<() => void> = []
      for (const [processID, process] of processes) {
        const entry = listed.get(processID)
        if (entry && !restarted) {
          // Settles a start whose reply was lost with the last connection.
          Deferred.doneUnsafe(process.started, Effect.succeed(entry.pid))
          current.send({ type: "attach", id: processID, from: process.delivered })
          continue
        }
        // A start the same worker does not list never reached it, so a retry is safe. A new worker lost everything, and
        // the same one may have forgotten a process it ran.
        const error = Deferred.isDoneUnsafe(process.started)
          ? new ProcessLost({ machine: id, reason: { _tag: restarted ? "Restarted" : "Missing" } })
          : restarted
            ? new Unknown({ machine: id })
            : new NotSent({ machine: id, offline: disconnected })
        processes.delete(processID)
        lost.push(() => settleGone(process, error))
      }
      state = { _tag: "Connected", link: current }
      report()
      // The worker kept links this home ended while it was away: they close here, in the same step the connection is
      // served, so a removal or a re-pair it missed leaves no Iroh link behind. Any `peer` reply is final (a pending
      // or absent link sends no `peer-closed`, and a worker built without Iroh replies `ok: false`), so forget it then.
      for (const stale of ended) {
        const closeReq = ++req
        current.pending.set(closeReq, {
          deliver: (message) => {
            if (message.type !== "peer") return false
            current.pending.delete(closeReq)
            current.closed?.(stale)
            return true
          },
          fail: () => {},
        })
        current.send({ type: "peer-close", req: closeReq, link: stale })
      }
      for (const finish of lost) finish()
      Deferred.doneUnsafe(next, Effect.succeed(current))
      next = Deferred.makeUnsafe()
      const stop = Effect.raceFirst(
        Deferred.await(current.lost),
        Deferred.await(current.detached).pipe(
          Effect.flatMap((reason) =>
            reason === "drain"
              ? Effect.raceFirst(Deferred.await(current.drained), Effect.sleep(DRAIN_GRACE)).pipe(
                  Effect.andThen(Effect.sync(() => lose(current))),
                )
              : Effect.void,
          ),
        ),
      )
      const unwatchMux = current.mux?.onChannelsChange(checkDrained)
      return connection.messages.pipe(
        Stream.interruptWhen(stop),
        Stream.runForEach((message) =>
          message.type === "update" ? updated(current, message) : Effect.sync(() => receive(current, message)),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            unwatchMux?.()
            lose(current)
          }),
        ),
      )
    })

  // Request IDs are unique per driver instance, so on the active link a reply for an in-flight peer/update call
  // started before make-before-break failover can also settle the entry waiting on a draining link.
  const deliverPending = (current: Link, active: boolean, requestID: number, message: RpcReply) => {
    if (current.pending.get(requestID)?.deliver(message)) return true
    if (!active) return false
    for (const old of draining) {
      if (old.pending.get(requestID)?.deliver(message)) return true
    }
    return false
  }

  // The first answer to an update settles its request; what follows with the same `req`, or with none, is progress.
  const updated = (current: Link, message: Extract<FromWorker, { type: "update" }>) =>
    Effect.suspend(() => {
      const active = link() === current
      if (!active && !draining.has(current)) return Effect.void
      if (message.req !== undefined && deliverPending(current, active, message.req, message)) return Effect.void
      if (!active) return Effect.void
      if (!message.ok)
        return Effect.logWarning(
          `${id}'s worker update failed: ${message.message ?? message.reason ?? "no reason given"}`,
        )
      return Effect.logInfo(`${id}'s worker update is ${message.state ?? "under way"}`)
    })

  const receive = (current: Link, message: Exclude<FromWorker, Hello | { type: "update" }>) => {
    const active = link() === current
    if (!active && !draining.has(current)) return
    if (message.type === "stdin" || message.type === "fs" || message.type === "peer") {
      deliverPending(current, active, message.req, message)
      return
    }
    if (!active) return
    if (message.type === "peer-closed") {
      current.links.delete(message.link)
      current.closed?.(message.link)
      return
    }
    const process = processes.get(message.id)
    if (!process) return
    switch (message.type) {
      case "started":
        Deferred.doneUnsafe(process.started, Effect.succeed(message.pid))
        return
      case "failed":
        // A refused start never ran. A refused attach can leave the process running on the worker, for one whose
        // offline output outgrew its buffer, so it is killed and released before nothing tracks it. A refused kill
        // means the worker has no running process by that ID, and its exit may never have reached this connection:
        // attaching again brings the exit, or a refused attach.
        if (message.request === "start") gone(message.id, process, new Error(message.message))
        if (message.request === "kill") current.send({ type: "attach", id: message.id, from: process.delivered })
        if (message.request === "attach") {
          current.send({ type: "kill", id: message.id, signal: "SIGKILL" })
          current.send({ type: "release", id: message.id })
          gone(
            message.id,
            process,
            new ProcessLost({ machine: id, reason: { _tag: "Refused", detail: message.message } }),
          )
        }
        return
      case "output": {
        if (!process.output) return
        // A chunk past what was delivered follows a lost one; the exit's byte count attaches again from the gap.
        if (message.offset > process.delivered) return
        const fresh = message.data.subarray(process.delivered - message.offset)
        process.delivered += fresh.length
        if (fresh.length > 0) {
          Queue.offerUnsafe(process.output[message.stream], fresh)
          Queue.offerUnsafe(process.output.all, fresh)
        }
        return
      }
      case "exit":
        if (process.output && message.bytes > process.delivered) {
          current.send({ type: "attach", id: message.id, from: process.delivered })
          return
        }
        current.send({ type: "release", id: message.id })
        processes.delete(message.id)
        Deferred.doneUnsafe(process.exited, Effect.succeed(message))
        if (process.output) Object.values(process.output).forEach(Queue.endUnsafe)
    }
  }

  const startProcess = Effect.fnUntraced(function* (input: {
    readonly command: string
    readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
    readonly cwd: string
    readonly env: Readonly<Record<string, string | Redacted.Redacted<string> | undefined>>
    readonly stdin: boolean
    readonly killSignal: Signal
    readonly forceKillAfter?: Duration.Input
    readonly output?: ProcessQueues
    readonly outputFile?: string
  }) {
    const processID = ProcessID.make(crypto.randomUUID())
    const process: Process = {
      started: Deferred.makeUnsafe(),
      output: input.output,
      exited: Deferred.makeUnsafe(),
      delivered: 0,
    }

    // Until the process is gone, sends the signal on each connection as it becomes current, as a kill is safe to
    // repeat.
    const terminate = (signal: Signal) =>
      Effect.flatMap(Deferred.isDone(process.exited), (exited) =>
        exited
          ? Effect.void
          : Effect.raceFirst(
              Effect.ignore(Deferred.await(process.exited)),
              Effect.forever(
                Effect.flatMap(online, (current) => {
                  current.send({ type: "kill", id: processID, signal })
                  return Deferred.await(current.detached)
                }),
              ),
            ),
      )
    const stop = (stopOptions?: ChildProcess.KillOptions) => {
      const signal = stopOptions?.killSignal ?? input.killSignal
      if (!Schema.is(Signal)(signal)) return Effect.fail(unsupported(`${signal} is`))
      if (stopOptions?.forceKillAfter === undefined) return terminate(signal)
      return Effect.timeoutOrElse(terminate(signal), {
        duration: stopOptions.forceKillAfter,
        orElse: () => terminate("SIGKILL"),
      })
    }
    const start: ToWorker = {
      type: "start",
      stdin: input.stdin,
      id: processID,
      argv: [input.command, ...input.args.map(reveal)],
      cwd: input.cwd,
      // The worker's own environment is the base: the server's never crosses, and an unset cannot be sent.
      env: Object.fromEntries(
        Object.entries(input.env).flatMap(([key, value]) => (value === undefined ? [] : [[key, reveal(value)]])),
      ),
      ...(input.outputFile === undefined ? {} : { outputFile: input.outputFile }),
    }
    // Registered and sent in one step, on the connection that is current in that step. Stopped like a local process
    // when the scope that spawned it closes, a start still unanswered included, but never waiting for a machine that
    // is away: a process still there is forgotten, and stopped when the machine's next hello lists it.
    const live = yield* Effect.acquireRelease(
      Effect.suspend(() => {
        const current = link()
        if (!current) return Effect.fail(platform("spawn")(notSent()))
        if (input.outputFile !== undefined && !current.hello.capabilities?.includes("output-file"))
          return Effect.fail(
            platform("spawn")(
              new Error(`${id}'s worker does not support output-file; update mai-worker on that machine`),
            ),
          )
        processes.set(processID, process)
        current.send(start)
        return Effect.succeed(current)
      }),
      () =>
        stop({ forceKillAfter: input.forceKillAfter ?? CrossSpawnSpawner.RELEASE_FORCE_KILL_AFTER }).pipe(
          Effect.raceFirst(
            Effect.suspend(() => {
              const current = link()
              return current ? Deferred.await(current.lost) : Effect.void
            }),
          ),
          Effect.ignore,
          Effect.ensuring(Effect.sync(() => processes.delete(processID))),
        ),
    )
    const pid = yield* Deferred.await(process.started).pipe(
      Effect.raceFirst(
        Deferred.await(live.lost).pipe(
          Effect.andThen(Effect.sleep(START_GRACE)),
          Effect.andThen(Effect.fail(new Unknown({ machine: id }))),
        ),
      ),
      Effect.tapError((error) => Effect.sync(() => gone(processID, process, error))),
      Effect.mapError(platform("spawn")),
    )
    return { processID, process, pid, stop }
  })

  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* (): Effect.fn.Return<ChildProcessHandle, PlatformError.PlatformError, Scope.Scope> {
      if (command._tag === "PipedCommand") return yield* unsupported("piped commands are")
      const options = command.options
      if (typeof options.stdin === "number") return yield* unsupported("a numeric stdin descriptor is")
      const killSignal = options.killSignal ?? "SIGTERM"
      const input =
        options.stdin === undefined || typeof options.stdin === "string" || Stream.isStream(options.stdin)
          ? { stream: options.stdin ?? "ignore", endOnDone: true }
          : options.stdin
      const piped = input.stream === "pipe" || Stream.isStream(input.stream)
      if (input.stream !== "ignore" && !piped) return yield* unsupported("stdin is")
      if (options.shell) return yield* unsupported("the shell option is")
      if (options.additionalFds) return yield* unsupported("extra file descriptors are")
      if (options.cwd === undefined) return yield* unsupported("a command without a working directory is")
      if (!Schema.is(Signal)(killSignal)) return yield* unsupported(`${killSignal} is`)

      const queues: ProcessQueues = yield* Effect.all({
        stdout: Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>(),
        stderr: Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>(),
        all: Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>(),
      })
      const started = yield* startProcess({
        command: command.command,
        args: command.args,
        cwd: options.cwd,
        env: options.env ?? {},
        stdin: piped,
        killSignal,
        forceKillAfter: options.forceKillAfter,
        output: queues,
      })
      const processID = started.processID
      const process = started.process
      const stop = started.stop

      const write = (data: Uint8Array | null) =>
        Effect.suspend(() => {
          const current = link()
          if (!current) return Effect.fail(notSent())
          if (
            [current, ...draining].some((entry) =>
              [...entry.pending.values()].some((pending) => pending.stdinProcess === processID),
            )
          )
            return Effect.fail(new Error("stdin write already pending"))
          return sendRequest(
            current,
            (requestID) => ({ type: "stdin", id: processID, req: requestID, data }),
            (msg) =>
              msg.type === "stdin" && msg.id === processID
                ? msg.ok
                  ? Effect.void
                  : Effect.fail(new Error(msg.message))
                : undefined,
            processID,
          )
        }).pipe(
          Effect.mapError((cause) =>
            PlatformError.systemError({
              _tag: "Unknown",
              module: "Machine",
              method: "stdin",
              description:
                cause instanceof Unknown
                  ? `Lost connection to ${id}. The stdin operation's outcome is unknown.`
                  : cause.message,
              cause,
            }),
          ),
        )
      const stdin = piped
        ? Sink.forEach((data: Uint8Array) =>
            Effect.forEach(
              Array.from({ length: Math.ceil(data.length / MAX_STDIN_CHUNK_SIZE) }, (_, index) =>
                data.subarray(index * MAX_STDIN_CHUNK_SIZE, (index + 1) * MAX_STDIN_CHUNK_SIZE),
              ),
              write,
              { discard: true },
            ),
          ).pipe(Sink.mapEffect(() => (input.endOnDone === false ? Effect.void : write(null))))
        : Sink.fail(unsupported("stdin is"))
      // Stop only when delivery was lost: unsent or unacknowledged input cannot be replayed.
      // For producer failures before EOF, still close remote stdin unless `endOnDone` is false so the child does not hang.
      if (Stream.isStream(input.stream))
        yield* Effect.forkScoped(
          Stream.run(
            input.endOnDone === false
              ? input.stream
              : input.stream.pipe(Stream.tapError(() => write(null).pipe(Effect.ignore))),
            stdin,
          ).pipe(
            Effect.tapError((error) => {
              const cause = PlatformError.isPlatformError(error) ? error.reason.cause : undefined
              return cause instanceof NotSent || cause instanceof Unknown ? stop() : Effect.void
            }),
          ),
        )
      // As with local pipes, consume either all or stdout/stderr. Drop the unused view,
      // so a long-lived stdio server does not retain a second, unread copy forever.
      const output = (stream: keyof ProcessQueues) =>
        Stream.suspend(() => {
          if (process.selectedView === undefined) {
            process.selectedView = stream === "all" ? "merged" : "separate"
            if (process.selectedView === "merged") {
              Queue.shutdownUnsafe(queues.stdout)
              Queue.shutdownUnsafe(queues.stderr)
            }
            if (process.selectedView === "separate") Queue.shutdownUnsafe(queues.all)
          }
          if ((process.selectedView === "merged") !== (stream === "all"))
            return Stream.fail(
              PlatformError.badArgument({
                module: "Machine",
                method: "output",
                description: "read either all, or stdout and stderr, not both",
              }),
            )
          return Stream.fromQueue(queues[stream])
        })
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(started.pid),
        exitStatus: Deferred.await(process.exited).pipe(
          Effect.map((exit) =>
            exit.code === null
              ? { _tag: "Signaled" as const, signal: exit.signal as ChildProcess.Signal }
              : { _tag: "Exited" as const, code: ChildProcessSpawner.ExitCode(exit.code) },
          ),
          Effect.mapError(platform("exitStatus")),
        ),
        exitCode: Deferred.await(process.exited).pipe(
          Effect.flatMap((exit) =>
            exit.code === null
              ? Effect.fail(new CrossSpawnSpawner.KilledBySignal(exit.signal as NodeJS.Signals))
              : Effect.succeed(ChildProcessSpawner.ExitCode(exit.code)),
          ),
          Effect.mapError(platform("exitCode")),
        ),
        isRunning: Effect.map(Deferred.isDone(process.exited), (done) => !done),
        kill: stop,
        stdin,
        stdout: output("stdout"),
        stderr: output("stderr"),
        all: output("all"),
        getInputFd: () => Sink.fail(unsupported("extra file descriptors are")),
        getOutputFd: () => Stream.fail(unsupported("extra file descriptors are")),
        unref: Effect.succeed(Effect.void),
      })
    }),
  )

  const spawnToFile: NonNullable<Environment.Driver["spawnToFile"]> = (input) =>
    Effect.gen(function* () {
      const started = yield* startProcess({
        command: input.command,
        args: input.args,
        cwd: input.cwd,
        env: input.env,
        stdin: false,
        killSignal: "SIGTERM",
        forceKillAfter: input.forceKillAfter,
        outputFile: input.outputFile,
      })
      return {
        pid: started.pid,
        exit: Deferred.await(started.process.exited).pipe(
          Effect.map(
            (exit): Environment.SpawnedFileExit => ({
              code: exit.code,
              ...(exit.code === null ? { signal: exit.signal } : {}),
              bytes: exit.bytes,
              ...(exit.lines === undefined ? {} : { lines: exit.lines }),
              ...(exit.outputError === undefined ? {} : { outputError: exit.outputError }),
            }),
          ),
          Effect.mapError(platform("exitCode")),
        ),
        kill: started.stop,
      }
    })

  // Exact UTF-8 JSON byte length of an outbound `fs` request without base64-encoding `bytes` on the heap.
  const fsBytes = (callID: number, request: Call) => {
    if (request.call === "write" || request.call === "append") {
      const base64 = Math.ceil(request.bytes.byteLength / 3) * 4
      const envelope = utf8.encode(
        JSON.stringify({ type: "fs", req: callID, call: request.call, path: request.path, bytes: "" }),
      ).byteLength
      return envelope + base64
    }
    return utf8.encode(JSON.stringify({ type: "fs", req: callID, ...request })).byteLength
  }

  // The worker keeps the `Files` contract: each call is answered with its own result and only the refusals it allows.
  const call = <A, E extends NotFound | WrongKind = never>(path: string, request: Call) =>
    Effect.suspend(() => {
      const current = link()
      if (!current) {
        const cause = notSent()
        return Effect.fail(
          new Failed({
            path,
            cause,
            ...(cause.offline._tag === "Disconnected" ? { transient: true } : {}),
          }),
        )
      }
      if (request.call === "read" && request.range !== undefined && !isValidReadRange(request.range)) {
        return Effect.fail(new Failed({ path, cause: new Error("Invalid read range") }))
      }
      const maxMessage = current.mux ? Mux.MAX_CONTROL_MESSAGE : Frames.MAX_MESSAGE
      if (fsBytes(req + 1, request) > maxMessage) {
        return Effect.fail(
          new Failed({
            path,
            cause: new Error(`File ${request.call} exceeds maximum message size (${maxMessage} bytes)`),
          }),
        )
      }
      return sendRequest(
        current,
        (requestID) => ({ type: "fs", req: requestID, ...request }),
        (msg) => (msg.type === "fs" ? Effect.succeed(msg) : undefined),
      ).pipe(Effect.mapError((cause) => new Failed({ path, cause, transient: true })))
    }).pipe(
      Effect.flatMap((reply): Effect.Effect<A, E | Failed> => {
        if (!reply.ok) {
          if (reply.error.kind === "not_found" && allowsRefusal(request.call, reply.error.kind))
            return Effect.fail(new NotFound({ path }) as E)
          if (reply.error.kind === "wrong_kind" && allowsRefusal(request.call, reply.error.kind))
            return Effect.fail(new WrongKind({ path, actual: reply.error.actual }) as E)
          // A refusal this call cannot report as itself is the failure its own contract allows instead.
          return Effect.fail(new Failed({ path, cause: new Error(reply.error.message) }))
        }
        if (!matchesReply(request.call, reply.result))
          return Effect.fail(
            new Failed({ path, cause: new Error(`Worker answered ${request.call} with an unexpected result`) }),
          )
        return Effect.succeed(reply.result as A)
      }),
    )

  const peer = (request: PeerRequest) =>
    Effect.suspend((): Effect.Effect<void, PeerFailed | NotSent | Unknown> => {
      const current = link()
      if (!current) return Effect.fail(notSent())
      return sendRequest(
        current,
        (requestID) => ({ ...request, req: requestID }),
        (msg) => {
          if (msg.type !== "peer") return undefined
          if (!msg.ok) return Effect.fail(new PeerFailed({ machine: id, reason: msg.message }))
          // Update the current active link (not `current`, which may be draining after same-instance failover) before
          // `pending.delete` runs so `busy` never dips to false. If no link is connected, the next `hello.links`
          // carries the worker's live peer links.
          const active = link()
          if (request.type === "peer-accept" || request.type === "peer-connect") active?.links.add(request.link)
          if (request.type === "peer-close") active?.links.delete(request.link)
          return Effect.void
        },
      )
    })

  const update = (options: UpdateOptions = {}) =>
    Effect.suspend(
      (): Effect.Effect<UpdateResult, InvalidVersion | UpdateFailed | UpdateTimeout | NotSent | Unknown> => {
        const version = options.version ?? WORKER_VERSION
        if (!Schema.is(Version)(version)) return Effect.fail(new InvalidVersion({ version }))
        const current = link()
        if (!current) return Effect.fail(notSent())
        if (current.hello.version === undefined)
          return Effect.fail(
            new UpdateFailed({
              machine: id,
              reason: "unsupported",
              detail: "worker predates remote updates; update mai-worker on that machine manually once",
            }),
          )
        if (options.version === undefined && atLeast(current.hello.version, WORKER_VERSION))
          return Effect.succeed({ version: current.hello.version, state: "up-to-date" })
        return sendRequest(
          current,
          (requestID) => ({ type: "update", req: requestID, version, mode: options.mode ?? "drain" }),
          (msg) => (msg.type === "update" ? Effect.succeed(msg) : undefined),
        ).pipe(
          Effect.timeoutOrElse({
            duration: UPDATE_DEADLINE,
            orElse: () => Effect.fail(new UpdateTimeout({ machine: id })),
          }),
          Effect.flatMap((answer) => {
            if (!answer.ok)
              return Effect.fail(
                new UpdateFailed({
                  machine: id,
                  reason: answer.reason ?? "refused",
                  ...(answer.message === undefined ? {} : { detail: answer.message }),
                }),
              )
            return Effect.succeed({
              version,
              // Every update the worker takes on starts by fetching the new version.
              state: answer.state ?? "downloading",
              ...(answer.runningProcesses === undefined ? {} : { runningProcesses: answer.runningProcesses }),
              ...(answer.activeForwards === undefined ? {} : { activeForwards: answer.activeForwards }),
            })
          }),
        )
      },
    )

  const caseInsensitive = () => (reported ? rules(reported).caseInsensitive : undefined)
  const { bulkReadAll, bulkWriteStream, muxStream, muxWriteStream } = createBulkOps({ link, notSent })

  return {
    connect,
    disconnect,
    close,
    peer,
    update,
    refuse: (reason) => {
      if (state._tag !== "Connected") state = { _tag: "Refused", reason }
    },
    connected,
    links: () => link()?.links ?? new Set(),
    caseInsensitive,
    status: () => {
      if (state._tag !== "Connected") return state
      const connection = state.link.describe?.()
      return { _tag: "Connected", hello: state.link.hello, ...(connection ? { connection } : {}) }
    },
    environment: {
      ...Environment.make(
        id,
        {
          spawner,
          spawnToFile,
          overrides: {
            stat: (path) => call<FileInfo, NotFound>(path, { call: "stat", path }),
            list: (path) => call<ReadonlyArray<DirEntry>, NotFound | WrongKind>(path, { call: "list", path }),
            read: (path, range) =>
              Effect.suspend(() => {
                const current = link()
                if (current?.mux && (range === undefined || range.length > BULK_THRESHOLD))
                  return bulkReadAll(current, current.mux, path, range)
                return call<{ info: FileInfo; bytes: Uint8Array }, NotFound | WrongKind>(path, {
                  call: "read",
                  path,
                  range,
                })
              }),
            write: (path, bytes) =>
              Effect.suspend(() => {
                const current = link()
                if (current?.mux && bytes.byteLength > BULK_THRESHOLD)
                  return bulkWriteStream(current.mux, path, "write", Stream.succeed(bytes))
                return call<void>(path, { call: "write", path, bytes })
              }),
            append: (path, bytes) =>
              Effect.suspend(() => {
                const current = link()
                if (current?.mux && bytes.byteLength > BULK_THRESHOLD)
                  return bulkWriteStream(current.mux, path, "append", Stream.succeed(bytes))
                return call<void>(path, { call: "append", path, bytes })
              }),
            get stream() {
              return link()?.mux ? muxStream : undefined
            },
            get writeStream() {
              return link()?.mux ? muxWriteStream : undefined
            },
            remove: (path) => call<void>(path, { call: "remove", path }),
            mkdir: (path) => call<void>(path, { call: "mkdir", path }),
            move: (from, to) => call<void, NotFound>(from, { call: "move", from, to }),
          },
        },
        {
          home: Effect.map(connected, (hello) => hello.home),
        },
      ),
      get path() {
        return rules(reported ?? {}).path
      },
      get shell() {
        return rules(reported ?? {}).shell
      },
      get caseInsensitive() {
        return caseInsensitive()
      },
    },
  }
}

export * as MachineDriver from "./driver.js"

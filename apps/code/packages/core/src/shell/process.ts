import path from "path"
import { Deferred, Duration, Effect, Exit, Fiber, Latch, Option, type PlatformError, type Scope, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { produce } from "immer"
import { Shell } from "@mdevs/mai-schema/shell"
import { CrossSpawnSpawner } from "@mdevs/mai-util/cross-spawn-spawner"
import { AppProcess } from "@mdevs/mai-util/process"
import type { Bus } from "../bus.js"
import type { Environment } from "../environment/index.js"
import { Location } from "../location.js"
import type { PersistentPty } from "../persistent-pty.js"
import { ShellCapture } from "./capture.js"
import {
  COUNT_NEWLINES_LIMIT,
  decodeStored,
  EXITED_LIMIT,
  NotFoundError,
  SPAN_COMMAND_LIMIT,
  STOP_GRACE,
  type CommandProcess,
  type Info,
  type Run,
  type RunCreateInput,
  type Runs,
  type StopReason,
  type Stored,
} from "./types.js"

// Unified process lifecycle (timeout, stop escalation, exit, retention eviction, removal) shared by
// persistent daemon runs and Location-scoped spawned runs.
export const makeRunPool = <E, Extra = {}>(options: {
  readonly location: Location.Interface
  readonly bus: Bus.Interface
  readonly fork: (effect: Effect.Effect<void>) => Effect.Effect<Fiber.Fiber<void>>
  readonly persistent: boolean
  readonly lost: string
  readonly stopGrace?: Duration.Input
  readonly start: (input: RunCreateInput & Extra & { readonly metadata: Stored }) => Effect.Effect<CommandProcess, E>
}) => {
  const runs = new Map<Shell.ID, Run>()
  const exitOrder: Shell.ID[] = []
  const publishOptions = options.persistent
    ? {
        location: Location.Ref.make({
          directory: options.location.directory,
          workspaceID: options.location.workspaceID,
        }),
      }
    : undefined

  const persisted = (run: Pick<Run, "info" | "toolCall" | "timeoutDeadline" | "stopReason" | "retain">): Stored => ({
    id: run.info.id,
    command: run.info.command,
    shell: run.info.shell,
    location: {
      directory: options.location.directory,
      ...(options.location.workspaceID !== undefined ? { workspaceID: options.location.workspaceID } : {}),
    },
    metadata: run.info.metadata,
    toolCall: run.toolCall,
    timeoutDeadline: run.timeoutDeadline,
    stopReason: run.stopReason,
    ...(run.retain === true ? { retain: true } : {}),
  })

  const store = (run: Run) =>
    run.process
      .store?.(persisted(run))
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning("failed to update shell command metadata", { id: run.info.id, error: error.message }),
        ),
      ) ?? Effect.void

  // Eviction keeps the output file, since the model may still read the path it was given; the age sweep deletes it
  // later. Only an explicit remove deletes it now.
  const forget = Effect.fnUntraced(function* (id: Shell.ID, removeFile = false) {
    const run = runs.get(id)
    const index = exitOrder.indexOf(id)
    if (index !== -1) exitOrder.splice(index, 1)
    if (!run) return
    runs.delete(id)
    if (run.timeoutFiber) yield* Fiber.interrupt(run.timeoutFiber)
    if (run.stopping) yield* Fiber.interrupt(run.stopping)
    // For persistent hosts, stop waiting first so forgetting the process is not mistaken for losing it.
    if (options.persistent && run.wait) yield* Fiber.interrupt(run.wait)
    yield* run.process.remove().pipe(Effect.ignore)
    if (removeFile) yield* run.process.output.removeFile()
    yield* Deferred.fail(run.done, new NotFoundError({ id }))
    if (run.info.status === "running")
      yield* options.bus.publish(Shell.Event.Exited, { id, status: "killed" }, publishOptions)
    yield* options.bus.publish(Shell.Event.Deleted, { id }, publishOptions)
  })

  const remove = (id: Shell.ID) => forget(id, true)

  const evict = Effect.fnUntraced(function* () {
    const evictable = exitOrder.filter((id) => runs.get(id)?.retain !== true)
    if (evictable.length <= EXITED_LIMIT) return
    for (const id of evictable.slice(0, evictable.length - EXITED_LIMIT)) yield* forget(id)
  })

  // A retained shell is only evictable once released, so releasing may take it (or others) past the cap now.
  // Uninterruptible, so the daemon's saved flag always follows memory; an evicted shell has nothing left to save.
  const release = Effect.fnUntraced(function* (id: Shell.ID) {
    const run = runs.get(id)
    if (!run) return yield* new NotFoundError({ id })
    if (run.retain !== true) return
    run.retain = false
    yield* evict()
    if (runs.get(id) === run) yield* store(run)
  }, Effect.uninterruptible)

  const finish = Effect.fnUntraced(function* (
    run: Run,
    outcome: { status: "exited" | StopReason; exit?: number; signal?: string; completed: number },
  ) {
    const id = run.info.id
    if (runs.get(id) !== run) return
    run.info = produce(run.info, (draft) => {
      draft.status = outcome.status
      if (outcome.exit !== undefined) draft.exit = outcome.exit
      if (outcome.signal !== undefined) draft.signal = outcome.signal
      draft.time.completed = outcome.completed
    })
    if (run.timeoutFiber) yield* Fiber.interrupt(run.timeoutFiber)
    run.timeoutFiber = undefined
    // Resolve waiters before retention eviction so an evicted command still reports its terminal Info.
    yield* Deferred.succeed(run.done, run.info)
    yield* options.bus.publish(
      Shell.Event.Exited,
      { id, ...(outcome.exit !== undefined ? { exit: outcome.exit } : {}), status: outcome.status },
      publishOptions,
    )
    exitOrder.push(id)
    yield* evict()
  })

  // Graceful stop: SIGTERM, then SIGKILL after 3 s. Recorded and sent uninterruptibly so interrupting the caller
  // neither cancels it nor waits for the process to die.
  const stop = (run: Run, reason: StopReason) =>
    Effect.gen(function* () {
      if (run.stopReason !== undefined || run.info.status !== "running" || run.process.hasExited?.()) return
      run.stopReason = reason
      run.timeoutDeadline = undefined
      yield* store(run)
      yield* run.process.signal("SIGTERM").pipe(Effect.ignore)
      run.stopping = yield* options.fork(
        Effect.gen(function* () {
          const ended = yield* Deferred.await(run.done).pipe(
            Effect.timeoutOption(options.stopGrace ?? STOP_GRACE),
            Effect.exit,
          )
          if (Exit.isSuccess(ended) && Option.isNone(ended.value))
            yield* run.process.signal("SIGKILL").pipe(Effect.ignore)
        }),
      )
    }).pipe(Effect.uninterruptible)

  const arm = (run: Run, duration: number) =>
    options.fork(Effect.sleep(Duration.millis(duration)).pipe(Effect.andThen(stop(run, "timeout")))).pipe(
      Effect.tap((fiber) =>
        Effect.sync(() => {
          run.timeoutFiber = fiber
        }),
      ),
      Effect.asVoid,
    )

  const timeout = Effect.fnUntraced(function* (run: Run, duration: number) {
    if (run.stopReason !== undefined || run.info.status !== "running" || run.process.hasExited?.()) return
    if (run.timeoutFiber) yield* Fiber.interrupt(run.timeoutFiber)
    run.timeoutFiber = undefined
    run.timeoutDeadline = undefined
    if (duration > 0) {
      run.timeoutDeadline = Date.now() + duration
      yield* arm(run, duration)
    }
    yield* store(run)
  })

  const attach = Effect.fnUntraced(function* (run: Run, duration: number | undefined) {
    run.wait = yield* options.fork(
      run.process.wait().pipe(
        Effect.map((exit) => {
          if (exit.killed !== undefined) run.killed = exit.killed
          return {
            status: run.stopReason ?? ("exited" as const),
            ...(exit.exitCode !== undefined ? { exit: exit.exitCode } : {}),
            ...(exit.signal !== undefined ? { signal: exit.signal } : {}),
            completed: exit.exitedAt,
          }
        }),
        Effect.catch((error) => {
          if (runs.get(run.info.id) !== run) return Effect.succeed(undefined)
          return Effect.logWarning("lost a shell command's process", { id: run.info.id, error: error.message }).pipe(
            Effect.as({ status: "killed" as const, completed: Date.now() }),
            Effect.tap(() =>
              Effect.sync(() => {
                run.killed = options.lost
              }),
            ),
          )
        }),
        Effect.flatMap((outcome) => (outcome ? finish(run, outcome) : Effect.void)),
      ),
    )
    // A stop interrupted by a restart lost its grace period: kill now.
    if (run.stopReason !== undefined) {
      run.stopping = yield* options.fork(run.process.signal("SIGKILL").pipe(Effect.ignore))
      return
    }
    if (duration === undefined) return
    if (duration > 0) return yield* arm(run, duration)
    yield* stop(run, "timeout")
  })

  const create: Runs<E, Extra>["create"] = Effect.fnUntraced(function* (input) {
    const pending = {
      info: input.info,
      toolCall: input.toolCall,
      timeoutDeadline: !input.waited && input.timeout > 0 ? input.info.time.started + input.timeout : undefined,
      retain: input.retain,
      done: Deferred.makeUnsafe<Info, NotFoundError>(),
    }
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const created = yield* restore(
          options.start({
            ...input,
            metadata: persisted(pending),
          }),
        )
        const run: Run = {
          ...pending,
          info: produce(input.info, (draft) => {
            if (created.pid !== undefined) draft.pid = created.pid
            draft.time.started = created.startedAt
          }),
          process: created,
        }
        runs.set(run.info.id, run)
        yield* attach(run, input.timeout > 0 ? input.timeout : undefined)
        yield* options.bus.publish(Shell.Event.Created, { info: run.info }, publishOptions)
        return run.info
      }),
    )
  })

  const adopt = Effect.fnUntraced(function* (
    items: ReadonlyArray<{ readonly pipe: PersistentPty.PipeInfo; readonly process: CommandProcess }>,
    outputDir: string,
  ) {
    const finished: Run[] = []
    for (const item of items) {
      const pipe = item.pipe
      const stored = Option.getOrUndefined(decodeStored(pipe.metadata))
      if (
        !stored ||
        stored.location.directory !== options.location.directory ||
        stored.location.workspaceID !== options.location.workspaceID ||
        path.dirname(pipe.outputPath) !== outputDir ||
        runs.has(stored.id)
      )
        continue
      const running = pipe.lifecycle.status === "running"
      const exited = pipe.lifecycle.status === "exited" ? pipe.lifecycle : undefined
      const run: Run = {
        info: {
          id: stored.id,
          status: running ? "running" : (stored.stopReason ?? (exited ? "exited" : "killed")),
          command: stored.command,
          cwd: pipe.cwd,
          shell: stored.shell,
          file: pipe.outputPath,
          ...(pipe.pid !== undefined ? { pid: pipe.pid } : {}),
          ...(exited?.exitCode !== undefined ? { exit: exited.exitCode } : {}),
          ...(exited?.signal !== undefined ? { signal: exited.signal } : {}),
          metadata: stored.metadata,
          time: { started: pipe.startedAt, ...(running ? {} : { completed: pipe.exitedAt ?? pipe.startedAt }) },
        },
        process: item.process,
        toolCall: stored.toolCall,
        timeoutDeadline: stored.timeoutDeadline,
        stopReason: stored.stopReason,
        retain: stored.retain,
        ...(pipe.lifecycle.status === "failed" && !stored.stopReason
          ? { killed: `Command was killed: ${pipe.lifecycle.message}` }
          : {}),
        done: Deferred.makeUnsafe<Info, NotFoundError>(),
      }
      runs.set(stored.id, run)
      if (running) {
        const deadline = stored.timeoutDeadline
        yield* attach(run, deadline === undefined ? undefined : Math.max(0, deadline - Date.now()))
        continue
      }
      yield* Deferred.succeed(run.done, run.info)
      finished.push(run)
    }
    exitOrder.push(
      ...finished
        .toSorted((a, b) => (a.info.time.completed ?? 0) - (b.info.time.completed ?? 0))
        .map((run) => run.info.id),
    )
    yield* evict()
  })

  const teardown = Effect.gen(function* () {
    const pending = Array.from(runs.values())
    runs.clear()
    exitOrder.length = 0
    for (const run of pending) yield* Deferred.interrupt(run.done)
  })

  return {
    runs: {
      get: (id) => runs.get(id),
      list: () => Array.from(runs.values()),
      create,
      timeout,
      stop,
      remove,
      release,
    } satisfies Runs<E, Extra>,
    adopt,
    teardown,
  }
}

type StartedCommand = {
  readonly pid: number
  readonly output: ShellCapture.OutputStore
  readonly exit: Effect.Effect<{ readonly exitCode?: number; readonly signal?: string }, PlatformError.PlatformError>
  readonly afterExit?: Effect.Effect<void>
  readonly kill: (options?: ChildProcess.KillOptions) => Effect.Effect<void, unknown>
  readonly onRemove?: Effect.Effect<void>
}

// Holds the spawn scope open inside the Location's FiberSet until the process exits or is removed.
const manageCommandProcess = (
  runFork: <A, E>(effect: Effect.Effect<A, E>) => Fiber.Fiber<A, E>,
  startedAt: number,
  start: (hasExited: () => boolean) => Effect.Effect<StartedCommand, AppProcess.AppProcessError, Scope.Scope>,
) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const ready = Deferred.makeUnsafe<CommandProcess, AppProcess.AppProcessError>()
      const release = Deferred.makeUnsafe<void>()
      let exited = false
      const hasExited = () => exited
      const manager = runFork(
        Effect.scoped(
          Effect.gen(function* () {
            const proc = yield* start(hasExited)
            yield* Deferred.succeed(ready, {
              pid: proc.pid,
              startedAt,
              output: proc.output,
              hasExited,
              wait: () =>
                Effect.gen(function* () {
                  const outcome = yield* proc.exit.pipe(
                    Effect.map((res) => ({ ...res, killed: undefined })),
                    Effect.catch((error) => {
                      const cause = error.cause
                      const signal = cause instanceof CrossSpawnSpawner.KilledBySignal ? cause.signal : undefined
                      const killed =
                        signal === undefined ? (cause instanceof Error ? cause.message : String(cause)) : undefined
                      return Effect.succeed({ exitCode: undefined, signal, killed })
                    }),
                  )
                  exited = true
                  const exitedAt = Date.now()
                  if (proc.afterExit) yield* proc.afterExit
                  yield* Deferred.succeed(release, undefined)
                  return { ...outcome, exitedAt }
                }),
              signal: (signal) =>
                Effect.sync(() => void runFork(proc.kill({ killSignal: signal }).pipe(Effect.ignore))),
              remove: () =>
                Effect.gen(function* () {
                  if (proc.onRemove) yield* proc.onRemove
                  if (!exited) runFork(proc.kill({ forceKillAfter: STOP_GRACE }).pipe(Effect.ignore))
                  yield* Deferred.succeed(release, undefined)
                }),
            })
            yield* Deferred.await(release)
          }),
        ),
      )
      manager.addObserver((exit) => {
        if (Exit.isFailure(exit)) Deferred.doneUnsafe(ready, Exit.failCause(exit.cause))
      })
      return yield* restore(Deferred.await(ready)).pipe(Effect.onInterrupt(() => Fiber.interrupt(manager)))
    }),
  )

// Spawns a command on its Environment: a remote target writes the output file itself, while a local, non-daemon spawn
// streams into host disk.
export const spawnProcess = (
  runFork: <A, E>(effect: Effect.Effect<A, E>) => Fiber.Fiber<A, E>,
  input: RunCreateInput & { readonly target: Environment.Interface },
  onRemoteOutput: (target: Environment.Interface, storagePath: string) => void,
) => {
  const asProcessError = (cause: unknown) => new AppProcess.AppProcessError({ command: input.info.command, cause })
  return manageCommandProcess(runFork, input.info.time.started, (hasExited) =>
    Effect.gen(function* () {
      if (input.target.local) {
        const handle = yield* input.target.spawner
          .spawn(
            ChildProcess.make(input.info.shell, input.args, {
              cwd: input.info.cwd,
              env: input.env,
              // Local invocations already include the base host/session env (with hook removals applied).
              extendEnv: false,
              stdin: "ignore",
              detached: process.platform !== "win32",
              forceKillAfter: STOP_GRACE,
            }),
          )
          .pipe(Effect.mapError(asProcessError))

        const capture = yield* ShellCapture.createLocalCapture(input.outputPath)
        const outputDone = Latch.makeUnsafe()
        const pumpFiber = yield* handle.all.pipe(
          Stream.runForEach((chunk: Uint8Array) => capture.write(chunk)),
          Effect.catch(() => Effect.void),
          Effect.ensuring(capture.dispose().pipe(Effect.andThen(outputDone.open))),
          Effect.forkScoped({ startImmediately: true }),
        )

        return {
          pid: handle.pid,
          output: capture,
          // Report terminal status only once captured output is complete so readers never see a partial file.
          afterExit: outputDone.await,
          exit: Effect.map(handle.exitCode, (exitCode) => ({ exitCode })),
          kill: handle.kill,
          onRemove: Fiber.interrupt(pumpFiber),
        }
      }

      const fileBacked = yield* input.target
        .spawnToFile({
          command: input.info.shell,
          args: input.args,
          cwd: input.info.cwd,
          env: input.env,
          outputFile: input.outputPath,
          forceKillAfter: STOP_GRACE,
        })
        .pipe(Effect.mapError(asProcessError))
      onRemoteOutput(input.target, input.outputPath)

      let finalBytes: number | undefined
      let finalLines: number | undefined
      let finalError: string | undefined
      return {
        pid: fileBacked.pid,
        output: ShellCapture.createFileStore({
          files: input.target.files,
          storagePath: input.outputPath,
          retry: true,
          knownSize: () => finalBytes,
          hasExited,
          newlines: () => finalLines,
          writeError: () => finalError,
        }),
        exit: fileBacked.exit.pipe(
          Effect.map((exit) => {
            finalBytes = exit.bytes
            finalLines = exit.lines
            finalError = exit.outputError
            return { exitCode: exit.code ?? undefined, signal: exit.signal }
          }),
        ),
        kill: fileBacked.kill,
      }
    }),
  )
}

export const countNewlines = Effect.fnUntraced(function* (store: ShellCapture.OutputStore, size: number) {
  if (size === 0) return 0
  if (size > COUNT_NEWLINES_LIMIT) return undefined
  let count = 0
  for (let offset = 0; offset < size; offset += 256 * 1024) {
    const chunk = yield* store.read(offset, Math.min(256 * 1024, size - offset))
    if (chunk.length === 0) return undefined
    for (let index = chunk.indexOf(10); index !== -1; index = chunk.indexOf(10, index + 1)) count++
  }
  return count
})

// Spans carry only the command text, truncated; never env, stdin or output. Shells outlive the turn that started
// them, so the session comes from the shell's own metadata rather than the caller's span annotations.
export function annotate(info: Info) {
  const sessionID = info.metadata.sessionID
  const command =
    info.command.length <= SPAN_COMMAND_LIMIT
      ? info.command.toWellFormed()
      : `${info.command.slice(0, SPAN_COMMAND_LIMIT).toWellFormed()}…`
  return Effect.annotateCurrentSpan({
    "mai.shell.id": info.id,
    "mai.shell.command": command,
    ...(typeof sessionID === "string" ? { "session.id": sessionID } : {}),
    ...(info.metadata.background === true ? { "mai.shell.background": true } : {}),
    ...(info.status === "running" ? {} : { "mai.shell.status": info.status }),
    ...(info.exit === undefined ? {} : { "process.exit.code": info.exit }),
  })
}

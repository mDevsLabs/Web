export * as Shell from "./shell.js"

import path from "path"
import { Deferred, Duration, Effect, FiberSet, Layer, Schema, Schedule } from "effect"
import { Shell } from "@mdevs/mai-schema/shell"
import { AppProcess } from "@mdevs/mai-util/process"
import { makeGlobalNode, makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import type { ShellCreateBefore } from "@mdevs/mai-plugin/effect/shell"
import { Bus } from "./bus.js"
import { Config } from "./config.js"
import { EnvironmentHost } from "./environment/host.js"
import { Environment } from "./environment/index.js"
import { EnvironmentPath } from "./environment/path.js"
import { FileRetention } from "./file-retention.js"
import { Location } from "./location.js"
import { PersistentPty } from "./persistent-pty.js"
import { PluginHooks } from "./plugin/hooks.js"
import { SessionEnvironment } from "./session/environment.js"
import { SessionSchema } from "./session/schema.js"
import { ShellCapture } from "./shell/capture.js"
import { annotate, countNewlines, makeRunPool, spawnProcess } from "./shell/process.js"
import { ShellSelect } from "./shell/select.js"
import {
  DIRECTORY,
  Daemon,
  NON_INTERACTIVE_ENV,
  NotFoundError,
  RETENTION,
  Service,
  StopGrace,
  type CommandProcess,
  type CreateInput,
  type Info,
  type ResultOptions,
  type Run,
  type RunCreateInput,
  type Runs,
  type StopReason,
  type ToolCall,
} from "./shell/types.js"
import { sanitizeChildProcessEnv } from "./security/child-env-sanitize.js"
import { ToolOutput } from "./tool-output.js"

export {
  DIRECTORY,
  Daemon,
  NotFoundError,
  RETENTION,
  Service,
  StopGrace,
  ToolCall,
  type DaemonInterface,
  type Interface,
  type ResultOptions,
  type StopReason,
} from "./shell/types.js"

export const cleanup = Effect.fn("Shell.cleanup")(function* () {
  const fs = yield* FSUtil.Service
  const global = yield* Global.Service
  const pty = yield* PersistentPty.Service
  const directory = path.join(global.data, DIRECTORY)
  const projects = yield* fs.readDirectoryEntries(directory).pipe(
    Effect.map((entries) => entries.filter((entry) => entry.type === "Directory")),
    Effect.orElseSucceed(() => []),
  )
  const files = yield* Effect.forEach(
    projects,
    (project) =>
      fs.readDirectoryEntries(path.join(directory, project.name)).pipe(
        Effect.map((entries) =>
          entries.flatMap((entry) =>
            entry.type === "File" && ShellCapture.OUTPUT_FILE_PATTERN.test(entry.name)
              ? [path.join(directory, project.name, entry.name)]
              : [],
          ),
        ),
        Effect.orElseSucceed(() => []),
      ),
    { concurrency: 8 },
  )
  // Never starts the daemon. A running command keeps its file; a finished one whose file expired is forgotten below.
  const processes = new Map(
    (yield* pty.listPipes().pipe(Effect.orElseSucceed(() => []))).map((process) => [process.outputPath, process]),
  )
  yield* FileRetention.cleanup(
    fs,
    files.flat().filter((file) => processes.get(file)?.lifecycle.status !== "running"),
    RETENTION,
  )
  const cutoff = Date.now() - Duration.toMillis(RETENTION)
  yield* Effect.forEach(
    processes.values(),
    (process) =>
      Effect.gen(function* () {
        if (process.lifecycle.status === "running") return
        const stale = (process.exitedAt ?? process.startedAt) < cutoff
        if (!stale && (yield* fs.exists(process.outputPath).pipe(Effect.orElseSucceed(() => true)))) return
        yield* pty.terminatePipe(process.id).pipe(Effect.ignore)
      }),
    { concurrency: 8, discard: true },
  )
})

const cleanupNode = makeGlobalNode({
  name: "shell-output-cleanup",
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      // Runtimes without a local execution plane (such as workerd) have no host output directory and must not hold an
      // idle periodic timer open.
      const host = yield* EnvironmentHost.Service
      if (!host.available) return
      yield* cleanup().pipe(Effect.repeat(Schedule.spaced(Duration.hours(1))), Effect.forkScoped)
    }),
  ),
  deps: [EnvironmentHost.node, FSUtil.node, Global.node, PersistentPty.node],
})

export const daemonNode = makeGlobalNode({
  service: Daemon,
  layer: Layer.effect(
    Daemon,
    Effect.gen(function* () {
      const pty = yield* PersistentPty.Service
      const bus = yield* Bus.Service
      const scope = yield* Effect.scope
      const context = yield* Effect.context()
      const global = yield* Global.Service
      const places = new Map<
        string,
        { runs: Runs<PersistentPty.UnavailableError | PersistentPty.RequestError>; recovered: Deferred.Deferred<void> }
      >()
      // Fibers run with the server's context in its scope, so a Location closing never interrupts them.
      const fork = (effect: Effect.Effect<void>) =>
        effect.pipe(Effect.forkIn(scope, { startImmediately: true }), Effect.setContext(context))

      const wrapPipe = (info: PersistentPty.PipeInfo): CommandProcess => {
        let lines: number | undefined = info.lifecycle.status === "running" ? undefined : info.outputLines
        let err: string | undefined = info.lifecycle.status === "running" ? undefined : info.outputError
        return {
          pid: info.pid,
          startedAt: info.startedAt,
          output: ShellCapture.createFileStore({
            files: Environment.localFiles,
            storagePath: info.outputPath,
            retry: false,
            newlines: () => lines,
            writeError: () => err,
          }),
          store: (metadata) => pty.setPipeMetadata(info.id, metadata),
          wait: () =>
            pty.waitPipe(info.id).pipe(
              Effect.tap((exit) =>
                Effect.sync(() => {
                  lines = exit.outputLines
                  err = exit.outputError
                }),
              ),
            ),
          signal: (signal) => pty.signalPipe(info.id, signal),
          remove: () => pty.terminatePipe(info.id),
        }
      }

      const at = Effect.fnUntraced(function* (location: Location.Interface) {
        const key = `${location.directory}\0${location.workspaceID ?? ""}`
        const existing = places.get(key)
        if (existing) {
          yield* Deferred.await(existing.recovered)
          return existing.runs
        }
        const placed = makeRunPool({
          location,
          bus,
          fork,
          persistent: true,
          lost: "Command was killed: the process daemon stopped",
          start: (input) =>
            pty
              .createPipe({
                program: input.info.shell,
                args: input.args,
                cwd: input.info.cwd,
                env: input.env,
                groupID: location.project.id,
                outputPath: input.outputPath,
                metadata: input.metadata,
              })
              .pipe(Effect.map(wrapPipe)),
        })
        const entry = { runs: placed.runs, recovered: Deferred.makeUnsafe<void>() }
        places.set(key, entry)
        const outputDir = path.join(global.data, DIRECTORY, location.project.id)
        // Uninterruptible: the entry is shared, so a caller's interrupt must not leave it half recovered.
        yield* pty.listPipes().pipe(
          Effect.catch((error) =>
            Effect.logWarning("failed to list shell commands to recover", { error: error.message }).pipe(Effect.as([])),
          ),
          Effect.flatMap((pipes) =>
            placed.adopt(
              pipes.map((pipe) => ({ pipe, process: wrapPipe(pipe) })),
              outputDir,
            ),
          ),
          Effect.ensuring(Deferred.succeed(entry.recovered, undefined)),
          Effect.uninterruptible,
        )
        return placed.runs
      })

      return Daemon.of({
        at,
        watch: (effect) =>
          fork(effect.pipe(Effect.catch((error) => Effect.logError("shell watcher failed", { error })))).pipe(
            Effect.asVoid,
          ),
        handoffPrepared: pty.handoffPrepared,
      })
    }),
  ),
  deps: [Bus.node, Global.node, PersistentPty.node],
})

const layer = () =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const location = yield* Location.Service
      const global = yield* Global.Service
      const fs = yield* FSUtil.Service
      const shell = yield* ShellSelect.Service
      const environment = yield* Environment.Service
      const currentWorkingDirectory = yield* Environment.workingDirectoryResolver
      const hooks = yield* PluginHooks.Service
      const environments = yield* SessionEnvironment.Service
      const config = yield* Config.Service
      const daemon = yield* Daemon
      // Command fibers belong to the Location: closing it interrupts them, which releases (kills) their processes.
      const runFork = yield* FiberSet.makeRuntime()
      const outputDir = path.join(global.data, DIRECTORY, location.project.id)
      // Take local commands back before returning the service so session restart recovery sees them.
      const daemonRuns = environment.local && PersistentPty.available ? yield* daemon.at(location) : undefined

      // Sweep expired remote output files on spawn, at most hourly per target directory.
      const sweptRemoteDirs = new Map<string, number>()
      const scheduleRemoteSweep = (target: Environment.Interface, storagePath: string) => {
        const dir = target.path.dirname(storagePath)
        const key = `${target.id}\0${dir}`
        const now = Date.now()
        if (now - (sweptRemoteDirs.get(key) ?? -Infinity) < Duration.toMillis(Duration.hours(1))) return
        sweptRemoteDirs.set(key, now)
        const keep = new Set([
          target.path.basename(storagePath),
          ...spawned.runs.list().map((run) => `${run.info.id}.out`),
        ])
        runFork(ShellCapture.sweepRemoteOutputDir(target, dir, keep, RETENTION))
      }

      const stopGrace = yield* StopGrace
      const spawned = makeRunPool<AppProcess.AppProcessError, { readonly target: Environment.Interface }>({
        location,
        bus,
        fork: (effect) => Effect.sync(() => runFork(effect)),
        persistent: false,
        lost: "Command was killed",
        stopGrace,
        start: (input) => spawnProcess(runFork, input, scheduleRemoteSweep),
      })
      yield* Effect.addFinalizer(() => spawned.teardown)

      const locateRun = Effect.fnUntraced(function* (
        id: Shell.ID,
      ): Effect.fn.Return<
        { run: Run; pool: Pick<Runs<never>, "timeout" | "stop" | "remove" | "release"> },
        NotFoundError
      > {
        const local = spawned.runs.get(id)
        if (local) return { run: local, pool: spawned.runs }
        const hosted = daemonRuns?.get(id)
        if (hosted && daemonRuns) return { run: hosted, pool: daemonRuns }
        return yield* new NotFoundError({ id })
      })

      const withRun = <A, E>(
        id: Shell.ID,
        use: (run: Run, pool: Pick<Runs<never>, "timeout" | "stop" | "remove" | "release">) => Effect.Effect<A, E>,
      ) =>
        Effect.gen(function* () {
          const found = yield* locateRun(id)
          yield* annotate(found.run.info)
          return yield* use(found.run, found.pool)
        })

      const get = Effect.fn("Shell.get")((id: Shell.ID) => withRun(id, (run) => Effect.succeed(run.info)))

      const wait = Effect.fn("Shell.wait")((id: Shell.ID) =>
        withRun(id, (run) => Deferred.await(run.done).pipe(Effect.tap(annotate))),
      )

      const output = Effect.fnUntraced(function* (id: Shell.ID, input?: Shell.OutputInput) {
        const run = (yield* locateRun(id)).run
        const cursor = input?.cursor ?? 0
        const limit = input?.limit ?? 65536
        const running = run.info.status === "running"
        const known = run.process.output.knownSize?.()
        if (known !== undefined && cursor >= known) return { output: "", cursor: known, size: known, truncated: false }
        const start = Math.max(0, cursor)
        if (limit <= 0) {
          if (known !== undefined) return { output: "", cursor: start, size: known, truncated: false }
          const sliced = yield* run.process.output.slice(0, 0)
          if (sliced.unreadable) {
            const end = start >= Number.MAX_SAFE_INTEGER ? sliced.size : start
            return { output: "", cursor: end, size: end, truncated: false }
          }
          return {
            output: "",
            cursor: cursor >= sliced.size ? sliced.size : start,
            size: sliced.size,
            truncated: false,
          }
        }
        // A UTF-8 character can straddle either edge by up to three bytes.
        const offset = Math.max(0, start - 3)
        const want = start - offset + limit + 3
        const sliced = yield* run.process.output.slice(
          offset,
          known === undefined ? want : Math.min(want, known - offset),
        )
        if (sliced.unreadable) {
          const end =
            known !== undefined ? Math.min(start, known) : start >= Number.MAX_SAFE_INTEGER ? sliced.size : start
          return { output: "", cursor: end, size: end, truncated: false }
        }
        const size = sliced.size
        if (cursor >= size) return { output: "", cursor: size, size, truncated: false }
        const bytes = sliced.bytes
        const from = start - offset
        const to = Math.min(bytes.length, from + limit)
        const first = ToolOutput.splitCharacter(bytes, from, running)?.end ?? from
        const last = ToolOutput.splitCharacter(bytes, to, running)
        const end = last && last.start === first && last.end !== undefined ? last.end : (last?.start ?? to)
        return {
          output: bytes.toString("utf8", first, end),
          cursor: offset + Math.max(first, end),
          size,
          truncated: false,
        }
      })

      const result = Effect.fn("Shell.result")(function* (started: Shell.Info, options?: ResultOptions) {
        yield* annotate(started)
        const info = yield* (
          options?.wait === undefined
            ? wait(started.id)
            : Effect.timeoutOrElse(wait(started.id), {
                duration: options.wait,
                orElse: () => get(started.id),
              })
        ).pipe(
          Effect.catchTag("Shell.NotFoundError", () =>
            Effect.succeed({ ...started, status: "killed" as const, time: { ...started.time, completed: Date.now() } }),
          ),
        )
        yield* annotate(info)
        const capture = yield* Effect.gen(function* () {
          const limits = Config.latest(yield* config.entries(), "tool_output")
          const maxLines =
            options?.maxLines === null ? undefined : (options?.maxLines ?? limits?.max_lines ?? ToolOutput.MAX_LINES)
          const configuredBytes = limits?.max_bytes
          const requestedBytes =
            options?.maxBytes !== undefined && configuredBytes !== undefined
              ? Math.max(options.maxBytes, configuredBytes)
              : (options?.maxBytes ?? configuredBytes ?? ToolOutput.MAX_BYTES)
          const maxBytes = Math.min(requestedBytes, ShellCapture.MAX_RESULT_BYTES)
          const run = (yield* locateRun(info.id)).run
          const store = run.process.output
          const written = yield* store.size()
          // Output within the byte limit is read once; longer output only at its two ends.
          const all = written <= maxBytes + 3 ? yield* store.read(0, written) : undefined
          // A running command can stop mid-character; the rest of it is still to come, so leave it out.
          const running = run.info.status === "running"
          const size = running
            ? yield* Effect.gen(function* () {
                const ending = all ?? (yield* store.read(Math.max(0, written - 4), Math.min(written, 4)))
                return (
                  written -
                  ending.length +
                  (ToolOutput.splitCharacter(ending, ending.length, true)?.start ?? ending.length)
                )
              })
            : written
          const whole = all && size <= maxBytes ? all.subarray(0, size) : undefined
          const formatStoppedEarly = () => {
            const outputError = store.error()
            return outputError ? `\n\n[output file ${info.file} stopped early: ${outputError}]` : ""
          }
          const killed = run.killed ? { killed: run.killed } : {}
          if (
            whole &&
            (maxLines === undefined ||
              ToolOutput.newlinesIn(whole) + (whole.at(-1) === 10 || whole.length === 0 ? 0 : 1) <= maxLines)
          ) {
            const stoppedEarly = formatStoppedEarly()
            const text = whole.toString("utf8")
            // One blank line before the notice, whether or not the output ended with a newline.
            const shown = stoppedEarly && text.endsWith("\n") ? text.slice(0, -1) : text
            return { output: shown ? `${shown}${stoppedEarly}` : stoppedEarly.trimStart(), truncated: false, ...killed }
          }
          const newlines =
            store.newlines() ?? (whole ? ToolOutput.newlinesIn(whole) : yield* countNewlines(store, size))
          // Each end is read with up to 3 bytes more, to cut on whole characters and see the line breaks next to the cut.
          const tailFrom = Math.max(0, size - Math.floor(maxBytes / 2) - 3)
          const endsRead = whole
            ? [whole, whole.subarray(tailFrom)]
            : yield* Effect.all(
                [store.read(0, Math.min(size, Math.ceil(maxBytes / 2) + 3)), store.read(tailFrom, size - tailFrom)],
                { concurrency: "unbounded" },
              )
          const head = endsRead[0]!
          const tail = endsRead[1]!
          const stoppedEarly = formatStoppedEarly()
          const ends = ToolOutput.keepEnds(head, tail, tailFrom, size, maxBytes, maxLines)
          const total =
            newlines === undefined || (size > 0 && tail.length === 0)
              ? undefined
              : newlines + (tail.at(-1) === 10 ? 0 : 1)
          return {
            output:
              [
                ends.start.toString(),
                ToolOutput.cutNote(ends, total, `full output saved to ${info.file}`),
                ends.end.toString(),
              ]
                .filter((part) => part !== "")
                .map((part) => part.replace(/\r?\n$/, ""))
                .join("\n\n") + stoppedEarly,
            truncated: true,
            ...killed,
          }
        }).pipe(Effect.catchTag("Shell.NotFoundError", () => Effect.succeed(undefined)))
        return { info, capture }
      })

      const create = Effect.fn("Shell.create")(function* <E = never, R = never>(
        input: CreateInput,
        before?: (input: ShellCreateBefore) => Effect.Effect<void, E, R>,
      ) {
        const sessionID = input.metadata?.sessionID
        const workingDirectory = yield* currentWorkingDirectory
        const target = input.environment ?? workingDirectory.environment
        const baseEnv = target.local
          ? ((Schema.is(SessionSchema.ID)(sessionID) ? yield* environments.get(sessionID) : undefined) ?? process.env)
          : undefined
        const cwdBase = workingDirectory.environment.id === target.id ? workingDirectory.absolute : location.directory
        const invocation: ShellCreateBefore = {
          command: input.command,
          cwd: input.cwd ?? cwdBase,
          timeout: input.timeout ?? 0,
          shell: target.shell ?? input.shell ?? (yield* shell.resolve({ priority: "config" })),
          env: sanitizeChildProcessEnv({ ...baseEnv, ...NON_INTERACTIVE_ENV }),
        }
        yield* hooks.trigger("shell", "create.before", invocation)
        if (before) yield* before(invocation)
        // SEC-1 : purger à nouveau après les hooks afin qu'aucun plugin ne puisse
        // réinjecter le JWT mAI ou un secret serveur dans un sous-processus shell.
        invocation.env = sanitizeChildProcessEnv(invocation.env)
        if (target.local) invocation.cwd = path.resolve(cwdBase, invocation.cwd)

        const id = Shell.ID.ascending()
        const args = ShellSelect.args(invocation.shell, invocation.command)
        const storagePath = target.local
          ? path.join(outputDir, `${id}.out`)
          : yield* ShellCapture.remoteStoragePath(target, invocation.cwd, location.project.id, id)
        // Created per command on local hosts: the directory can be removed while the Location stays open.
        if (target.local) {
          yield* fs
            .ensureDir(outputDir)
            .pipe(Effect.mapError((cause) => new AppProcess.AppProcessError({ command: invocation.command, cause })))
          if (process.platform !== "win32") yield* fs.chmod(outputDir, 0o700).pipe(Effect.ignore)
        }

        // Prefix output paths outside the Location's or session's current environment so `read` resolves them on the
        // environment that actually holds the file.
        const file =
          target.id !== environment.id || target.id !== workingDirectory.environment.id
            ? EnvironmentPath.format(target.id, storagePath)
            : storagePath

        const info: Info = {
          id,
          status: "running",
          command: invocation.command,
          cwd: invocation.cwd,
          shell: invocation.shell,
          file,
          metadata: input.metadata ?? {},
          time: { started: Date.now() },
        }
        yield* annotate(info)

        const baseInput: RunCreateInput = {
          info,
          args,
          env: Object.fromEntries(
            Object.entries(invocation.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
          ),
          timeout: invocation.timeout,
          toolCall: input.toolCall,
          waited: input.waited === true,
          retain: input.retain,
          outputPath: storagePath,
        }

        if (daemonRuns && target.local) {
          return yield* daemonRuns.create(baseInput).pipe(
            Effect.catchTags({
              "PersistentPty.UnavailableError": (error) =>
                Effect.logWarning("process daemon unavailable; spawning shell command instead", {
                  error: error.message,
                }).pipe(Effect.andThen(spawned.runs.create({ ...baseInput, target }))),
              // The daemon may have run it: never run it again here.
              "PersistentPty.RequestError": (cause) =>
                Effect.fail(new AppProcess.AppProcessError({ command: invocation.command, cause })),
            }),
          )
        }

        return yield* spawned.runs.create({ ...baseInput, target })
      })

      return Service.of({
        create,
        list: Effect.fn("Shell.list")(() =>
          Effect.sync(() =>
            [...spawned.runs.list(), ...(daemonRuns?.list() ?? [])]
              .filter((run) => run.info.status === "running")
              .map((run) => run.info),
          ),
        ),
        get,
        wait,
        result,
        timeout: Effect.fn("Shell.timeout")((id: Shell.ID, duration: number) =>
          withRun(id, (run, pool) => pool.timeout(run, duration).pipe(Effect.as(run.info))),
        ),
        stop: Effect.fn("Shell.stop")((id: Shell.ID, reason: StopReason) =>
          withRun(id, (run, pool) => pool.stop(run, reason).pipe(Effect.as(run.info))),
        ),
        byToolCall: Effect.fn("Shell.byToolCall")((call: ToolCall) =>
          Effect.sync(
            () =>
              daemonRuns
                ?.list()
                .find(
                  (run) =>
                    run.toolCall?.sessionID === call.sessionID &&
                    run.toolCall.assistantMessageID === call.assistantMessageID &&
                    run.toolCall.callID === call.callID,
                )?.info,
          ),
        ),
        output,
        remove: Effect.fn("Shell.remove")((id: Shell.ID) => withRun(id, (_run, pool) => pool.remove(id))),
        release: Effect.fn("Shell.release")((id: Shell.ID) => withRun(id, (_run, pool) => pool.release(id))),
        watch: daemon.watch,
        handoffPrepared: (id) => daemonRuns?.get(id) !== undefined && daemon.handoffPrepared(),
      })
    }),
  )

export const node = makeLocationNode({
  service: Service,
  layer: layer(),
  deps: [
    Bus.node,
    Location.node,
    Global.node,
    FSUtil.node,
    ShellSelect.node,
    Environment.node,
    PluginHooks.node,
    SessionEnvironment.node,
    Config.node,
    daemonNode,
    cleanupNode,
  ],
})

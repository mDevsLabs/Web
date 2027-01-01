import { CrossSpawnSpawner } from "@mdevs/mai-util/cross-spawn-spawner"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Deferred, Duration, Effect, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { randomBytes } from "node:crypto"
import { selfCommand } from "../util/process"

const Ready = Schema.Struct({ url: Schema.String })
const decodeReady = Schema.decodeUnknownPromise(Schema.fromJsonString(Ready))

type Options = {
  readonly command?: ReadonlyArray<string>
  /** How long to wait for the server's ready line before giving up. */
  readonly readyTimeout?: Duration.Input
}

const startupDirectory = process.cwd()

function command(password: string, options: Options) {
  const [executable, ...args] = options.command ?? selfCommand()
  if (!executable) throw new Error("Impossible de résoudre la commande du serveur autonome")
  return ChildProcess.make(executable, args, {
    cwd: startupDirectory,
    // Explicit entry wins over anything inherited, so a user-exported
    // MAI_CODE_PASSWORD cannot shadow the child's lease credential.
    env: {
      MAI_CODE_INTERNAL_SERVER_MODE: "stdio",
      MAI_CODE_INTERNAL_SERVER_PORT: "0",
      MAI_CODE_PASSWORD: password,
    },
    extendEnv: true,
    // The server treats EOF on this pipe as the end of its ownership lease.
    // The OS closes it even when the TUI is killed before Effect finalizers run.
    stdin: "pipe",
    stderr: process.env.MAI_CODE_PRINT_LOGS === "1" ? "inherit" : "ignore",
    killSignal: "SIGTERM",
    forceKillAfter: "3 seconds",
  })
}

const makeEndpoint = Effect.fn("cli.standalone.endpoint")(
  function* (options: Options) {
    const password = randomBytes(32).toString("base64url")
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const proc = yield* spawner.spawn(command(password, options))
    const readyLine = yield* Deferred.make<string, Error>()
    // Keep draining stdout after readiness so later server writes cannot hit EPIPE.
    yield* proc.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) => Deferred.succeed(readyLine, line)),
      Effect.ensuring(
        Deferred.fail(readyLine, new Error("Le serveur autonome s’est arrêté avant d’indiquer qu’il est prêt")),
      ),
      Effect.forkScoped,
    )
    // A child that stalls without exiting would otherwise leave the caller waiting forever.
    const timeout = Duration.fromInputUnsafe(options.readyTimeout ?? "60 seconds")
    const output = yield* Deferred.await(readyLine).pipe(
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () =>
          Effect.fail(
            new Error(
              `Standalone server did not report readiness within ${Duration.format(timeout)}; ` +
                "set MAI_CODE_PRINT_LOGS=1 to see its logs",
            ),
          ),
      }),
    )
    const ready = yield* Effect.tryPromise(() => decodeReady(output))
    return {
      url: ready.url,
      auth: { type: "basic" as const, username: "mai", password },
      pid: proc.pid,
      exited: proc.exitCode,
    }
  },
  Effect.provide(LayerNode.compile(CrossSpawnSpawner.node)),
)

export function start(options: Options = {}) {
  return makeEndpoint(options)
}

export * as Standalone from "./standalone"

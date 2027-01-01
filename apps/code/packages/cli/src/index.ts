#!/usr/bin/env bun

import { ensurePluginRuntime } from "@mdevs/mai-plugin/runtime"
import { readSessionTokenFromHandoff, sanitizeThirdPartyProviderEnv, setInMemoryMaiSessionToken } from "@mdevs/mai-auth"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { spawnSync } from "node:child_process"
import { Cause, Effect } from "effect"
import { defaultTeardown, getErrorReported } from "effect/Runtime"
import { Commands } from "./commands/commands"
import { Runtime } from "./framework/runtime"
import { Observability } from "@mdevs/mai-util/observability"
import { Updater, cleanupStaleUpgradeBackups, consumePendingCliRestart } from "./services/updater"
import { MAI_CODE_ARTIFACT, MAI_CODE_CHANNEL, MAI_CODE_LOCAL, MAI_CODE_VERSION } from "./version"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Global } from "@mdevs/mai-util/global"
import { AppProcess } from "@mdevs/mai-util/process"
import { Config } from "./config"
import { Npm } from "@mdevs/mai-util/npm"
import { EffectFlock } from "@mdevs/mai-util/effect-flock"
import { Heap } from "./heap"
import { CpuProfile } from "./cpu-profile"
import { ShutdownDeadline } from "./shutdown-deadline"

// Sur un binaire compilé (non local), figer le canal et MAI_CODE_LOCAL afin qu'aucune
// variable d'environnement utilisateur ne puisse activer le mode dev (`dev-api.json`).
if (!MAI_CODE_LOCAL) {
  process.env.MAI_CODE_CHANNEL = MAI_CODE_CHANNEL
  process.env.MAI_CODE_LOCAL = "0"
} else {
  process.env.MAI_CODE_CHANNEL ??= MAI_CODE_CHANNEL
  process.env.MAI_CODE_LOCAL ??= "1"
}

// Keep requests to the local service off any proxy. Bun reads lowercase `no_proxy` alone whenever it is set, so both
// spellings get the same merged list.
const noProxy = [
  ...new Set(
    [process.env.NO_PROXY, process.env.no_proxy, "127.0.0.1,localhost,::1"].flatMap((value) =>
      (value ?? "").split(",").flatMap((entry) => entry.trim() || []),
    ),
  ),
].join(",")

process.env.NO_PROXY = noProxy
process.env.no_proxy = noProxy

// The pane's OSC 7577 program resume token must not reach any child: the service, shells or session environments.
delete process.env.OSC7577_TOKEN

// Supprimer toute clé API fournisseur tierce héritée de l'environnement parent : seul le compte mAI est autorisé.
sanitizeThirdPartyProviderEnv(process.env)

// Absorber un éventuel handoff JWT depuis mAI Desktop en mémoire uniquement
// (SEC-1 : jamais laissé dans process.env.MAI_SESSION_TOKEN pour les sous-processus).
const handoffSession = readSessionTokenFromHandoff({ argv: process.argv.slice(2), env: process.env })
if (handoffSession.valid && handoffSession.token) {
  setInMemoryMaiSessionToken(handoffSession.token)
}
delete process.env.MAI_SESSION_TOKEN

const cleanArgv: string[] = [process.argv[0] ?? "bun", process.argv[1] ?? "mai"]
const incomingArgs = process.argv.slice(2)
for (let i = 0; i < incomingArgs.length; i += 1) {
  const arg = incomingArgs[i] ?? ""
  if (arg === "--mai-session-token-file") {
    i += 1
    continue
  }
  if (arg.startsWith("--mai-session-token-file=")) continue
  if (arg.startsWith("--workspace=")) {
    const dir = arg.slice("--workspace=".length).trim()
    if (dir) cleanArgv.push(dir)
    continue
  }
  cleanArgv.push(arg)
}
process.argv = cleanArgv

ensurePluginRuntime()
cleanupStaleUpgradeBackups()

if (process.env.MAI_CODE_SSH_ASKPASS_PORT) {
  const { askpass } = await import("./ssh-askpass")
  process.exit(await Effect.runPromise(askpass.pipe(Effect.provide(NodeServices.layer))))
}

// Démarrage interne du pont headless (service d'arrière-plan ou mode stdio
// privé) sans exposer de commande publique `mai serve` ni ses options.
const internalServerMode = process.env.MAI_CODE_INTERNAL_SERVER_MODE
if (internalServerMode === "service" || internalServerMode === "stdio") {
  delete process.env.MAI_CODE_INTERNAL_SERVER_MODE
  const rawPort = process.env.MAI_CODE_INTERNAL_SERVER_PORT
  delete process.env.MAI_CODE_INTERNAL_SERVER_PORT
  const parsedPort = rawPort !== undefined && rawPort !== "" ? Number(rawPort) : undefined
  const { ServerProcess } = await import("./server-process")
  const exit = await Effect.runPromiseExit(
    Effect.gen(function* () {
      yield* Heap.listen
      yield* CpuProfile.listen
      yield* ShutdownDeadline.install()
      return yield* ServerProcess.run({
        mode: internalServerMode,
        port: Number.isInteger(parsedPort) ? parsedPort : undefined,
      })
    }).pipe(
      Effect.provide(
        LayerNode.compile(LayerNode.group([Global.node, AppProcess.node]), {
          replacements: [
            Global.node.replace(
              Global.layerWith(process.env.MAI_CODE_CONFIG_DIR ? { config: process.env.MAI_CODE_CONFIG_DIR } : {}),
            ),
          ],
        }),
      ),
      Effect.provide(
        Observability.layer({
          endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
          headers: process.env.OTEL_EXPORTER_OTLP_HEADERS,
          client: process.env.MAI_CODE_CLIENT ?? MAI_CODE_ARTIFACT,
          version: MAI_CODE_VERSION,
          channel: MAI_CODE_CHANNEL,
        }),
      ),
      Effect.provide(NodeServices.layer),
      Effect.scoped,
    ),
  )
  if (exit._tag === "Failure") {
    process.stderr.write(`${Cause.pretty(exit.cause)}\n`)
    process.exit(1)
  }
  process.exit(0)
}

let terminated = false

// `service set <key> <value>` and `service set env <name> <value>` carry secrets such as the password; keep
// values out of the logged arguments. Flags and their values may come first, so find the pair anywhere.
const args = process.argv.slice(2)
const { requiresCliMaiAuthentication, resolveActiveCliSession } = await import(
  "./commands/handlers/auth/mai-cli-client"
)
if (requiresCliMaiAuthentication(args)) {
  const activeSession = resolveActiveCliSession(process.env)
  if (!activeSession && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    process.stderr.write(
      "Authentification mAI requise pour lancer mAICLI. Exécutez d’abord « mai login » ou connectez-vous via mAI Desktop.\n",
    )
    process.exit(1)
  }
}
const set = args.findIndex((arg, index) => arg === "service" && args[index + 1] === "set")
const kept = set === -1 ? args.length : set + (args[set + 2] === "env" ? 4 : 3)
const secret = ["--answer", "--header", "--env", "--data", "-H", "-d", "--H", "--d"]
const urls = ["--url", "--server"]
const loggedUrl = (url: string) => url.replace(/\?.*$/s, "?<redacted>").replace(/^((?:[^/?]*:\/\/)?)[^/?]*@/, "$1")
const loggedArgs = args.map((arg, index) => {
  const previous = args[index - 1] ?? ""
  if (index >= kept || secret.includes(previous)) return "<redacted>"
  if (urls.includes(previous)) return loggedUrl(arg)
  const equals = arg.indexOf("=")
  const flag = arg.slice(0, equals)
  if (equals > 0 && secret.includes(flag)) return `${flag}=<redacted>`
  if (equals > 0 && urls.includes(flag)) return `${flag}=${loggedUrl(arg.slice(equals + 1))}`
  return arg
})

const Handlers = Runtime.handlers(Commands, {
  $: () => import("./commands/handlers/default"),
  upgrade: () => import("./commands/handlers/upgrade"),
  uninstall: () => import("./commands/handlers/uninstall"),
  acp: () => import("./commands/handlers/acp"),
  api: () => import("./commands/handlers/api"),
  auth: {
    list: () => import("./commands/handlers/auth/list"),
    login: () => import("./commands/handlers/auth/login"),
    register: () => import("./commands/handlers/auth/register"),
    logout: () => import("./commands/handlers/auth/logout"),
    whoami: () => import("./commands/handlers/auth/whoami"),
    usage: () => import("./commands/handlers/auth/usage"),
  },
  login: () => import("./commands/handlers/auth/login"),
  register: () => import("./commands/handlers/auth/register"),
  logout: () => import("./commands/handlers/auth/logout"),
  whoami: () => import("./commands/handlers/auth/whoami"),
  usage: () => import("./commands/handlers/auth/usage"),
  debug: {
    agents: () => import("./commands/handlers/debug/agents"),
    config: () => import("./commands/handlers/debug/config"),
    "heap-dump": () => import("./commands/handlers/debug/heap-dump"),
    paths: () => import("./commands/handlers/debug/paths"),
  },
  mcp: {
    list: () => import("./commands/handlers/mcp/list"),
    add: () => import("./commands/handlers/mcp/add"),
    templates: () => import("./commands/handlers/mcp/templates"),
    install: () => import("./commands/handlers/mcp/install"),
    enable: () => import("./commands/handlers/mcp/enable"),
    disable: () => import("./commands/handlers/mcp/disable"),
    remove: () => import("./commands/handlers/mcp/remove"),
    auth: () => import("./commands/handlers/mcp/auth"),
    logout: () => import("./commands/handlers/mcp/logout"),
  },
  plugin: {
    list: () => import("./commands/handlers/plugin/list"),
    add: () => import("./commands/handlers/plugin/add"),
    enable: () => import("./commands/handlers/plugin/enable"),
    disable: () => import("./commands/handlers/plugin/disable"),
    check: () => import("./commands/handlers/plugin/check"),
    update: () => import("./commands/handlers/plugin/update"),
    remove: () => import("./commands/handlers/plugin/remove"),
  },
  skill: {
    list: () => import("./commands/handlers/skill/list"),
    templates: () => import("./commands/handlers/skill/templates"),
    install: () => import("./commands/handlers/skill/install"),
    enable: () => import("./commands/handlers/skill/enable"),
    disable: () => import("./commands/handlers/skill/disable"),
    remove: () => import("./commands/handlers/skill/remove"),
  },
  models: () => import("./commands/handlers/models"),
  stats: () => import("./commands/handlers/stats"),
  appareils: () => import("./commands/handlers/appareils-cmd"),
  dossiers: () => import("./commands/handlers/dossiers-cmd"),
  conversations: () => import("./commands/handlers/conversations-cmd"),
  plugins: () => import("./commands/handlers/plugins-cmd"),
  run: () => import("./commands/handlers/run"),
  machine: {
    add: () => import("./commands/handlers/machine/add"),
    list: () => import("./commands/handlers/machine/list"),
    remove: () => import("./commands/handlers/machine/remove"),
    update: () => import("./commands/handlers/machine/update"),
  },
  reload: () => import("./commands/handlers/reload"),
  session: {
    list: () => import("./commands/handlers/session/list"),
    delete: () => import("./commands/handlers/session/delete"),
    export: () => import("./commands/handlers/session/export"),
    import: () => import("./commands/handlers/session/import"),
  },
  service: {
    start: () => import("./commands/handlers/service/start"),
    restart: () => import("./commands/handlers/service/restart"),
    status: () => import("./commands/handlers/service/status"),
    stop: () => import("./commands/handlers/service/stop"),
    get: () => import("./commands/handlers/service/get"),
    set: () => import("./commands/handlers/service/set"),
    unset: () => import("./commands/handlers/service/unset"),
  },
  dev: {
    api: () => import("./commands/handlers/dev/api"),
    status: () => import("./commands/handlers/dev/status"),
    sync: () => import("./commands/handlers/dev/sync"),
    commands: () => import("./commands/handlers/dev/commands"),
  },
})

Effect.gen(function* () {
  yield* Heap.listen
  yield* CpuProfile.listen
  yield* ShutdownDeadline.install()
  // runMain reports every signal interruption as 130; remember a SIGTERM so the exit code is 143.
  process.once("SIGTERM", () => {
    terminated = true
  })
  const runFork = Effect.runForkWith(yield* Effect.context<never>())
  const uncaughtException = (cause: Error, origin: "uncaughtException" | "unhandledRejection") => {
    runFork(Effect.logError("uncaught exception", { cause, origin }))
  }
  const unhandledRejection = (cause: unknown) => {
    runFork(Effect.logError("unhandled rejection", { cause }))
  }
  process.on("uncaughtException", uncaughtException)
  process.on("unhandledRejection", unhandledRejection)
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      process.off("uncaughtException", uncaughtException)
      process.off("unhandledRejection", unhandledRejection)
    }),
  )
  yield* Effect.logInfo("cli starting", {
    version: MAI_CODE_VERSION,
    channel: MAI_CODE_CHANNEL,
    local: MAI_CODE_LOCAL,
    args: loggedArgs,
  })
  const { ensureCliMaiAuthenticated, requiresCliMaiAuthentication } = yield* Effect.promise(
    () => import("./commands/handlers/auth/mai-cli-client"),
  )
  if (requiresCliMaiAuthentication(args)) {
    yield* ensureCliMaiAuthenticated()
  }
  return yield* Runtime.run(Commands, Handlers, { version: MAI_CODE_VERSION })
}).pipe(
  Effect.catchCause((cause) =>
    Effect.logError("cli process failed", {
      cause,
      args: loggedArgs,
    }).pipe(Effect.andThen(Effect.failCause(cause))),
  ),
  Effect.annotateLogs({ role: "cli" }),
  Effect.provide(Config.layer),
  Effect.provide(Updater.layer),
  Effect.provide(
    LayerNode.compile(LayerNode.group([Global.node, AppProcess.node, Npm.node, EffectFlock.node]), {
      replacements: [
        Global.node.replace(
          Global.layerWith(process.env.MAI_CODE_CONFIG_DIR ? { config: process.env.MAI_CODE_CONFIG_DIR } : {}),
        ),
      ],
    }),
  ),
  Effect.provide(
    Observability.layer({
      endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
      headers: process.env.OTEL_EXPORTER_OTLP_HEADERS,
      client: process.env.MAI_CODE_CLIENT ?? MAI_CODE_ARTIFACT,
      version: MAI_CODE_VERSION,
      channel: MAI_CODE_CHANNEL,
    }),
  ),
  Effect.provide(NodeServices.layer),
  Effect.scoped,
  // runMain's default reporter logs the fatal cause to stdout. Write it to stderr instead: the
  // desktop and `Service.ensure` only capture stderr from `serve --service`, so this is the only
  // channel through which a startup failure's reason reaches the user.
  Effect.tapCause((cause) =>
    Effect.sync(() => {
      if (Cause.hasInterruptsOnly(cause)) return
      if (!getErrorReported(Cause.squash(cause))) return
      process.stderr.write(Cause.pretty(cause) + "\n")
    }),
  ),
  NodeRuntime.runMain({
    disableErrorReporting: true,
    teardown: (exit) =>
      defaultTeardown(exit, (code) => {
        // Commands report failures through process.exitCode.
        const status = code === 0 ? (process.exitCode ?? 0) : code === 130 && terminated ? 143 : code
        const restartSpec = status === 0 ? consumePendingCliRestart() : undefined
        if (restartSpec) {
          const restarted = spawnSync(restartSpec.command, [...restartSpec.args], {
            stdio: "inherit",
            env: process.env,
          })
          process.exit(restarted.status ?? 0)
        }
        // process.exit drops output still queued for a pipe; ending the streams waits for it.
        void Promise.all(
          [process.stdout, process.stderr].map((stream) => new Promise<void>((resolve) => stream.end(() => resolve()))),
        ).then(() => process.exit(status))
      }),
  }),
)

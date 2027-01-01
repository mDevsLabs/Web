import fs from "node:fs"
import path from "node:path"
import { getMaiCodeApiBase, shouldRestartLocalServiceForDevApiChange } from "@mdevs/mai-auth"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Global } from "@mdevs/mai-util/global"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { Config } from "../../config"
import { Context, Effect, FileSystem, Option, Queue, Schedule, Semaphore } from "effect"
import { CliError } from "effect/cli"
import { ServerConnection } from "../../services/server-connection"
import { ServiceConfig } from "../../services/service-config"
import { flushOfflineSyncQueue } from "../../services/sync-queue"
import { Updater, buildCliRestartSpec, schedulePendingCliRestart } from "../../services/updater"
import { UpdatePreflight } from "../../services/update-preflight"
import { Npm } from "@mdevs/mai-util/npm"
import {
  MAI_CODE_ARTIFACT,
  MAI_CODE_CHANNEL,
  MAI_CODE_HIGHLIGHTS,
  MAI_CODE_LOCAL,
  MAI_CODE_VERSION,
} from "../../version"
import { Env } from "../../env"
import { Service } from "@mdevs/mai-client/effect/service"
import { MaiCode } from "@mdevs/mai-client/promise"
import { findSession } from "../../session-target"
import { errorMessage } from "../../util/error"
import { resolveActiveCliSession } from "./auth/mai-cli-client"

/**
 * En mode développement local (`bun dev`), détecte si les fichiers sources du
 * serveur local ont été modifiés après le démarrage du service d'arrière-plan
 * afin de le redémarrer automatiquement au lieu de réutiliser une ancienne instance.
 */
function shouldRestartLocalServiceForSourceChange(registrationFilePath: string): boolean {
  try {
    if (!fs.existsSync(registrationFilePath)) return false
    const serviceStartedMs = fs.statSync(registrationFilePath).mtimeMs
    const repoPackagesDir = path.resolve(import.meta.dirname, "../../../..")
    const watchedFiles = [
      path.join(repoPackagesDir, "server/src/mai-auth-routes.ts"),
      path.join(repoPackagesDir, "server/src/mai-auth-routes/helpers.ts"),
      path.join(repoPackagesDir, "server/src/mai-auth-routes/device-routes.ts"),
      path.join(repoPackagesDir, "server/src/remote-routes.ts"),
      path.join(repoPackagesDir, "server/src/routes.ts"),
      path.join(repoPackagesDir, "server/src/process.ts"),
      path.join(repoPackagesDir, "server/src/cors.ts"),
      path.join(repoPackagesDir, "server/src/remote-runner.ts"),
      path.join(repoPackagesDir, "core/src/plugin/provider/mai.ts"),
      path.join(repoPackagesDir, "auth/src/models.ts"),
      path.join(repoPackagesDir, "cli/src/server-process.ts"),
      path.join(repoPackagesDir, "cli/src/services/remote-tunnel.ts"),
      path.join(repoPackagesDir, "auth/src/api-base.ts"),
    ]
    return watchedFiles.some((filePath) => {
      try {
        return fs.existsSync(filePath) && fs.statSync(filePath).mtimeMs > serviceStartedMs
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}

export default Runtime.handler(Commands, (input) =>
  Effect.gen(function* () {
    const requestedModes = [
      input.agent ? ("build" as const) : null,
      input.plan ? ("plan" as const) : null,
      input.chat ? ("chat" as const) : null,
    ].filter((mode): mode is "build" | "plan" | "chat" => mode !== null)
    if (requestedModes.length > 1) {
      return yield* new CliError.ShowHelp({
        commandPath: [Commands.name],
        errors: [
          new CliError.ValidationError({
            message: "Les options --agent, --plan et --chat ne peuvent pas être combinées.",
          }),
        ],
      })
    }
    const requestedAgent = requestedModes[0]
    const requestedDirectory = Option.getOrUndefined(input.directory)
    const requestedServer = Option.getOrUndefined(input.server)
    let initialPrompt = Option.getOrUndefined(input.prompt)
    if (requestedDirectory !== undefined) {
      const isDirectory = yield* FileSystem.FileSystem.pipe(
        Effect.flatMap((fileSystem) => fileSystem.stat(requestedDirectory)),
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )
      if (isDirectory) {
        process.chdir(requestedDirectory)
      } else if (!initialPrompt && /\s/.test(requestedDirectory.trim())) {
        // CLI-D18 : `mai "fais ceci"` transmet le prompt direct à l'interface CLI.
        initialPrompt = requestedDirectory.trim()
      } else {
        // `mai logn` ressemble davantage à une commande mal orthographiée qu'à un dossier.
        return yield* new CliError.ShowHelp({
          commandPath: [Commands.name],
          errors: [
            new CliError.ValidationError({ message: `Aucun dossier ni commande nommé « ${requestedDirectory} »` }),
          ],
        })
      }
    }
    const activeSession = resolveActiveCliSession(process.env)
    if (activeSession?.token) {
      const apiBase = getMaiCodeApiBase(process.env)
      // Rattrapage silencieux de la file de synchronisation (non bloquant).
      void flushOfflineSyncQueue({ apiBase, token: activeSession.token }).catch(() => undefined)
    }
    const preflight = UpdatePreflight.make()
    yield* Effect.addFinalizer(() => Effect.promise(() => preflight.close()))
    const serviceStarts = yield* Queue.unbounded<{
      readonly reason: "missing" | "version-mismatch"
      readonly previousVersion?: string
    }>()
    yield* Queue.take(serviceStarts).pipe(
      Effect.flatMap((event) => Effect.logInfo("background service starting", event)),
      Effect.forever,
      Effect.forkScoped,
    )
    const registrationFile =
      requestedServer === undefined && !input.standalone ? yield* ServiceConfig.registrationFile() : undefined
    if (MAI_CODE_LOCAL && registrationFile) {
      if (shouldRestartLocalServiceForDevApiChange(process.env, registrationFile)) {
        process.stderr.write("Redémarrage du serveur d’arrière-plan (URL d’API dev modifiée)…\n")
        yield* Service.stop({ file: registrationFile }).pipe(Effect.ignore)
      } else if (shouldRestartLocalServiceForSourceChange(registrationFile)) {
        process.stderr.write("Redémarrage du serveur d’arrière-plan (sources serveur locales modifiées)…\n")
        yield* Service.stop({ file: registrationFile }).pipe(Effect.ignore)
      }
    }
    const server = yield* ServerConnection.resolve({
      server: requestedServer,
      standalone: input.standalone,
      mismatch: "replace",
      onStart: (reason, previousVersion) => {
        Queue.offerUnsafe(serviceStarts, { reason, previousVersion })
        if (reason === "version-mismatch" && preflight.begin(previousVersion)) return
        process.stderr.write(
          reason === "version-mismatch"
            ? "Redémarrage du serveur d’arrière-plan (version différente)…\n"
            : "Démarrage du serveur d’arrière-plan…\n",
        )
      },
    }).pipe(
      Effect.tapError(() =>
        Effect.promise(() =>
          preflight.fail("La mise à jour de mAICLI n’a pas pu démarrer le nouveau service d’arrière-plan"),
        ),
      ),
    )
    const session = Option.getOrUndefined(input.session)
    // A missing --session ID becomes the ID of the session the first prompt creates.
    const sessionExists =
      session !== undefined &&
      (yield* Effect.tryPromise({
        try: () =>
          findSession(
            MaiCode.make({ baseUrl: server.endpoint.url, headers: Service.headers(server.endpoint) }),
            session,
          ),
        catch: (cause) => new Error(errorMessage(cause)),
      })) !== undefined
    const updater = yield* Updater.Service
    let installing: string | undefined
    let latest: Updater.RunResult | undefined
    const installListeners = new Set<(version: string) => void>()
    const resultListeners = new Set<(result: Updater.RunResult) => void>()
    // Background checks, `/update` lookups, and manual installs take turns so two installs never overlap.
    const checking = yield* Semaphore.make(1)
    yield* updater
      .run((version) => {
        installing = version
        installListeners.forEach((notify) => notify(version))
      })
      .pipe(
        Effect.ensuring(Effect.sync(() => (installing = undefined))),
        Effect.tap((result) =>
          Effect.sync(() => {
            if (!result || (result.type === latest?.type && result.version === latest.version)) return
            latest = result
            resultListeners.forEach((notify) => notify(result))
          }),
        ),
        checking.withPermits(1),
        Effect.repeat(Schedule.spaced("10 minutes")),
        Effect.forkScoped({ startImmediately: true }),
      )
    preflight.loading()
    const config = yield* Config.Service
    const npm = yield* Npm.Service
    const fileSystem = yield* FileSystem.FileSystem
    const runServicePromise = Effect.runPromiseWith(Context.make(FileSystem.FileSystem, fileSystem))
    const context = yield* Effect.context<FileSystem.FileSystem>()
    const runFork = Effect.runForkWith(context)
    const runPromise = Effect.runPromiseWith(context)
    const service = server.service
    const channel = process.env.MAI_CODE_TUI_CHANNEL ?? MAI_CODE_CHANNEL
    const { run } = yield* Effect.promise(() => import("@mdevs/mai-tui"))
    const tuiResult = yield* run({
      app: {
        name: process.env.MAI_CODE_CLIENT ?? MAI_CODE_ARTIFACT,
        version: MAI_CODE_VERSION,
        channel,
        highlights: MAI_CODE_HIGHLIGHTS,
      },
      server: {
        endpoint: server.endpoint,
        storageKey:
          requestedServer === undefined ? undefined : yield* ServiceConfig.storageKey(requestedServer, channel),
        // Managed and standalone servers run here; an explicit --server may be on another machine.
        local: requestedServer === undefined,
        service: service
          ? {
              reconnect: (signal) => runServicePromise(service.reconnect(), { signal }),
              restart: () => runServicePromise(service.restart()),
            }
          : undefined,
      },
      args: {
        agent: requestedAgent,
        continue: input.continue,
        sessionID: sessionExists ? session : undefined,
        newSessionID: sessionExists ? undefined : session,
        prompt: initialPrompt,
        auto: input.auto || input.yolo || input.dangerouslySkipPermissions,
      },
      config: {
        path: config.path,
        get: () => runPromise(config.get()),
        update: (update) => runPromise(config.update(update)),
      },
      updater: {
        remote: requestedServer !== undefined,
        subscribe: (notify) => {
          if (latest) notify(latest)
          resultListeners.add(notify)
          return () => resultListeners.delete(notify)
        },
        check: (signal, notify) => {
          if (installing) notify(installing)
          installListeners.add(notify)
          return runPromise(checking.withPermits(1)(updater.check()), { signal }).finally(() =>
            installListeners.delete(notify),
          )
        },
        apply: (version) => runPromise(checking.withPermits(1)(updater.apply(version))),
      },
      packages: {
        prepare: (spec, install = true) => runPromise(install ? npm.add(spec) : npm.resolve(spec)),
      },
      environment: requestedServer === undefined ? Env.session() : undefined,
      terminalHandoff: () => preflight.finish(),
      log: (level, message, tags) => {
        const effect =
          level === "debug"
            ? Effect.logDebug(message, tags)
            : level === "warn"
              ? Effect.logWarning(message, tags)
              : level === "error"
                ? Effect.logError(message, tags)
                : Effect.logInfo(message, tags)
        runFork(effect)
      },
    }).pipe(Effect.provide(LayerNode.compile(Global.node)))
    if (tuiResult?.restart) {
      const detectedMethod = yield* updater.method()
      schedulePendingCliRestart(
        buildCliRestartSpec({
          argv: process.argv.slice(2),
          method: detectedMethod,
          sessionID: tuiResult.session?.sessionID,
        }),
      )
    }
  }),
)

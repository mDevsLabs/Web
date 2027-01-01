export * as ServerProcess from "./server-process"

import { MaiAuthClient, readSessionTokenFromHandoff } from "@mdevs/mai-auth"
import { NodeServices } from "@effect/platform-node"
import { Service } from "@mdevs/mai-client/effect/service"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Global } from "@mdevs/mai-util/global"
import { MAI_CODE_ARTIFACT, MAI_CODE_CHANNEL, MAI_CODE_LOCAL, MAI_CODE_VERSION } from "./version"
import { AppProcess } from "@mdevs/mai-util/process"
import { randomBytes, randomUUID } from "node:crypto"
import { Deferred, Effect, Option, Redacted, Schema } from "effect"
import { PersistentPty } from "@mdevs/mai-schema/persistent-pty"
import { HttpServer } from "effect/http"
import { NetAddress } from "effect/net"
import { Env } from "./env"
import { PortOwner } from "./services/port-owner"
import { ServiceConfig } from "./services/service-config"
import { RetainedImage } from "./services/retained-image"
import { ServiceRegistration } from "./services/service-registration"
import { RemoteTunnel } from "./services/remote-tunnel"
import { databasePath } from "./database-path"

export type Mode = "service" | "stdio"

export type Options = {
  readonly mode: Mode
  readonly hostname?: string
  readonly port?: number
  readonly cors?: readonly string[]
}

// The process effect lives until server shutdown; tracing it would parent every request to one process-lifetime trace.
export const run = Effect.fnUntraced(function* (options: Options) {
  return yield* processEffect(options).pipe(
    Effect.provide(
      LayerNode.compile(LayerNode.group([Global.node, AppProcess.node]), {
        replacements: [
          Global.node.replace(
            Global.layerWith(process.env.MAI_CODE_CONFIG_DIR ? { config: process.env.MAI_CODE_CONFIG_DIR } : {}),
          ),
        ],
      }),
    ),
    Effect.provide(NodeServices.layer),
  )
})

const processEffect = Effect.fnUntraced(function* (options: Options) {
  const inherited = process.env.MAI_CODE_PTY_HANDOFF
  delete process.env.MAI_CODE_PTY_HANDOFF
  const handoff =
    inherited === undefined
      ? undefined
      : yield* Schema.decodeUnknownEffect(Schema.fromJsonString(PersistentPty.Handoff))(inherited).pipe(
          Effect.catch(() =>
            Effect.logWarning("Ignoring invalid PTY restart handoff; persistent terminals will start fresh").pipe(
              Effect.as(undefined),
            ),
          ),
        )
  const global = yield* Global.Service
  // A sandbox may deny $HOME; the service then keeps the cwd it was launched from.
  if (options.mode === "service")
    yield* Effect.try(() => process.chdir(global.home)).pipe(
      Effect.catch((cause) => Effect.logWarning("failed to change service directory to home", { cause })),
    )
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const registrationFile = options.mode === "service" ? yield* ServiceConfig.registrationFile() : undefined
      const config =
        options.mode === "service"
          ? yield* ServiceConfig.read()
          : yield* ServiceConfig.read().pipe(Effect.catch(() => Effect.succeed({} as ServiceConfig.Info)))
      const hostname = options.hostname ?? (options.mode === "service" ? config.hostname : undefined) ?? "127.0.0.1"
      const port =
        options.port ?? (options.mode === "service" ? (config.port ?? ServiceConfig.defaultPort()) : undefined)
      const findIncumbent =
        registrationFile !== undefined && port !== undefined
          ? Service.incumbent({ file: registrationFile, url: serviceURL(hostname, port) })
          : undefined
      if (findIncumbent !== undefined && (yield* findIncumbent) !== undefined) return
      // Older Desktop builds launch the service without its saved environment. This covers variables read at runtime;
      // startup-only ones such as NODE_EXTRA_CA_CERTS must already be in the spawn environment.
      Object.assign(process.env, ServiceConfig.processEnv(config.env))
      if (!MAI_CODE_LOCAL) {
        process.env.MAI_CODE_CHANNEL = MAI_CODE_CHANNEL
        process.env.MAI_CODE_LOCAL = "0"
      }
      // Keep a package-manager or curl install replaceable while the service runs; Desktop updates its own copy.
      if (options.mode === "service" && process.platform === "win32" && RetainedImage.installed(global.home))
        yield* RetainedImage.retain(global.cache, "service")
      const { start } = yield* Effect.promise(() => import("@mdevs/mai-server/process"))
      const environmentPassword = yield* Env.password
      // Keep the lease credential out of the environment inherited by tools.
      if (options.mode === "stdio") {
        delete process.env.MAI_CODE_PASSWORD
        delete process.env.MAI_CODE_SERVER_PASSWORD
      }
      const password =
        options.mode === "service"
          ? config.password || randomBytes(32).toString("base64url")
          : environmentPassword
            ? Redacted.value(environmentPassword)
            : randomBytes(32).toString("base64url")
      if (!password) return yield* Effect.fail(new Error("Missing server password"))
      const instanceID = randomUUID()
      // CLI-D1 : serveur local strictement headless (aucune interface Web locale embarquée).
      const remote = { urls: [] as ReadonlyArray<string> }
      const launch = start(
        {
          app: {
            name: process.env.MAI_CODE_CLIENT ?? MAI_CODE_ARTIFACT,
            version: MAI_CODE_VERSION,
            channel: MAI_CODE_CHANNEL,
          },
          hostname,
          port,
          cors: options.cors ?? config.cors,
          password,
          pty: { handoff },
          simulation: truthy(process.env.MAI_CODE_SIMULATE),
          database: {
            path: databasePath(global.data),
          },
          models: {
            url: process.env.MAI_CODE_MODELS_URL,
            file: process.env.MAI_CODE_MODELS_PATH,
            fetch: !truthy(process.env.MAI_CODE_DISABLE_MODELS_FETCH),
          },
          config: {
            directory: process.env.MAI_CODE_CONFIG_DIR,
            project: !truthy(
              process.env.MAI_CODE_CONFIG_PROJECT_DISABLE ?? process.env.MAI_CODE_DISABLE_PROJECT_CONFIG,
            ),
            // Config reads .claude only for skills; CLAUDE.md is gated under instructions.
            claude: !(
              truthy(process.env.MAI_CODE_DISABLE_CLAUDE_CODE) ||
              truthy(process.env.MAI_CODE_DISABLE_CLAUDE_CODE_SKILLS)
            ),
            file: process.env.MAI_CODE_CONFIG,
            content: process.env.MAI_CODE_CONFIG_CONTENT,
          },
          instructions: {
            claude: !(
              truthy(process.env.MAI_CODE_DISABLE_CLAUDE_CODE) ||
              truthy(process.env.MAI_CODE_DISABLE_CLAUDE_CODE_PROMPT)
            ),
          },
          windows: {
            gitbash: process.env.MAI_CODE_GIT_BASH_PATH,
          },
          fs: {
            filewatcher: !truthy(
              process.env.MAI_CODE_FILEWATCHER_DISABLE ??
                process.env.MAI_CODE_DISABLE_FILEWATCHER ??
                process.env.MAI_CODE_EXPERIMENTAL_DISABLE_FILEWATCHER,
            ),
            fff:
              process.env.MAI_CODE_DISABLE_FFF === undefined
                ? process.platform !== "win32"
                : !truthy(process.env.MAI_CODE_DISABLE_FFF),
          },
        },
        registrationFile === undefined
          ? undefined
          : {
              onListen: (address, shutdown) =>
                Effect.gen(function* () {
                  if (!config.password) yield* ServiceConfig.password(password)
                  const registrationInterval = process.env.MAI_CODE_TEST_HOME
                    ? Number(process.env.MAI_CODE_SERVICE_REGISTRATION_INTERVAL_MS)
                    : Number.NaN
                  return yield* ServiceRegistration.register({
                    address,
                    password,
                    id: instanceID,
                    file: registrationFile,
                    shutdown,
                    checkInterval:
                      Number.isFinite(registrationInterval) && registrationInterval > 0
                        ? registrationInterval
                        : undefined,
                  })
                }),
            },
        undefined,
        () => remote.urls,
      )
      const server = yield* launch.pipe(
        Effect.catch((error) => {
          if (findIncumbent === undefined || !addressInUse(error)) return Effect.fail(error)
          return Effect.gen(function* () {
            const bindTimeout = process.env.MAI_CODE_TEST_HOME
              ? Number(process.env.MAI_CODE_SERVICE_BIND_TIMEOUT_MS)
              : Number.NaN
            const deadline = Date.now() + (Number.isFinite(bindTimeout) && bindTimeout > 0 ? bindTimeout : 15_000)
            while (Date.now() < deadline) {
              const found = yield* findIncumbent.pipe(Effect.timeoutOption(deadline - Date.now()))
              if (Option.isSome(found) && found.value !== undefined) return
              yield* Effect.sleep("100 millis")
              if (Date.now() >= deadline) break
              // Failed binds close their scope; a successful bind may take longer than this window to boot.
              const server = yield* launch.pipe(Effect.catchIf(addressInUse, () => Effect.void))
              if (server !== undefined) return server
            }
            const owner = port === undefined ? undefined : yield* PortOwner.describe(port, hostname)
            const range =
              port === undefined || owner !== undefined ? undefined : yield* PortOwner.reserved(port, hostname)
            return yield* Effect.fail(
              new Error(
                range === undefined
                  ? `Le port ${port} du service géré sur ${hostname} est déjà utilisé par ${owner ?? "un autre processus"}. ` +
                      PortOwner.remedy(owner)
                  : `Le port ${port} du service géré sur ${hostname} fait partie d’une plage réservée par Windows (${range}). ` +
                      "Configurez un autre port avec `mai service set port <port>` puis redémarrez le service.",
                { cause: error },
              ),
            )
          })
        }),
      )
      if (server === undefined) return
      const tunnelHardDisabled =
        process.env.NODE_ENV === "test" ||
        truthy(process.env.MAI_DISABLE_REMOTE_TUNNEL) ||
        Boolean(process.env.MAI_CODE_TEST_HOME)
      if (!tunnelHardDisabled && NetAddress.isInetAddress(server.address)) {
        const bound = NetAddress.formatIp(server.address.address)
        // A wildcard bind also listens on loopback, which is all the tunnel needs to reach.
        const target =
          bound === "0.0.0.0" || bound === "::"
            ? `127.0.0.1:${server.address.port}`
            : NetAddress.formatInet(server.address)
        const startRemoteTunnel = Effect.gen(function* () {
          const denied = yield* server.remoteAccessDenied
          if (denied !== undefined) {
            yield* Effect.logError(`${denied}; not starting the remote access tunnel`)
            return
          }
          const tunnelRoute =
            config.remote?.route ??
            (yield* ServiceConfig.remote().pipe(Effect.catch(() => Effect.sync(() => randomBytes(16).toString("hex")))))
          yield* RemoteTunnel.run({
            route: tunnelRoute,
            target,
            onURL: (url) => {
              remote.urls = url === undefined ? [] : [url]
              server.setRemoteTunnelUrl(url ?? null)
            },
          })
        })

        const hasAuthenticatedSession = hasActiveMaiSession()
        const startNow = shouldStartRemoteTunnel({
          env: process.env,
          hasAuthenticatedSession,
          hasRemoteConfig: config.remote !== undefined,
        })
        if (startNow) {
          yield* Effect.forkScoped(startRemoteTunnel)
        } else {
          // Aucun compte connecté ni option remote au démarrage : si l'utilisateur
          // se connecte ensuite via `/login`, on active immédiatement le tunnel.
          const authReady = yield* Deferred.make<void>()
          const unsubscribe = server.onMaiAuthenticated(() => {
            Deferred.doneUnsafe(authReady, Effect.void)
          })
          yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
          yield* Effect.forkScoped(Deferred.await(authReady).pipe(Effect.andThen(startRemoteTunnel)))
        }
      }
      const url = HttpServer.formatAddress(server.address)
      console.log(options.mode === "stdio" ? JSON.stringify({ url }) : `server listening on ${url}`)
      return yield* options.mode === "service" ? server.shutdown : waitForStdinClose()
    }).pipe(Effect.annotateLogs({ role: "server" })),
  )
})

function serviceURL(hostname: string, port: number) {
  return `http://${hostname.includes(":") ? `[${hostname}]` : hostname}:${port}`
}

/**
 * Détermine si le tunnel sécurisé OpenTunnel doit être démarré au boot.
 * Jamais activé en environnement de test ou si explicitement désactivé ;
 * activé dès que `MAI_ENABLE_REMOTE_TUNNEL`, `mai service set remote true`
 * ou une session mAI authentifiée est active sur cet appareil.
 */
export function shouldStartRemoteTunnel(input: {
  readonly env: Record<string, string | undefined>
  readonly hasRemoteConfig: boolean
  readonly hasAuthenticatedSession: boolean
}): boolean {
  if (input.env.NODE_ENV === "test") return false
  if (truthy(input.env.MAI_DISABLE_REMOTE_TUNNEL)) return false
  if (input.env.MAI_CODE_TEST_HOME) return false
  if (truthy(input.env.MAI_ENABLE_REMOTE_TUNNEL)) return true
  if (input.hasRemoteConfig) return true
  return input.hasAuthenticatedSession
}

function hasActiveMaiSession(): boolean {
  try {
    const handoff = readSessionTokenFromHandoff()
    if (handoff.valid && handoff.token) return true
    const client = new MaiAuthClient()
    return Boolean(client.readSession()?.token)
  } catch {
    return false
  }
}

function truthy(value?: string) {
  return value === "1" || value?.toLowerCase() === "true"
}

function addressInUse(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  if ("code" in error && error.code === "EADDRINUSE") return true
  return "cause" in error && addressInUse(error.cause)
}

function waitForStdinClose() {
  return Effect.callback<void>((resume) => {
    const close = () => resume(Effect.void)
    process.stdin.once("end", close)
    process.stdin.once("close", close)
    process.stdin.resume()
    if (process.stdin.readableEnded || process.stdin.destroyed) close()
    return Effect.sync(() => {
      process.stdin.off("end", close)
      process.stdin.off("close", close)
      process.stdin.pause()
    })
  })
}

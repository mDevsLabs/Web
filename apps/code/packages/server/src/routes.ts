import { Database } from "@mdevs/mai-core/database/database"
import { V1Migration } from "@mdevs/mai-core/database/v1-migration"
import { App } from "@mdevs/mai-core/app"
import { CodeModeApi } from "@mdevs/mai-core/codemode/api"
import { ServerHandoff } from "@mdevs/mai-core/codemode/handoff-signal"
import { CodeModeSnapshotFile } from "@mdevs/mai-core/codemode/snapshot-file"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Node } from "@mdevs/mai-util/effect/app-node"
import { fetchLayer, httpClient, httpFetch } from "@mdevs/mai-util/effect/app-node-platform"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { Bus } from "@mdevs/mai-core/bus"
import { EventLogger } from "@mdevs/mai-core/event-logger"
import { FileSystemSearch } from "@mdevs/mai-core/filesystem/search"
import { Credential } from "@mdevs/mai-core/credential"
import { Config } from "@mdevs/mai-core/config"
import { PermissionSaved } from "@mdevs/mai-core/permission/saved"
import { BrowserTunnelGateway } from "@mdevs/mai-core/experimental/browser-tunnel"
import { PtyTicket } from "@mdevs/mai-core/pty/ticket"
import { PersistentPty } from "@mdevs/mai-core/persistent-pty"
import { Project } from "@mdevs/mai-core/project"
import { BlobStore } from "@mdevs/mai-core/blob-store"
import { VideoGeneration } from "@mdevs/mai-core/video-generation"
import { Worktree } from "@mdevs/mai-core/worktree"
import { Session } from "@mdevs/mai-core/session"
import { Instance } from "@mdevs/mai-core/instance/service"
import { SessionAsset } from "@mdevs/mai-core/session/asset"
import { SessionTransfer } from "@mdevs/mai-core/session/transfer"
import { InstructionEntry } from "@mdevs/mai-core/session/instruction-entry"
import { ShellSelect } from "@mdevs/mai-core/shell/select"
import { Shell } from "@mdevs/mai-core/shell"
import { Job } from "@mdevs/mai-core/job"
import { KV } from "@mdevs/mai-core/kv"
import { Mcp } from "@mdevs/mai-core/mcp/index"
import { Global } from "@mdevs/mai-util/global"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { InstructionDiscovery } from "@mdevs/mai-core/instruction-discovery"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { LocationActivity } from "@mdevs/mai-core/location-activity"
import { Identity } from "@mdevs/mai-core/machine/identity"
import { Machines } from "@mdevs/mai-core/machine/machines"
import { SessionSearchBuild } from "@mdevs/mai-core/session/search-build"
import { ModelsDev } from "@mdevs/mai-core/models-dev"
import { SessionRestart } from "@mdevs/mai-core/session/execution/restart"
import { Automation } from "@mdevs/mai-core/automation"
import { PluginUpdate } from "@mdevs/mai-core/plugin/update"
import { SdkPlugins } from "@mdevs/mai-core/plugin/sdk"
import { WellKnown } from "@mdevs/mai-core/wellknown"
import { PushList } from "@mdevs/mai-core/push/list"
import { PushSender } from "@mdevs/mai-core/push/sender"
import { PushWatcher } from "@mdevs/mai-core/push/watcher"
import { Workspace } from "@mdevs/mai-core/workspace"
import { Environments } from "@mdevs/mai-core/environments"
import { WorkspaceConnector } from "@mdevs/mai-core/environment/workspace-connector"
import { Watcher } from "@mdevs/mai-core/filesystem/watcher"
import { FileWatch } from "@mdevs/mai-core/filesystem/file-watch"
import { HttpEffect, HttpRouter, HttpServerRequest, HttpServerResponse, UrlParams } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Context, Effect, Layer, Option } from "effect"
import { Base64 } from "effect/encoding"
import { Api } from "./api"
import { ServerAuth } from "./auth"
import { SpaceStore } from "./space-store"
import { CorsConfig } from "./cors"
import { handlers } from "./handlers"
import { MachinesFlag } from "./handlers/machine"
import { authorizationLayer, authorizedRequest, unauthorizedResponse } from "./middleware/authorization"
import { schemaErrorLayer } from "./middleware/schema-error"
import { defectResponseLayer } from "./middleware/defect-response"
import { ServerPairing } from "./pairing"
import { RemoteAccess } from "./remote-access"
import { layer } from "./location"
import { formLocationLayer } from "./middleware/form-location"
import { sessionLocationLayer } from "./middleware/session-location"
import { ServerInfo } from "./server-info"
import { MaiAuthRoutes } from "./mai-auth-routes"
import { RemoteRoutes } from "./remote-routes"
import { REDACTED_URL_PARAMS } from "./request-tracing"
import type { EmbeddedRoutesOptions, ServerOptions } from "./options"

const applicationServiceNodes = [
  App.node,
  CodeModeApi.node,
  ServerHandoff.node,
  // Read by the persistent PTY handoff, which saves running Code Mode scripts before the server stops.
  CodeModeSnapshotFile.node,
  Global.node,
  FSUtil.node,
  Database.node,
  KV.node,
  Bus.node,
  // Before the jobs and sessions, so they are released after them: a shutdown's interrupted shell calls and jobs
  // still reach the daemon to stop their commands, and a command being created never falls back to spawning.
  PersistentPty.node,
  // Daemon-run shell commands belong to the server, so a Location closing never takes them down.
  Shell.daemonNode,
  EventLogger.node,
  httpClient,
  Job.node,
  Project.node,
  Project.sweepNode,
  Worktree.node,
  Session.node,
  Instance.node,
  SessionTransfer.node,
  SessionAsset.node,
  InstructionEntry.node,
  SdkPlugins.node,
  PluginUpdate.node,
  PermissionSaved.node,
  PtyTicket.node,
  BrowserTunnelGateway.node,
  Credential.node,
  WellKnown.node,
  ServerPairing.node,
  SpaceStore.node,
  LocationServiceMap.node,
  LocationActivity.node,
  SessionRestart.node,
  Automation.node,
  // Read by the blob route.
  BlobStore.node,
  // Started with the server, so its leader election and polling resume jobs even before anyone calls the video API.
  VideoGeneration.node,
  SessionSearchBuild.node,
  Workspace.node,
  // Where the machine file routes find a workspace's files.
  Environments.node,
  // The machine list: where a carrier hands over the workers dialing in from other computers.
  Machines.node,
  MachinesFlag.node,
  // The home's key, which the link's handshake signs with.
  Identity.node,
  FileWatch.node,
  PushList.node,
  PushSender.node,
  PushWatcher.node,
] as const
const applicationServices = LayerNode.group(applicationServiceNodes)

export function createRoutes(
  options: ServerOptions = {},
  serviceURLs: () => ReadonlyArray<string> = () => [],
  overrides: LayerNode.Replacements = [],
) {
  const password = options.password?.trim()
  if (!password && options.unauthenticated !== true) {
    throw new Error(
      "Mot de passe serveur obligatoire (SEC-17). Définissez `password` ou optez explicitement pour `unauthenticated: true`.",
    )
  }
  return makeRoutes(password ? Option.some(password) : Option.none(), options, serviceURLs, overrides)
}

type InstanceNode = LayerNode.Provider<Instance.Service, never, typeof Node.tags.values.global>

/**
 * The routes without a listener. SEC-17 : fail-closed par défaut — exige un mot de passe
 * ou un opt-in explicite `unauthenticated: true` si l'embedder gère l'authentification en amont.
 */
export function createEmbeddedRoutes(
  options: EmbeddedRoutesOptions = {},
  overrides: LayerNode.Replacements = [],
  /** @deprecated Pass `Instance.node.replace(instances)` first in `overrides`. Removed in the next minor. */
  instances?: InstanceNode,
) {
  const password = options.password?.trim()
  if (!password && options.unauthenticated !== true) {
    throw new Error(
      "Authentification requise pour les routes embedded (SEC-17). Passez `password` ou `unauthenticated: true` explicitement.",
    )
  }
  return makeRoutes(
    password ? Option.some(password) : Option.none(),
    options,
    () => [],
    instances ? [Instance.node.replace(instances), ...overrides] : overrides,
  )
}

function makeRoutes(
  password: Option.Option<string>,
  options: EmbeddedRoutesOptions,
  serviceURLs: () => ReadonlyArray<string>,
  // Runtime-profile replacements (e.g. workerd) applied after the standard set, so later entries win.
  overrides: LayerNode.Replacements,
) {
  const auth = ServerAuth.Config.configLayer({ password })
  // Code Mode `mai-code://` fetches go straight to this router, set once the router below is built. They carry the
  // server's own credential, added here after the script handed the request over, so the script never sees it.
  const credential = Option.map(password, (value) => `Basic ${Base64.encode(`mai:${value}`)}`)
  let internal: ((request: Request) => Promise<Response>) | undefined
  const standard: LayerNode.Replacements = [
    CodeModeApi.node.replace(
      Layer.succeed(
        CodeModeApi.Service,
        CodeModeApi.Service.of({
          fetch: (request) =>
            Effect.suspend(() => {
              const handle = internal
              if (!handle) return Effect.fail(new Error("The MaiCode API is not ready yet."))
              if (Option.isSome(credential)) request.headers.set("authorization", credential.value)
              return Effect.tryPromise({
                try: (signal) => {
                  const combined = AbortSignal.any([request.signal, signal])
                  if (combined.aborted)
                    return Promise.reject(
                      combined.reason instanceof Error
                        ? combined.reason
                        : new DOMException("Opération annulée.", "AbortError"),
                    )
                  return handle(new Request(request, { signal: combined }))
                },
                catch: (error) => (error instanceof Error ? error : new Error(String(error))),
              })
            }),
        }),
      ),
    ),
    Database.node.replace(Database.configured(options.database)),
    WorkspaceConnector.node.replace(Workspace.connectorNode),
    PersistentPty.node.replace(PersistentPty.configured(options.pty)),
    Bus.node.replace(Bus.configured({ persist: options.events?.persist })),
    App.node.replace(App.configured(options.app)),
    ModelsDev.node.replace(ModelsDev.configured(options.models)),
    httpFetch.replace(fetchLayer(options.fetch)),
    Watcher.node.replace(Watcher.configured({ enabled: options.fs?.filewatcher })),
    FileWatch.node.replace(FileWatch.configured({ enabled: options.fs?.filewatcher })),
    FileSystemSearch.node.replace(FileSystemSearch.configured({ fff: options.fs?.fff })),
    Global.node.replace(Global.layerWith(options.config?.directory ? { config: options.config.directory } : {})),
    Config.node.replace(
      Config.configured({
        project: options.config?.project,
        claude: options.config?.claude,
        file: options.config?.file,
        content: options.config?.content,
      }),
    ),
    InstructionDiscovery.node.replace(
      InstructionDiscovery.configured({
        project: options.config?.project,
        claude: options.instructions?.claude,
      }),
    ),
    ShellSelect.node.replace(ShellSelect.configured({ gitbash: options.windows?.gitbash })),
    Mcp.node.replace(
      Mcp.configured({
        clientInfo: {
          name: "mai",
          version: options.app?.version ?? "unknown",
        },
      }),
    ),
  ]
  const build = (overrides: LayerNode.Replacements) =>
    AppNodeBuilder.build(applicationServices, [...standard, ...overrides])
  const serviceLayer = options.simulation
    ? Layer.unwrap(
        Effect.gen(function* () {
          const { simulationReplacements } = yield* Effect.promise(() => import("@mdevs/mai-simulation/backend"))
          const simulation = yield* simulationReplacements({ version: App.make(options.app).version })
          return build([...overrides, ...simulation])
        }),
      )
    : build(overrides)
  return serviceLayer.pipe(
    Layer.flatMap((context) => {
      const services = Layer.succeedContext(context)
      const requestServices = Layer.merge(
        Layer.succeedContext(
          Context.pick(
            Database.Service,
            Credential.Service,
            PermissionSaved.Service,
            PluginUpdate.Service,
            Project.Service,
            WellKnown.Service,
          )(context),
        ),
        ServerInfo.layer(serviceURLs, Context.get(context, Global.Service).tmp, options.app),
      )
      // SEC-62 : /openapi.json protégé par la même authentification que le reste de l'API.
      const openApiAuthLayer = HttpRouter.middleware(
        Effect.gen(function* () {
          const config = yield* ServerAuth.Config
          return (effect) =>
            Effect.gen(function* () {
              const request = yield* HttpServerRequest.HttpServerRequest
              if (new URL(request.url, "http://localhost").pathname === "/openapi.json") {
                if (ServerAuth.required(config) && !(yield* authorizedRequest(request, config))) {
                  return unauthorizedResponse(request)
                }
              }
              return yield* effect
            })
        }),
        { global: true },
      )
      const api = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
        Layer.provide(handlers.pipe(Layer.provide(services), Layer.provide(Layer.succeed(CorsConfig, options)))),
        Layer.provide(formLocationLayer),
        Layer.provide(sessionLocationLayer),
        Layer.provide(layer),
        Layer.provide(authorizationLayer),
        Layer.provide(schemaErrorLayer),
        Layer.provide(auth),
        Layer.provide(internalAllowlist.layer),
        HttpRouter.provideRequest(requestServices),
        Layer.merge(defectResponseLayer),
        Layer.merge(RemoteAccess.layer.pipe(Layer.provide(auth))),
        Layer.merge(openApiAuthLayer.pipe(Layer.provide(auth))),
        Layer.merge(MaiAuthRoutes.layer.pipe(Layer.provide(auth))),
        Layer.merge(RemoteRoutes.layer.pipe(Layer.provide(services))),
        Layer.provideMerge(services),
        // MCP server names are path parameters, and clients name servers longer than find-my-way's default 100 characters.
        Layer.provideMerge(
          HttpRouter.layer.pipe(Layer.provide(Layer.succeed(HttpRouter.RouterConfig)({ maxParamLength: 512 }))),
        ),
        // In the built context, so handlers served from it (workerd, embedders) redact credentials in logged URLs.
        Layer.provideMerge(Layer.succeed(UrlParams.CurrentRedactedNames, REDACTED_URL_PARAMS)),
        Layer.tap((context) =>
          Effect.sync(() => {
            internal = Context.get(context, HttpRouter.HttpRouter)
              .asHttpEffect()
              .pipe(HttpEffect.toWebHandlerWith(Context.add(context, InternalRequest, true)))
          }),
        ),
      )
      return Layer.merge(api, V1Migration.layer.pipe(Layer.provide(services)))
    }),
  )
}

const InternalRequest = Context.Reference<boolean>("@mdevs/mai-server/InternalRequest", {
  defaultValue: () => false,
})

// Garde autoritaire pour les requêtes Code Mode `mai-code://`, vérifiée sur la route résolue par HttpRouter
// afin que la normalisation du routeur (casse, slashes doublés/finaux, `;`, encodage, HEAD -> GET) ne puisse la contourner.
const internalAllowlist = HttpRouter.middleware((effect) =>
  Effect.gen(function* () {
    if (!(yield* InternalRequest)) return yield* effect
    const request = yield* HttpServerRequest.HttpServerRequest
    const route = yield* HttpRouter.RouteContext
    if (
      CodeModeApi.allowsRoute(request.method, route.route.path) &&
      canonicalStaticSegments(request.url, route.route.path)
    )
      return yield* effect
    return HttpServerResponse.jsonUnsafe(
      { _tag: "ForbiddenError", message: CodeModeApi.disallowed(request.method, route.route.path) },
      { status: 403 },
    )
  }),
)

function canonicalStaticSegments(url: string, routePath: string) {
  const actual = url.split("?", 1)[0]!.split("/")
  const expected = routePath.split("/")
  if (actual.length !== expected.length) return false
  return expected.every((segment, i) => segment.startsWith(":") || actual[i] === segment)
}

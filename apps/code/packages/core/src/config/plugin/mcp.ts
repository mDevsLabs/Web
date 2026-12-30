export * as ConfigMcpPlugin from "./mcp.js"

import type { EventDomain } from "@mdevs/mai-plugin/effect/event"
import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Document, type Entry } from "@mdevs/mai-schema/config"
import type { ServerConfig } from "@mdevs/mai-schema/mcp"
import { Global } from "@mdevs/mai-util/global"
import { Effect, Stream } from "effect"
import { Config } from "../../config.js"
import { Location } from "../../location.js"
import { Mcp } from "../../mcp/index.js"
import {
  buildApprovalPrompt,
  computeConfigContentHash,
  estAutorise,
  isCapabilityApproved,
  isRemoteExecution,
  resolveEntryOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { ConfigEntryObserver } from "./entry-observer.js"

function apply(
  mcp: Mcp.Interface,
  loaded: { readonly entries: readonly Entry[] },
  global: Global.Interface,
  location: Location.Interface,
  runSync: <A, E>(effect: Effect.Effect<A, E>) => A,
) {
  const systemDir = ConfigDiscovery.systemDirectory()
  return mcp.transform((editor) => {
    const documents = loaded.entries.filter((entry): entry is Document => entry.type === "document")
    const roots = {
      globalDir: global.config,
      globalHome: global.home,
      globalDataDir: global.data,
      systemDir,
      workspaceDir: location.directory,
      workspaceID: location.workspaceID,
      isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
    }
    // Global timeout defaults merge in config order; each server can override them.
    const timeout = Object.assign(
      {},
      ...documents.flatMap((entry) => (entry.info.mcp?.timeout ? [entry.info.mcp.timeout] : [])),
    )
    const servers = new Map<string, ServerConfig>()
    for (const document of documents) {
      const origin = resolveEntryOrigin(document, roots)
      for (const [name, server] of Object.entries(document.info.mcp?.servers ?? {})) {
        // SEC-01 : filtrage central par origine et capacité (execute pour stdio, network pour remote).
        const capability = server.type === "remote" ? "network" : "execute"
        if (!estAutorise(origin, capability)) {
          runSync(
            Effect.logWarning("serveur MCP ignoré par la politique de confiance", {
              server: name,
              origin,
              capability,
              source: document.path ?? "<sans chemin>",
            }),
          )
          continue
        }
        // Un projet même trusté exige une approbation explicite liée au hash du contenu
        // (re-demande automatique après modification à chaud ou git pull).
        if (origin === "project_trusted") {
          const contentHash = computeConfigContentHash({ name, server })
          const source = `${document.path ?? location.directory}#mcp.${name}`
          const approved = isCapabilityApproved({
            workspaceDir: location.directory,
            globalDataDir: global.data,
            capability,
            source,
            contentHash,
            isRemoteRun: roots.isRemoteRun,
            workspaceID: location.workspaceID,
          })
          if (!approved) {
            runSync(Effect.logWarning(buildApprovalPrompt({ capability, source, contentHash })))
            continue
          }
        }
        servers.set(name, server)
      }
    }
    for (const [name, server] of servers) {
      if (editor.get(name)) continue
      editor.set(name, { ...server, timeout: { ...timeout, ...server.timeout } })
    }
  })
}

const observe = Effect.fnUntraced(function* (config: Config.Interface, event: EventDomain, mcp: Mcp.Interface) {
  const global = yield* Global.Service
  const location = yield* Location.Service
  const runSync = Effect.runSyncWith(yield* Effect.context())
  const loaded = yield* ConfigEntryObserver.observe(
    config,
    event,
    mcp.reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload MCP config", { cause }))),
  )
  yield* apply(mcp, loaded, global, location, runSync)
})

export const Plugin = define({
  id: "mai.config.mcp",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const mcp = yield* Mcp.Service
    yield* observe(config, ctx.event, mcp)
  }),
})

/** Registers the plugin against a raw config event stream, as tests drive it. */
export const register = Effect.fn("ConfigMCPPlugin.register")(function* (
  events: Stream.Stream<{ readonly type: string }, unknown>,
) {
  const config = yield* Config.Service
  const mcp = yield* Mcp.Service
  const subscribe = ({ types }: { readonly types?: ReadonlyArray<string> } = {}) =>
    events.pipe(Stream.filter((item) => !types || types.some((type) => type === item.type)))
  // The observer only uses the subscription as a trigger, so a raw test stream can stand in for the event domain.
  yield* observe(config, { subscribe } as EventDomain, mcp)
})

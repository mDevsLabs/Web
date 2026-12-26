export * as ConfigMcpPlugin from "./mcp.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Document, type Entry } from "@mdevs/mai-schema/config"
import type { ServerConfig } from "@mdevs/mai-schema/mcp"
import { Global } from "@mdevs/mai-util/global"
import { Effect, Stream } from "effect"
import { Config } from "../../config.js"
import { Location } from "../../location.js"
import { Mcp } from "../../mcp/index.js"
import { isProjectScopedConfigPath, isWorkspaceExplicitlyTrusted } from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"

export const Plugin = define({
  id: "mai.config.mcp",
  effect: Effect.fn(function* (ctx) {
    yield* register(ctx.event.subscribe({ types: ["config.updated"] }))
  }),
})

export const register = Effect.fn("ConfigMCPPlugin.register")(function* (
  events: Stream.Stream<{ readonly type: string }, unknown>,
) {
  const config = yield* Config.Service
  const mcp = yield* Mcp.Service
  const global = yield* Global.Service
  const location = yield* Location.Service
  const loaded = { entries: [] as Entry[] }

  yield* events.pipe(
    Stream.filter((event) => event.type === "config.updated"),
    Stream.runForEach(() =>
      config.entries().pipe(
        Effect.tap((entries) => Effect.sync(() => (loaded.entries = entries))),
        Effect.andThen(mcp.reload()),
        Effect.catchCause((cause) => Effect.logError("failed to reload MCP config", { cause })),
      ),
    ),
    Effect.ignore,
    Effect.forkScoped({ startImmediately: true }),
  )

  // Subscribe before the initial load so updates racing it trigger a rebuild.
  loaded.entries = yield* config.entries()
  const systemDir = ConfigDiscovery.systemDirectory()
  yield* mcp.transform((editor) => {
    const documents = loaded.entries.filter((entry): entry is Document => entry.type === "document")
    const workspaceTrusted = isWorkspaceExplicitlyTrusted(location.directory, global.data, {
      isRemoteRun: process.env.MAI_REMOTE_RUN === "1",
    })
    // Global timeout defaults merge in config order; each server can override them.
    const timeout = Object.assign(
      {},
      ...documents.flatMap((entry) => (entry.info.mcp?.timeout ? [entry.info.mcp.timeout] : [])),
    )
    const servers = new Map<string, ServerConfig>()
    for (const document of documents) {
      // SEC-1 : aucun serveur MCP déclaré dans un dossier projet n'est
      // auto-exécuté à l'ouverture sans confiance workspace explicite locale.
      const isProjectDoc =
        document.path !== undefined && isProjectScopedConfigPath(document.path, { globalDir: global.config, systemDir })
      if (isProjectDoc && !workspaceTrusted) continue
      for (const [name, server] of Object.entries(document.info.mcp?.servers ?? {})) {
        servers.set(name, server)
      }
    }
    for (const [name, server] of servers) {
      if (editor.get(name)) continue
      editor.set(name, { ...server, timeout: { ...timeout, ...server.timeout } })
    }
  })
})

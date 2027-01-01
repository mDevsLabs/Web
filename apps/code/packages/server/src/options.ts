import { Database } from "@mdevs/mai-core/database/database"
import { ModelsDev } from "@mdevs/mai-core/models-dev"
import { PersistentPty } from "@mdevs/mai-core/persistent-pty"
import { Schema } from "effect"
import type { LayerNodePlatform } from "@mdevs/mai-util/effect/app-node-platform"

/** The application runtime: everything the service graph reads, with or without an HTTP listener in front. */
export const AppOptions = Schema.Struct({
  app: Schema.optional(
    Schema.Struct({
      name: Schema.optional(Schema.String),
      version: Schema.optional(Schema.String),
      channel: Schema.optional(Schema.String),
    }),
  ),
  database: Schema.optional(Database.Options),
  pty: Schema.optional(PersistentPty.Options),
  events: Schema.optional(
    Schema.Struct({
      persist: Schema.optional(Schema.Boolean),
    }),
  ),
  models: Schema.optional(ModelsDev.Options),
  /**
   * Replaces `globalThis.fetch` for MaiCode's own HTTP requests: MaiCode Console config, model requests, web fetch
   * and search, well-known config, and remote MCP servers. Agent code in Code Mode keeps `globalThis.fetch`. For
   * example, a Cloudflare Worker can route requests through a Service Binding.
   */
  fetch: Schema.optional(Schema.declare((input): input is LayerNodePlatform.Fetch => typeof input === "function")),
  config: Schema.optional(
    Schema.Struct({
      directory: Schema.optional(Schema.String),
      project: Schema.optional(Schema.Boolean),
      claude: Schema.optional(Schema.Boolean),
      file: Schema.optional(Schema.String),
      content: Schema.optional(Schema.String),
    }),
  ),
  instructions: Schema.optional(
    Schema.Struct({
      // false skips the per-directory and ~/.claude/CLAUDE.md fallbacks.
      claude: Schema.optional(Schema.Boolean),
    }),
  ),
  windows: Schema.optional(
    Schema.Struct({
      gitbash: Schema.optional(Schema.String),
    }),
  ),
  fs: Schema.optional(
    Schema.Struct({
      filewatcher: Schema.optional(Schema.Boolean),
      fff: Schema.optional(Schema.Boolean),
    }),
  ),
})
export type AppOptions = typeof AppOptions.Type

/** The HTTP listener in front of the application: where it binds, who may call it, and which origins it trusts. */
const HttpListenerOptions = Schema.Struct({
  hostname: Schema.optional(Schema.String),
  port: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(65_535))),
  password: Schema.optional(Schema.String),
  cors: Schema.optional(Schema.Array(Schema.String)),
})

export const ServerOptions = Schema.Struct({
  ...AppOptions.fields,
  ...HttpListenerOptions.fields,
  // Opt-in explicite uniquement pour servir sans authentification (SEC-17).
  unauthenticated: Schema.optional(Schema.Boolean),
  // Autorisation explicite d'écoute hors loopback sans terminaison TLS externe (SEC-17).
  allowInsecureLanBind: Schema.optional(Schema.Boolean),
  // Swaps the service graph for the simulation backend (`MAI_CODE_SIMULATE`).
  simulation: Schema.optional(Schema.Boolean),
})
export type ServerOptions = typeof ServerOptions.Type

/**
 * What routes served without a listener honor: the application, plus the origin allowlist the WebSocket handlers
 * check and the simulation switch. `unauthenticated: true` must be set explicitly to omit password auth (SEC-17).
 */
export type EmbeddedRoutesOptions = AppOptions &
  Pick<ServerOptions, "cors" | "simulation" | "password" | "unauthenticated">

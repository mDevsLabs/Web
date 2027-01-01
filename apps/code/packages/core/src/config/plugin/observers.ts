export * as ConfigObservers from "./observers.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import type { Context, Plugin } from "@mdevs/mai-plugin/effect/plugin"
import type { Entry } from "@mdevs/mai-schema/config"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Effect, type Scope } from "effect"
import path from "path"
import { Config } from "../../config.js"
import { LocationWatcherPolicy } from "../../filesystem/location-watcher-policy.js"
import { Image } from "../../image.js"
import { Location } from "../../location.js"
import { AbsolutePath } from "../../schema.js"
import {
  type ConfigOriginRoots,
  estAutorise,
  isRemoteExecution,
  resolveEntryOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { SessionCompaction } from "../../session/compaction.js"
import { ShellSelect } from "../../shell/select.js"
import { Snapshot } from "../../snapshot.js"
import { ToolOutput } from "../../tool-output.js"
import { WorktreeStrategies } from "../../worktree/strategies.js"
import { ConfigIntegration } from "../integration.js"
import { ConfigEntryObserver } from "./entry-observer.js"

type Loaded = { readonly entries: readonly Entry[] }

/**
 * Builds the built-in single-key config observer for one domain: read the domain's entries once,
 * then reapply the selected key to its editor whenever the config changes.
 */
function observer<Domain extends { readonly reload: () => Effect.Effect<void> }, R, R2>(input: {
  readonly id: string
  readonly service: (ctx: Context) => Effect.Effect<Domain, never, R>
  readonly apply: (domain: Domain, loaded: Loaded) => Effect.Effect<unknown, never, R2>
}): Plugin<Config.Service | R | R2 | Scope.Scope> {
  return define({
    id: input.id,
    effect: Effect.fn(function* (ctx) {
      const config = yield* Config.Service
      const domain = yield* input.service(ctx)
      const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, domain.reload())
      yield* input.apply(domain, loaded)
    }),
  })
}

// Integration defaults apply only when no higher layer sets the key. Ordinary files still merge field by field.
function layers(entries: readonly Entry[], key: "media" | "compaction") {
  const last = entries.findLastIndex((entry) => entry.type === "document" && entry.info[key] !== undefined)
  return entries.filter((entry, index) => !(entry instanceof ConfigIntegration.Document) || index === last)
}

export const image = observer({
  id: "mai.config.image",
  service: () => Image.Service,
  apply: (image, loaded) =>
    image.transform((editor) => {
      for (const entry of layers(loaded.entries, "media")) {
        if (entry.type !== "document") continue
        const configured = entry.info.media?.image
        if (!configured) continue
        editor.configure({
          ...(configured.auto_resize === undefined ? {} : { autoResize: configured.auto_resize }),
          ...(configured.max_width === undefined ? {} : { maxWidth: configured.max_width }),
          ...(configured.max_height === undefined ? {} : { maxHeight: configured.max_height }),
          ...(configured.max_base64_bytes === undefined ? {} : { maxBase64Bytes: configured.max_base64_bytes }),
        })
      }
    }),
})

export const compaction = observer({
  id: "mai.config.compaction",
  service: () => SessionCompaction.Service,
  apply: (compaction, loaded) =>
    compaction.transform((editor) => {
      for (const entry of layers(loaded.entries, "compaction")) {
        if (entry.type !== "document" || !entry.info.compaction) continue
        editor.configure({
          ...(entry.info.compaction.auto === undefined ? {} : { auto: entry.info.compaction.auto }),
          ...(entry.info.compaction.background === undefined ? {} : { background: entry.info.compaction.background }),
          ...(entry.info.compaction.buffer === undefined ? {} : { buffer: entry.info.compaction.buffer }),
          ...(entry.info.compaction.keep?.tokens === undefined ? {} : { keep: entry.info.compaction.keep.tokens }),
        })
      }
    }),
})

export const toolOutput = observer({
  id: "mai.config.tool-output",
  service: () => ToolOutput.Service,
  apply: (output, loaded) =>
    output.transform((editor) => {
      const configured = Config.latest(loaded.entries, "tool_output")
      if (!configured) return
      editor.configure({
        ...(configured.max_lines === undefined ? {} : { maxLines: configured.max_lines }),
        ...(configured.max_bytes === undefined ? {} : { maxBytes: configured.max_bytes }),
      })
    }),
})

export const snapshot = observer({
  id: "mai.config.snapshot",
  service: () => Snapshot.Service,
  apply: (snapshot, loaded) =>
    Effect.gen(function* () {
      const global = yield* Global.Service
      const location = yield* Location.Service
      const roots: ConfigOriginRoots = {
        globalDir: global.config,
        globalHome: global.home,
        globalDataDir: global.data,
        systemDir: ConfigDiscovery.systemDirectory(),
        workspaceDir: location.directory,
        workspaceID: location.workspaceID,
        isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
      }
      yield* snapshot.transform((editor) => {
        // SEC-56 : le projet peut désactiver (`false`), jamais réactiver au-dessus du global.
        const trusted = loaded.entries.filter((entry) =>
          estAutorise(resolveEntryOrigin(entry, roots), "settings_sensitive"),
        )
        const base = Config.latest(trusted, "snapshots")
        const projectDisabled = loaded.entries.some(
          (entry) =>
            entry.type === "document" &&
            !estAutorise(resolveEntryOrigin(entry, roots), "settings_sensitive") &&
            entry.info.snapshots === false,
        )
        if (projectDisabled) {
          editor.configure(false)
        } else if (base !== undefined) {
          editor.configure(base)
        }
      })
    }),
})

export const shell = observer({
  id: "mai.config.shell",
  service: () => ShellSelect.Service,
  apply: (shell, loaded) =>
    Effect.gen(function* () {
      const global = yield* Global.Service
      const location = yield* Location.Service
      const roots: ConfigOriginRoots = {
        globalDir: global.config,
        globalHome: global.home,
        globalDataDir: global.data,
        systemDir: ConfigDiscovery.systemDirectory(),
        workspaceDir: location.directory,
        workspaceID: location.workspaceID,
        isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
      }
      yield* shell.transform((editor) => {
        // SEC-55 : réglage `shell` réservé strictement à la config globale/système/explicite.
        const allowed = loaded.entries.filter((entry) =>
          estAutorise(resolveEntryOrigin(entry, roots), "settings_sensitive"),
        )
        const configured = Config.latest(allowed, "shell")
        if (configured) editor.configure(configured)
      })
    }),
})

export const websearch = observer({
  id: "mai.config.websearch",
  service: (ctx) => Effect.succeed(ctx.websearch),
  apply: (websearch, loaded) =>
    websearch.transform((editor) => {
      const selection = Config.latest(loaded.entries, "websearch")
      if (selection === false) editor.default.set(false)
      if (selection) editor.default.set(selection.provider)
    }),
})

export const locationWatcher = observer({
  id: "mai.config.location-watcher",
  service: () => LocationWatcherPolicy.Service,
  apply: (policy, loaded) =>
    Effect.gen(function* () {
      const global = yield* Global.Service
      const location = yield* Location.Service
      const roots: ConfigOriginRoots = {
        globalDir: global.config,
        globalHome: global.home,
        globalDataDir: global.data,
        systemDir: ConfigDiscovery.systemDirectory(),
        workspaceDir: location.directory,
        workspaceID: location.workspaceID,
        isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
      }
      yield* policy.transform((editor) => {
        // SEC-56 : le projet ne peut pas masquer arbitrairement des fichiers via `watcher.ignore`.
        for (const entry of loaded.entries) {
          if (entry.type !== "document" || !entry.info.watcher?.ignore) continue
          if (!estAutorise(resolveEntryOrigin(entry, roots), "settings_sensitive")) continue
          editor.add(entry.info.watcher.ignore)
        }
      })
    }),
})

export const worktree = observer({
  id: "mai.config.worktree",
  service: () => WorktreeStrategies.Service,
  apply: (worktrees, loaded) =>
    Effect.gen(function* () {
      const location = yield* Location.Service
      const global = yield* Global.Service
      const roots: ConfigOriginRoots = {
        globalDir: global.config,
        globalHome: global.home,
        globalDataDir: global.data,
        systemDir: ConfigDiscovery.systemDirectory(),
        workspaceDir: location.directory,
        workspaceID: location.workspaceID,
        isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
      }
      yield* worktrees.transform((editor) => {
        // SEC-56 : `worktree.directory` réservé aux origines autorisées aux réglages sensibles.
        for (const entry of loaded.entries) {
          if (entry.type !== "document" || !entry.info.worktree) continue
          if (!estAutorise(resolveEntryOrigin(entry, roots), "settings_sensitive")) continue
          const directory = entry.info.worktree.directory
          editor.configure({
            directory: AbsolutePath.make(
              path.resolve(location.project.canonical, FSUtil.expandHome(directory, global.home)),
            ),
          })
        }
      })
    }),
})

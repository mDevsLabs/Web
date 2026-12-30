export * as ConfigFormatterPlugin from "./formatter.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import type { Entry } from "@mdevs/mai-schema/config"
import type { ConfigFormatter } from "@mdevs/mai-schema/config/formatter"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Npm } from "@mdevs/mai-util/npm"
import { AppProcess } from "@mdevs/mai-util/process"
import { Effect } from "effect"
import { Config } from "../../config.js"
import { Formatter } from "../../formatter.js"
import { make, type Info } from "../../formatter/builtins.js"
import { Location } from "../../location.js"
import {
  type ConfigOrigin,
  type ConfigOriginRoots,
  buildApprovalPrompt,
  computeConfigContentHash,
  estAutorise,
  isCapabilityApproved,
  isRemoteExecution,
  resolveEntryOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { ConfigEntryObserver } from "./entry-observer.js"

export const Plugin = define({
  id: "mai.config.formatter",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const formatter = yield* Formatter.Service
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const location = yield* Location.Service
    const npm = yield* Npm.Service
    const processes = yield* AppProcess.Service
    const systemDir = ConfigDiscovery.systemDirectory()
    const roots: ConfigOriginRoots = {
      globalDir: global.config,
      globalHome: global.home,
      globalDataDir: global.data,
      systemDir,
      workspaceDir: location.directory,
      workspaceID: location.workspaceID,
      isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
    }
    const runSync = Effect.runSyncWith(yield* Effect.context())
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, formatter.reload())

    yield* formatter.transform((editor) => {
      const configured = resolve(loaded.entries, roots)
      if (!configured) return
      const builtIns = make({
        directory: location.directory,
        worktree: location.project.directory,
        fs,
        npm,
        processes,
        bin: global.bin,
      })
      builtIns.forEach(editor.set)
      if (configured === true) return

      for (const [name, resolved] of Object.entries(configured)) {
        const entry = resolved.entry
        if (entry.disabled) {
          editor.remove(name)
          continue
        }
        const builtIn = builtIns.find((item) => item.name === name)
        if (entry.command) {
          // SEC-04 : tout formatter à commande personnalisée passe par le filtrage central `execute`.
          if (!estAutorise(resolved.origin, "execute")) {
            runSync(
              Effect.logWarning("formatter personnalisé ignoré par la politique de confiance", {
                formatter: name,
                origin: resolved.origin,
                source: resolved.source,
              }),
            )
            continue
          }
          const contentHash = computeConfigContentHash({
            name,
            command: entry.command,
            extensions: entry.extensions ?? builtIn?.extensions ?? [],
            environment: entry.environment ?? {},
          })
          const source = `${resolved.source}#formatter.${name}`
          if (resolved.origin === "project_trusted") {
            const approved = isCapabilityApproved({
              workspaceDir: location.directory,
              globalDataDir: global.data,
              capability: "execute",
              source,
              contentHash,
              isRemoteRun: roots.isRemoteRun,
              workspaceID: location.workspaceID,
            })
            if (!approved) {
              runSync(Effect.logWarning(buildApprovalPrompt({ capability: "execute", source, contentHash })))
              continue
            }
          }
          const current: Info = {
            name,
            extensions: entry.extensions ?? builtIn?.extensions ?? [],
            environment: { ...builtIn?.environment, ...entry.environment },
            enabled: Effect.succeed([...entry.command]),
            origin: resolved.origin,
            source,
            contentHash,
          }
          editor.set(current)
          continue
        }
        const current: Info = {
          name,
          extensions: entry.extensions ?? builtIn?.extensions ?? [],
          environment: { ...builtIn?.environment, ...entry.environment },
          enabled: builtIn ? builtIn.enabled : Effect.succeed(false),
          origin: resolved.origin,
          source: resolved.source,
        }
        editor.set(current)
      }
    })
  }),
})

interface ResolvedFormatter {
  readonly entry: ConfigFormatter.Entry
  readonly origin: ConfigOrigin
  readonly source: string
}

// Documents apply from lowest to highest priority, tracking the winning origin per formatter command.
function resolve(entries: readonly Entry[], roots: ConfigOriginRoots) {
  return entries.reduce<boolean | Record<string, ResolvedFormatter> | undefined>((result, entry) => {
    if (entry.type !== "document" || entry.info.formatter === undefined) return result
    if (typeof entry.info.formatter === "boolean") return entry.info.formatter
    const origin = resolveEntryOrigin(entry, roots)
    const source = entry.path ?? "<sans chemin>"
    const base = typeof result === "object" ? result : {}
    return Object.fromEntries([
      ...Object.entries(base),
      ...Object.entries(entry.info.formatter).map(([name, item]) => {
        const previous = base[name]
        const commandOwnerOrigin = item.command ? origin : (previous?.origin ?? origin)
        const commandOwnerSource = item.command ? source : (previous?.source ?? source)
        return [
          name,
          {
            entry: {
              ...previous?.entry,
              ...item,
              environment: { ...previous?.entry.environment, ...item.environment },
            },
            origin: commandOwnerOrigin,
            source: commandOwnerSource,
          },
        ] as const
      }),
    ])
  }, undefined)
}

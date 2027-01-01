export * as ConfigReferencePlugin from "./reference.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Document } from "@mdevs/mai-schema/config"
import { ConfigReference } from "@mdevs/mai-schema/config/reference"
import path from "path"
import { Effect } from "effect"
import { Config } from "../../config.js"
import { Reference } from "../../reference.js"
import { AbsolutePath } from "../../schema.js"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Location } from "../../location.js"
import {
  type ConfigOriginRoots,
  canonicalizeWithLongestPrefix,
  estAutorise,
  isCanonicalPathWithin,
  isRemoteExecution,
  resolveEntryOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { ConfigEntryObserver } from "./entry-observer.js"

export const Plugin = define({
  id: "mai.config.reference",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const location = yield* Location.Service
    const global = yield* Global.Service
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
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, ctx.reference.reload())
    yield* ctx.reference.transform((editor) => {
      for (const doc of loaded.entries.filter((entry): entry is Document => entry.type === "document")) {
        const origin = resolveEntryOrigin(doc, roots)
        const directory = doc.path ? path.dirname(doc.path) : location.directory
        const allowHostRead = estAutorise(origin, "host_read")
        const allowNetwork = estAutorise(origin, "network")
        for (const [name, entry] of Object.entries(doc.info.references ?? {})) {
          if (!validAlias(name)) continue
          const description = typeof entry === "string" ? undefined : entry.description
          const hidden = typeof entry === "string" ? undefined : entry.hidden
          if (local(entry)) {
            const rawLocal = typeof entry === "string" ? entry : entry.path
            if (!allowHostRead && (rawLocal.startsWith("~") || path.isAbsolute(rawLocal))) {
              runSync(
                Effect.logWarning("référence locale hors dépôt refusée par la politique de confiance", {
                  reference: name,
                  path: rawLocal,
                  origin,
                }),
              )
              continue
            }
            const resolvedPath = localPath(directory, global.home, rawLocal)
            if (
              !allowHostRead &&
              !isCanonicalPathWithin(location.directory, canonicalizeWithLongestPrefix(resolvedPath))
            ) {
              runSync(
                Effect.logWarning("référence locale résolue hors dépôt refusée", {
                  reference: name,
                  path: resolvedPath,
                  origin,
                }),
              )
              continue
            }
            editor.add(
              name,
              Reference.LocalSource.make({
                type: "local",
                path: AbsolutePath.make(resolvedPath),
                ...(description === undefined ? {} : { description }),
                ...(hidden === undefined ? {} : { hidden }),
              }),
            )
            continue
          }
          // SEC-44 : pas de clone git automatique depuis un projet non trusté (capacité network).
          if (!allowNetwork) {
            runSync(
              Effect.logWarning("référence git ignorée par la politique de confiance", {
                reference: name,
                origin,
              }),
            )
            continue
          }
          editor.add(
            name,
            Reference.GitSource.make({
              type: "git",
              repository: typeof entry === "string" ? entry : entry.repository,
              ...(entry.branch === undefined ? {} : { branch: entry.branch }),
              ...(description === undefined ? {} : { description }),
              ...(hidden === undefined ? {} : { hidden }),
            }),
          )
        }
      }
    })
  }),
})

function validAlias(name: string) {
  return name.length > 0 && !/[/\s`,]/.test(name)
}

function local(entry: ConfigReference.Entry): entry is string | ConfigReference.Local {
  return typeof entry === "string"
    ? // On Windows `path.isAbsolute` also accepts `C:\...`, `D:/...` and `\\server\share`, which would otherwise read as SCP remotes.
      entry.startsWith(".") || entry.startsWith("~") || path.isAbsolute(entry)
    : "path" in entry
}

function localPath(directory: string, home: string, value: string) {
  return path.resolve(directory, FSUtil.expandHome(value, home))
}

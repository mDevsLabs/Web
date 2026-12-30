export * as SubagentDepth from "./subagent-depth.js"

import { Effect } from "effect"
import { Config } from "../config.js"
import { type ConfigOriginRoots, estAutorise, resolveEntryOrigin } from "../security/workspace-trust.js"
import type { SessionSchema } from "./schema.js"

/**
 * The configured limit if another generation of children would exceed it.
 * SEC-10 : un document projet ne peut qu'abaisser la limite, jamais l'augmenter.
 */
export const reached = Effect.fnUntraced(function* <E>(
  parent: SessionSchema.Info,
  sessions: { readonly get: (id: SessionSchema.ID) => Effect.Effect<SessionSchema.Info | undefined, E> },
  config: Config.Interface,
  roots: ConfigOriginRoots = {},
) {
  const entries = yield* config.entries()
  const trustedEntries = entries.filter((entry) => estAutorise(resolveEntryOrigin(entry, roots), "flags"))
  const baseLimit = Config.latest(trustedEntries, "experimental")?.subagent_depth ?? 2
  const projectLimits = entries
    .filter((entry) => entry.type === "document" && !estAutorise(resolveEntryOrigin(entry, roots), "flags"))
    .flatMap((entry) =>
      entry.type === "document" && typeof entry.info.experimental?.subagent_depth === "number"
        ? [entry.info.experimental.subagent_depth]
        : [],
    )
  const limit = projectLimits.length > 0 ? Math.min(baseLimit, ...projectLimits) : baseLimit
  let current = parent
  for (let depth = 0; depth < limit; depth++) {
    if (!current.parentID) return undefined
    const next = yield* sessions.get(current.parentID)
    if (!next) return undefined
    current = next
  }
  return limit
})

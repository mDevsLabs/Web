export * as FlagResolve from "./resolve.js"

import { Context, Record } from "effect"
import { ConfigFlag } from "@mdevs/mai-schema/config/flag"
import type { Document, Entry } from "@mdevs/mai-schema/config"
import { type ConfigOriginRoots, estAutorise, resolveEntryOrigin } from "../security/workspace-trust.js"

export interface State {
  readonly enabled: boolean
  /** Where `enabled` came from, highest priority first. */
  readonly source: "env" | "config" | "default"
}

/**
 * `MAI_CODE_FLAGS`, a comma-separated list such as `artifacts,-media_blob`; a leading `-` turns a flag off, and
 * `all` enables all flags except opt-in-only flags and any disabled in the same list, as in `all,-media_blob`.
 */
export const Overrides = Context.Reference<string | undefined>("@mdevs/mai-Flag/Overrides", {
  defaultValue: () => process.env.MAI_CODE_FLAGS,
})

// Any other channel, such as a release or a branch preview build, keeps flags off so none turns on by accident.
const onByDefault = (channel: string) => channel === "local" || channel === "dev"

/**
 * SEC-10 : résout les flags avec contrôle strict d'origine.
 * - `all_flags: true` est réservé aux origines autorisées à `"flags"` (system/global/explicit).
 * - Un document projet (trusté ou non), `env_content`, `integration` ou `unknown` ne peut
 *   jamais activer un flag (`true`) : il peut uniquement restreindre (`false`).
 */
export function resolve(input: {
  readonly entries: readonly Entry[]
  readonly channel: string
  readonly overrides?: string
  readonly roots?: ConfigOriginRoots
}) {
  const env = new Map(
    (input.overrides ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item): [string, boolean] => (item.startsWith("-") ? [item.slice(1), false] : [item, true])),
  )
  const all = env.get(ConfigFlag.wildcard) === true
  const roots = input.roots ?? {}
  const docs = input.entries
    .filter((entry): entry is Document => entry.type === "document")
    .map((entry) => ({
      entry,
      canWiden: estAutorise(resolveEntryOrigin(entry, roots), "flags"),
    }))

  const latest = (key: ConfigFlag.Key | "all_flags") =>
    docs.findLast((item) => item.canWiden && item.entry.info.experimental?.[key] !== undefined)?.entry.info
      .experimental?.[key]
  const allFlags = latest("all_flags") === true

  // Un document non privilégié ne peut que poser `false` (restriction uniquement).
  const restrictedOff = new Set<string>()
  for (const item of docs) {
    if (item.canWiden || !item.entry.info.experimental) continue
    for (const [k, v] of Object.entries(item.entry.info.experimental)) {
      if (v === false) restrictedOff.add(k)
    }
  }

  return Record.map(ConfigFlag.registry, (_, key): State => {
    if (ConfigFlag.localOnly.has(key) && !onByDefault(input.channel)) return { enabled: false, source: "default" }
    const optInOnly = ConfigFlag.optInOnly.has(key)
    const override = env.get(key) ?? (all && !optInOnly ? true : undefined)
    if (override !== undefined) return { enabled: override, source: "env" }
    if (restrictedOff.has(key)) return { enabled: false, source: "config" }
    const configured = latest(key) ?? (allFlags && !optInOnly ? true : undefined)
    const [enabled, source]: [boolean, State["source"]] =
      configured !== undefined ? [configured, "config"] : [!optInOnly && onByDefault(input.channel), "default"]
    return { enabled, source }
  })
}

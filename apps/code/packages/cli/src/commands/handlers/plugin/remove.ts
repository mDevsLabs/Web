import { EOL } from "node:os"
import { readFile, rename, writeFile } from "node:fs/promises"
import { Effect } from "effect"
import { uninstallMaiPlugin } from "@mdevs/mai-auth"
import { applyEdits, modify, parse, type ParseError } from "jsonc-parser"
import { Global } from "@mdevs/mai-util/global"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { Config } from "../../../config"
import { resolveConfigPath } from "../mcp/add"
import {
  fetchMaiPlugins,
  looksLikeNpmOrLocalPluginSpec,
  notifyRunningMaiServerReload,
  requireMaiCliSession,
  resolveMaiPluginCatalogMatch,
  resolveMaiUserPluginMatch,
  resolveOptionalMaiCliSession,
  syncAfterMaiCliMutation,
  unwrapMaiApi,
} from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.plugin.commands.remove,
  Effect.fn("cli.plugin.remove")(function* (input) {
    if (input.mai) {
      const { session } = yield* requireMaiCliSession()
      const snap = yield* Effect.promise(() => fetchMaiPlugins(session.token)).pipe(
        Effect.flatMap((res) => unwrapMaiApi(res, session)),
      )
      const builtin = resolveMaiPluginCatalogMatch(snap, input.package)
      if (builtin?.installed) {
        yield* Effect.promise(() => uninstallMaiPlugin(session.token, builtin.id, "builtin")).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, session)),
        )
        yield* syncAfterMaiCliMutation(session.token)
        process.stdout.write(`Plugin mAI Web « ${builtin.name} » supprimé de votre compte.${EOL}`)
        return
      }
      const user = resolveMaiUserPluginMatch(snap, input.package)
      if (user) {
        yield* Effect.promise(() => uninstallMaiPlugin(session.token, user.id, "user")).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, session)),
        )
        yield* syncAfterMaiCliMutation(session.token)
        process.stdout.write(`Plugin personnel « ${user.name} » supprimé de votre compte.${EOL}`)
        return
      }
      return yield* Effect.fail(new Error(`Plugin mAI Web introuvable ou non installé : « ${input.package} »`))
    }

    const global = yield* Global.Service
    const configPath = yield* Effect.promise(() => resolveConfigPath(global.config))
    const server = yield* Effect.promise(() => removePluginConfig(configPath, input.package))
    const config = yield* Config.Service
    const info = yield* config.get()
    const tui = configured(info.plugins, input.package)
    if (tui)
      yield* config.update((draft) => {
        draft.plugins = draft.plugins?.filter((entry) => !matches(entry, input.package))
      })

    const removed = [server ? configPath : undefined, tui ? config.path : undefined].filter(
      (file) => file !== undefined,
    )
    if (removed.length) {
      yield* notifyRunningMaiServerReload()
      process.stdout.write(`Plugin « ${input.package} » supprimé de ${removed.join(", ")}${EOL}`)
      return
    }

    if (!looksLikeNpmOrLocalPluginSpec(input.package)) {
      const sessionCtx = resolveOptionalMaiCliSession()
      if (sessionCtx) {
        const snap = yield* Effect.promise(() => fetchMaiPlugins(sessionCtx.session.token)).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, sessionCtx.session)),
          Effect.catch(() => Effect.succeed(undefined)),
        )
        const builtin = snap ? resolveMaiPluginCatalogMatch(snap, input.package) : undefined
        if (builtin?.installed) {
          yield* Effect.promise(() => uninstallMaiPlugin(sessionCtx.session.token, builtin.id, "builtin")).pipe(
            Effect.flatMap((res) => unwrapMaiApi(res, sessionCtx.session)),
          )
          yield* syncAfterMaiCliMutation(sessionCtx.session.token)
          process.stdout.write(`Plugin mAI Web « ${builtin.name} » supprimé de votre compte.${EOL}`)
          return
        }
        const user = snap ? resolveMaiUserPluginMatch(snap, input.package) : undefined
        if (user) {
          yield* Effect.promise(() => uninstallMaiPlugin(sessionCtx.session.token, user.id, "user")).pipe(
            Effect.flatMap((res) => unwrapMaiApi(res, sessionCtx.session)),
          )
          yield* syncAfterMaiCliMutation(sessionCtx.session.token)
          process.stdout.write(`Plugin personnel « ${user.name} » supprimé de votre compte.${EOL}`)
          return
        }
      }
    }

    process.stdout.write(`Le plugin « ${input.package} » n’est pas configuré${EOL}`)
  }),
)

export async function removePluginConfig(configPath: string, spec: string) {
  const text = await readFile(configPath, "utf8").catch((error) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return undefined
    throw error
  })
  if (text === undefined) return false
  const errors: ParseError[] = []
  const config: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof config !== "object" || config === null || Array.isArray(config))
    throw new Error(`Configuration globale invalide : ${configPath}`)
  const plugins = "plugins" in config ? config.plugins : undefined
  if (plugins !== undefined && !Array.isArray(plugins))
    throw new Error(`Configuration plugins invalide : ${configPath}`)
  if (!configured(plugins, spec)) return false

  const updated = applyEdits(
    text,
    modify(
      text,
      ["plugins"],
      plugins?.filter((entry) => !matches(entry, spec)),
      {
        formattingOptions: { tabSize: 2, insertSpaces: true },
      },
    ),
  )
  const temporary = configPath + ".tmp"
  await writeFile(temporary, updated.endsWith("\n") ? updated : updated + "\n", { mode: 0o600 })
  await rename(temporary, configPath)
  return true
}

function configured(plugins: readonly unknown[] | undefined, spec: string) {
  return plugins?.some((entry) => matches(entry, spec)) ?? false
}

function matches(entry: unknown, spec: string) {
  return entry === spec || (typeof entry === "object" && entry !== null && "package" in entry && entry.package === spec)
}

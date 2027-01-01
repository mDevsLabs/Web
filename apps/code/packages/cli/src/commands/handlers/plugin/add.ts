import { EOL } from "node:os"
import path from "node:path"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { Effect, Option } from "effect"
import { installMaiPlugin } from "@mdevs/mai-auth"
import { applyEdits, modify, parse, type ParseError } from "jsonc-parser"
import { Global } from "@mdevs/mai-util/global"
import { Npm } from "@mdevs/mai-util/npm"
import { Host } from "@mdevs/mai-plugin/host"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { resolveConfigPath } from "../mcp/add"
import { Config } from "../../../config"
import {
  fetchMaiPlugins,
  isWebOnlyOauthPlugin,
  looksLikeNpmOrLocalPluginSpec,
  notifyRunningMaiServerReload,
  promptCredentialField,
  requireMaiCliSession,
  resolveMaiPluginCatalogMatch,
  resolveOptionalMaiCliSession,
  syncAfterMaiCliMutation,
  unwrapMaiApi,
  updateMaiPlugin,
} from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.plugin.commands.add,
  Effect.fn("cli.plugin.add")(function* (input) {
    const suppliedToken = Option.getOrUndefined(input.token)?.trim()
    const suppliedFields = Option.getOrUndefined(input.field)

    // Détecte d'abord une cible du catalogue mAI Web (`--mai` ou ID connu sans préfixe npm/Git).
    const maybeMaiSession = input.mai
      ? yield* requireMaiCliSession()
      : !looksLikeNpmOrLocalPluginSpec(input.package)
        ? resolveOptionalMaiCliSession()
        : null

    if (maybeMaiSession) {
      const snapshot = yield* Effect.promise(() => fetchMaiPlugins(maybeMaiSession.session.token)).pipe(
        Effect.flatMap((res) => unwrapMaiApi(res, maybeMaiSession.session)),
        Effect.catch((err) => (input.mai ? Effect.fail(err) : Effect.succeed(undefined))),
      )
      const match = snapshot ? resolveMaiPluginCatalogMatch(snapshot, input.package) : undefined
      if (match || input.mai) {
        if (!match) {
          return yield* Effect.fail(
            new Error(
              `Plugin mAI Web introuvable dans le catalogue : « ${input.package} ». Exécutez « mai plugin list --mai ».`,
            ),
          )
        }

        const installed = yield* Effect.promise(() => installMaiPlugin(maybeMaiSession.session.token, match.id)).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, maybeMaiSession.session)),
        )
        process.stdout.write(`Plugin mAI Web « ${match.name} » (${match.id}) installé.${EOL}`)

        const integration = installed.catalog.find((item) => item.id === match.id)?.integration
        const catalogEntry = installed.catalog.find((item) => item.id === match.id)
        if (integration && catalogEntry && isWebOnlyOauthPlugin(catalogEntry)) {
          if (suppliedToken || (suppliedFields && Object.keys(suppliedFields).length > 0)) {
            process.stderr.write(
              `Le plugin OAuth « ${match.name} » se connecte uniquement sur mAI Web (les jetons locaux ne sont pas acceptés dans le CLI).${EOL}`,
            )
          }
          if (integration.connected) {
            process.stdout.write(
              `Plugin OAuth « ${match.name} » déjà connecté sur mAI Web (${integration.accountCount ?? 1} compte(s)) : synchronisé automatiquement.${EOL}`,
            )
          } else {
            const targetPath = integration.webUrl ?? `/tools/plugins/${match.id}`
            process.stdout.write(
              `Le plugin OAuth « ${match.name} » n’est connectable que sur mAI Web (${targetPath}). Connectez-y votre compte, puis relancez « mai sync » ou rechargez la session.${EOL}`,
            )
          }
        } else if (integration) {
          let token = suppliedToken
          let fields = suppliedFields
          if (!token && (!fields || Object.keys(fields).length === 0) && process.stdin.isTTY && process.stdout.isTTY) {
            if (integration.fields.length > 0) {
              const collected: Record<string, string> = {}
              for (const field of integration.fields) {
                collected[field.key] = yield* promptCredentialField({
                  label: `${match.name} — ${field.label}`,
                  placeholder: field.placeholder,
                  secret: field.secret !== false,
                  required: true,
                })
              }
              fields = collected
            } else {
              token = yield* promptCredentialField({
                label: `${match.name} — ${integration.label}`,
                placeholder: integration.placeholder,
                secret: true,
                required: true,
              })
            }
          }

          if (token || (fields && Object.keys(fields).length > 0)) {
            yield* Effect.promise(() =>
              updateMaiPlugin(maybeMaiSession.session.token, match.id, {
                kind: "builtin",
                ...(token ? { token } : {}),
                ...(fields ? { fields } : {}),
              }),
            ).pipe(Effect.flatMap((res) => unwrapMaiApi(res, maybeMaiSession.session)))
            process.stdout.write(`Jeton d’intégration enregistré pour « ${match.name} ».${EOL}`)
          } else if (!integration.connected) {
            process.stdout.write(
              `Configurez le jeton via « mai plugin add ${match.id} --mai --token <CLE> »${integration.helpUrl ? ` (aide : ${integration.helpUrl})` : ""}.${EOL}`,
            )
          }
        }
        yield* syncAfterMaiCliMutation(maybeMaiSession.session.token)
        return
      }
    }

    if (!(yield* Effect.promise(() => Npm.isInstallablePackage(input.package))))
      return yield* Effect.fail(
        new Error("La cible du plugin doit être un ID du catalogue mAI Web, un paquet npm ou un spécificateur Git"),
      )
    const npm = yield* Npm.Service
    const installed = yield* npm.add(input.package)
    const entrypoints = Host.resolve(installed)
    const target = configurationTarget(entrypoints)
    if (!target)
      return yield* Effect.fail(
        new Error(`Le paquet plugin ne contient aucun point d’entrée serveur, GUI ou TUI : ${input.package}`),
      )
    const warning = legacyGuiWarning(input.package, entrypoints)
    if (warning) process.stderr.write(warning + EOL)

    if (target === "server") {
      const global = yield* Global.Service
      const configPath = yield* Effect.promise(() => resolveConfigPath(global.config))
      const changed = yield* Effect.promise(() => writePluginConfig(configPath, input.package))
      process.stdout.write(
        changed
          ? `Plugin « ${input.package} » installé et ajouté dans ${configPath}${EOL}`
          : `Le plugin « ${input.package} » est déjà configuré dans ${configPath}${EOL}`,
      )
      yield* notifyRunningMaiServerReload()
      return
    }

    const config = yield* Config.Service
    const info = yield* config.get()
    const previous = yield* Effect.promise(() => configured(info.plugins, input.package))
    yield* config.update((draft) => {
      const plugins = (draft.plugins ??= [])
      if (plugins.some((entry) => targetOf(entry) === input.package)) return
      const index = previous === undefined ? -1 : plugins.findIndex((entry) => targetOf(entry) === previous)
      if (index < 0) {
        plugins.push(input.package)
        return
      }
      const entry = plugins[index]
      plugins[index] = typeof entry === "string" ? input.package : { ...entry, package: input.package }
    })
    yield* notifyRunningMaiServerReload()
    process.stdout.write(`Plugin TUI « ${input.package} » installé et ajouté dans ${config.path}${EOL}`)
  }),
)

// The server lists packages with a server or GUI part, and the TUI loads their TUI parts from that list; the desktop
// app reads GUI parts only from the global mai.json. Only a TUI-only package belongs in the TUI's own config.
export function configurationTarget(entrypoints: Host.Entrypoints) {
  if (entrypoints.server || entrypoints.gui) return "server" as const
  if (entrypoints.tui) return "tui" as const
}

export function legacyGuiWarning(spec: string, entrypoints: Host.Entrypoints) {
  if (entrypoints.gui?.format !== "legacy-cjs") return undefined
  return `Avertissement : le plugin « ${spec} » exporte un bundle CommonJS ./gui-experimental obsolète qui n’est plus pris en charge par mAI Code Desktop ; exportez plutôt un manifeste Psychoscript plugin.toml depuis ./gui-experimental.`
}
export async function writePluginConfig(configPath: string, spec: string) {
  const text = await readFile(configPath, "utf8").catch((error) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return "{}"
    throw error
  })
  const errors: ParseError[] = []
  const config: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof config !== "object" || config === null || Array.isArray(config))
    throw new Error(`Configuration globale invalide : ${configPath}`)
  const plugins = "plugins" in config ? config.plugins : undefined
  if (plugins !== undefined && !Array.isArray(plugins))
    throw new Error(`Configuration plugins invalide : ${configPath}`)
  const list = plugins ?? []
  if (list.some((entry) => targetOf(entry) === spec)) return false
  const previous = await configured(plugins, spec)
  const index = previous === undefined ? -1 : list.findIndex((entry) => targetOf(entry) === previous)
  const formattingOptions = { tabSize: 2, insertSpaces: true }
  // Cibler l'élément modifié dans l'AST JSONC préserve les commentaires et les options existantes.
  const edits = (() => {
    if (index < 0) {
      return plugins === undefined
        ? modify(text, ["plugins"], [spec], { formattingOptions })
        : modify(text, ["plugins", -1], spec, { formattingOptions, isArrayInsertion: true })
    }
    const entry = list[index]
    return typeof entry === "string"
      ? modify(text, ["plugins", index], spec, { formattingOptions })
      : modify(text, ["plugins", index, "package"], spec, { formattingOptions })
  })()

  const updated = applyEdits(text, edits)
  await mkdir(path.dirname(configPath), { recursive: true })
  const temporary = configPath + ".tmp"
  await writeFile(temporary, updated.endsWith("\n") ? updated : updated + "\n", { mode: 0o600 })
  await rename(temporary, configPath)
  return true
}

function targetOf(entry: unknown) {
  if (typeof entry === "string") return entry
  if (typeof entry === "object" && entry !== null && "package" in entry && typeof entry.package === "string")
    return entry.package
}

async function configured(plugins: readonly unknown[] | undefined, spec: string) {
  if (!plugins?.length) return
  const targets = plugins.map(targetOf)
  if (targets.includes(spec)) return spec
  if (!(await Npm.isRegistryPackage(spec))) return
  const name = await Npm.installs(spec)
  if (!name) return
  // A named Git spec can also start with "name@". Never replace it with a registry package.
  for (const target of targets) {
    if (target === name || (target?.startsWith(name + "@") && (await Npm.isRegistryPackage(target)))) return target
  }
}

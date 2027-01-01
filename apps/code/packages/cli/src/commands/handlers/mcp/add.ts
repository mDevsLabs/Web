import { EOL } from "node:os"
import path from "node:path"
import { readFile, stat, writeFile } from "node:fs/promises"
import { Effect, Option } from "effect"
import { applyEdits, modify } from "jsonc-parser"
import { Global } from "@mdevs/mai-util/global"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { notifyRunningMaiServerReload } from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.mcp.commands.add,
  Effect.fn("cli.mcp.add")(function* (input) {
    const url = Option.getOrUndefined(input.url)
    const headers = Option.getOrUndefined(input.header)
    const environment = Option.getOrUndefined(input.env)
    // The CLI framework strands `--` operands on the root command, so read the local server command
    // straight from argv after `--`. This also lets the command carry its own flags (e.g. `npx -y`).
    const dash = process.argv.indexOf("--")
    const command = dash === -1 ? [...input.command] : process.argv.slice(dash + 1)

    const hasCommand = command.length > 0
    if (url && hasCommand)
      return yield* Effect.fail(new Error("Fournissez soit --url <url>, soit une commande après --, pas les deux"))
    if (!url && !hasCommand)
      return yield* Effect.fail(new Error("Fournissez soit --url <url>, soit une commande après --"))
    if (url && !URL.canParse(url)) return yield* Effect.fail(new Error(`URL invalide : ${url}`))
    if (url && environment) return yield* Effect.fail(new Error("--env est réservé aux serveurs MCP locaux"))
    if (hasCommand && headers) return yield* Effect.fail(new Error("--header est réservé aux serveurs MCP distants"))

    const server = url
      ? { type: "remote" as const, url, ...(headers ? { headers } : {}) }
      : { type: "local" as const, command, ...(environment ? { environment } : {}) }

    const global = yield* Global.Service
    const configPath = yield* Effect.promise(() => resolveConfigPath(input.global ? global.config : process.cwd()))
    yield* Effect.promise(() => write(configPath, input.name, server))
    yield* notifyRunningMaiServerReload()
    process.stdout.write(`Serveur MCP « ${input.name} » ajouté dans ${configPath}` + EOL)
  }),
)

export async function resolveConfigPath(directory: string) {
  const candidates = [
    path.join(directory, "mai.json"),
    path.join(directory, "mai.jsonc"),
    path.join(directory, ".mai", "mai.json"),
    path.join(directory, ".mai", "mai.jsonc"),
  ]
  for (const candidate of candidates) {
    if (
      await stat(candidate).then(
        (info) => info.isFile(),
        () => false,
      )
    )
      return candidate
  }
  return candidates[0]
}

async function write(configPath: string, name: string, server: unknown) {
  const text = await readFile(configPath, "utf8").catch((error) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return "{}"
    throw error
  })
  const edits = modify(text, ["mcp", "servers", name], server, {
    formattingOptions: { tabSize: 2, insertSpaces: true },
  })
  await writeFile(configPath, applyEdits(text, edits))
}

import fs from "node:fs"
import path from "node:path"
import { Schema } from "effect"
import { Info, SchemaURL } from "../src/config/schema"

const target = process.argv[2]
if (!target) throw new Error("A schema output path is required")

function formatJsonWithBiome(input: string) {
  const codeRoot = path.resolve(import.meta.dirname, "../../..")
  const candidates = [
    path.join(codeRoot, "node_modules/.bin/biome"),
    path.resolve(codeRoot, "../../node_modules/.bin/biome"),
  ]
  const biomeBin = candidates.find((candidate) => fs.existsSync(candidate)) ?? Bun.which("biome") ?? "biome"
  const virtualPath = path.join(codeRoot, "packages/cli/config.schema.json")
  const proc = Bun.spawnSync([biomeBin, "format", "--stdin-file-path", virtualPath], {
    cwd: codeRoot,
    stdin: new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
  })
  if (proc.exitCode !== 0) {
    throw new Error(`Échec du formatage Biome du schéma CLI : ${proc.stderr.toString().trim()}`)
  }
  return proc.stdout.toString()
}

const document = Schema.toJsonSchemaDocument(Info, { onExcessProperty: "error" })
const content = formatJsonWithBiome(
  JSON.stringify({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: SchemaURL,
    ...document.schema,
    ...(Object.keys(document.definitions).length ? { $defs: document.definitions } : {}),
  }),
)

if (process.argv.includes("--check")) {
  if ((await Bun.file(target).text()) !== content) {
    console.error("Generated CLI config schema is stale. Run `bun run generate` from services/site.")
    process.exit(1)
  }
  process.exit(0)
}

await Bun.write(target, content)

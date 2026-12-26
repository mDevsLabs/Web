import fs from "node:fs"
import path from "node:path"

// Sous Bun 1.5.0, tout fichier qui charge transitivement `runtime-plugin-support.bun.ts`
// (via `src/app`, `src/plugin/context`, etc.) installe un hook `onLoad()` qui bloque
// `@opentui/core/testing` dans les fichiers suivants du même worker. On calcule donc
// le graphe d'imports inverses afin d'exécuter les tests indépendants en un lot et
// chaque test dépendant de ce hook isolément (en mémoire limitée).
function findAppHostedTests(): Set<string> {
  const importers = new Map<string, Set<string>>()
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8")
        for (const match of text.matchAll(/(?:from|import\s*\(|import\s+)\s*["'](\.[^"']+)["']/g)) {
          const target = path.resolve(path.dirname(full), match[1]!)
          const candidates = [
            target,
            `${target}.ts`,
            `${target}.tsx`,
            `${target}.bun.ts`,
            path.join(target, "index.ts"),
            path.join(target, "index.tsx"),
          ]
          const found = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
          if (!found) continue
          const rel = path.relative(process.cwd(), found).replaceAll("\\", "/")
          let list = importers.get(rel)
          if (!list) {
            list = new Set()
            importers.set(rel, list)
          }
          list.add(path.relative(process.cwd(), full).replaceAll("\\", "/"))
        }
      }
    }
  }
  walk("src")
  walk("test")
  const queue = ["src/plugin/runtime-plugin-support.bun.ts", "src/plugin/context.tsx"]
  const visited = new Set(queue)
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const importer of importers.get(current) ?? []) {
      if (visited.has(importer)) continue
      visited.add(importer)
      queue.push(importer)
    }
  }
  return visited
}

const args = process.argv.slice(2)
const hasPositional = args.some((arg) => !arg.startsWith("-"))
const baseFlags = ["--timeout", "30000", "--only-failures"]

if (hasPositional) {
  const child = Bun.spawn({
    cmd: [process.execPath, "test", ...baseFlags, ...args],
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  })
  process.exitCode = await child.exited
} else {
  const glob = new Bun.Glob("**/*.test.{ts,tsx}")
  const files = (await Array.fromAsync(glob.scan({ cwd: process.cwd() })))
    .filter(
      (file) => !file.startsWith("node_modules/") && !file.startsWith("dist/") && !file.includes("/node_modules/"),
    )
    .map((file) => file.replaceAll("\\", "/"))
    .sort()

  const appHostedSet = findAppHostedTests()
  const plain = files.filter((file) => !appHostedSet.has(file))
  const appHosted = files.filter((file) => appHostedSet.has(file))
  console.log(`[tui] lot groupé : ${plain.length} fichiers ; exécution isolée : ${appHosted.length} fichiers`)

  let exitCode = 0
  if (plain.length > 0) {
    const child = Bun.spawn({
      cmd: [process.execPath, "test", ...baseFlags, "--no-isolate", ...args, ...plain],
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    })
    const code = await child.exited
    if (code !== 0) exitCode = code
  }

  for (const file of appHosted) {
    const child = Bun.spawn({
      cmd: [process.execPath, "test", ...baseFlags, ...args, file],
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    })
    const code = await child.exited
    if (code !== 0) exitCode = code
  }

  process.exitCode = exitCode
}

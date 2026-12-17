#!/usr/bin/env bun

import { $ } from "bun"
import { createHash } from "node:crypto"
import { mkdir, rm } from "fs/promises"
import path from "path"
import { Script } from "@mdevs/mai-script"
import { embed } from "@mdevs/mai-script/highlights"
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin"
import type { BunPlugin } from "bun"
import pkg from "../package.json"
import { discoverPluginRuntimeSpecifiers, pluginRuntimeLoaderCode } from "@mdevs/mai-plugin/runtime-modules"
import { buildAppArchive } from "./app-assets"
import { verifyArtifact, verifySimulationGraph } from "./verify-artifact"
import { resolveMaiCodePty } from "./mai-pty"
import { resolveRipgrep } from "./ripgrep"
import { NativeArch } from "../../../script/native-arch"

const dir = path.resolve(import.meta.dirname, "..")
const binary = "mai"
const outdir = path.resolve(
  dir,
  process.argv.find((arg) => arg.startsWith("--outdir="))?.slice("--outdir=".length) ?? "dist",
)
if (outdir === dir) throw new Error("--outdir must not be the package directory")
process.chdir(dir)

await rm(outdir, { recursive: true, force: true })

const singleFlag = process.argv.includes("--single")
const baselineFlag = process.argv.includes("--baseline")
const requestedTarget = process.env.MAI_CODE_TARGET
const skipInstall = process.argv.includes("--skip-install")
const skipWebUi = process.argv.includes("--skip-web-ui")
// For builds without network access that put their own rg on PATH, such as Nix.
const skipRipgrep = process.argv.includes("--skip-ripgrep")
const solidPlugin = createSolidTransformPlugin()
const highlights = Script.preview ? undefined : embed(process.env.MAI_CODE_RELEASE_NOTES)
const releaseAssets = new Map<string, Promise<Map<string, string>>>()

const allTargets: {
  os: string
  arch: "arm64" | "x64"
  abi?: "musl"
  avx2?: false
}[] = [
  { os: "linux", arch: "arm64" },
  { os: "linux", arch: "x64" },
  { os: "linux", arch: "x64", avx2: false },
  { os: "linux", arch: "arm64", abi: "musl" },
  { os: "linux", arch: "x64", abi: "musl" },
  { os: "linux", arch: "x64", abi: "musl", avx2: false },
  { os: "darwin", arch: "arm64" },
  { os: "darwin", arch: "x64" },
  { os: "darwin", arch: "x64", avx2: false },
  { os: "win32", arch: "arm64" },
  { os: "win32", arch: "x64" },
  { os: "win32", arch: "x64", avx2: false },
]

const targets =
  requestedTarget !== undefined
    ? allTargets.filter((item) => targetName(item) === `${binary}-${requestedTarget}`)
    : singleFlag
      ? allTargets.filter((item) => {
          if (item.os !== process.platform || item.arch !== process.arch) return false
          if (item.abi !== undefined) return false
          if (item.arch === "arm64") return true
          return baselineFlag ? item.avx2 === false : item.avx2 !== false
        })
      : allTargets
if (!targets.length) throw new Error(`Unknown build target: ${requestedTarget}`)

// Bun 1.4.4 skips native packages for the other libc by default, but the musl targets need them.
if (!skipInstall)
  await $`bun install --os="*" --cpu="*" --libc="*" @opentui/core@${pkg.dependencies["@opentui/core"]} @opencode/pty@${pkg.dependencies["@opencode/pty"]}`
const appArchive = path.join(dir, ".cache", "bun-app-archive.bin")
await Bun.write(appArchive, await buildAppArchive(Script.channel, Script.version, { skipBuild: skipWebUi }))
const appAssetsPlugin: BunPlugin = {
  name: "mai-app-assets",
  setup(build) {
    build.onResolve({ filter: /^virtual:mai-app-assets$/ }, () => ({
      path: "mai-app-assets",
      namespace: "mai",
    }))
    build.onLoad({ filter: /^mai-app-assets$/, namespace: "mai" }, () => ({
      loader: "js",
      // Embedded as a file, not a string: its bytes go into the executable once and unencoded.
      contents: `import { readFileSync } from "node:fs"
import archive from ${JSON.stringify(appArchive.replaceAll("\\", "/"))} with { type: "file" }
export default () => readFileSync(archive)`,
    }))
  },
}
const pluginRuntimeEntries = discoverPluginRuntimeSpecifiers()
const pluginRuntimeModulesSource = [
  "export const resolveHostPackageRoots = () => []",
  "const modules = {",
  ...[...pluginRuntimeEntries.keys()].map(
    (specifier) => `  ${JSON.stringify(specifier)}: ${pluginRuntimeLoaderCode(specifier, pluginRuntimeEntries)},`,
  ),
  "}",
  "export const loadRuntimeModules = () => modules",
].join("\n")
const pluginRuntimePlugin: BunPlugin = {
  name: "mai-plugin-runtime",
  setup(build) {
    build.onLoad({ filter: /plugin[/\\]src[/\\]runtime-modules\.ts$/ }, () => ({
      contents: pluginRuntimeModulesSource,
      loader: "ts",
    }))
    build.onLoad({ filter: /[/\\]internal[/\\]httpApi(?:Scalar|Swagger)\.js$/ }, () => ({
      contents:
        'export const css = ""; export const javascript = \'document.body.textContent = "Scalar/Swagger UI assets are not bundled in mAI Code"\'',
      loader: "js",
    }))
  },
}
// Bun drops `export * from "ws"` in this sideEffects-free module, leaving NodeWS.WebSocketServer undefined and
// failing every WebSocket upgrade in the compiled binary. Bun's built-in ws has no PerMessageDeflate.
const wsReexportPlugin: BunPlugin = {
  name: "ws-named-reexports",
  setup(build) {
    build.onLoad({ filter: /platform-node-shared[/\\]dist[/\\]NodeWS\.js$/ }, () => ({
      contents:
        'export { createWebSocketStream, extension, Receiver, Sender, subprotocol, WebSocket, WebSocketServer } from "ws"',
      loader: "js",
    }))
  },
}

for (const item of targets) {
  const maiPty = await resolveMaiCodePty({
    platform: item.os,
    arch: item.arch,
    ...(item.os === "linux" ? { libc: item.abi ?? "glibc" } : {}),
  })
  const maiPtyPlugin: BunPlugin = {
    name: "mai-pty-binary",
    setup(build) {
      build.onLoad({ filter: /persistent-pty[/\\]pty-binding\.ts$/ }, () => ({
        loader: "js",
        contents: maiPty
          ? `import file from ${JSON.stringify(maiPty.source)} with { type: "file" }
export default { path: file, version: ${JSON.stringify(maiPty.version)}, sha256: ${JSON.stringify(maiPty.sha256)} }`
          : "export default undefined",
      }))
    },
  }
  const ripgrep = skipRipgrep ? undefined : await resolveRipgrep(item)
  const ripgrepPlugin: BunPlugin = {
    name: "ripgrep-binary",
    setup(build) {
      build.onLoad({ filter: /ripgrep[/\\]bundled\.ts$/ }, () => ({
        loader: "js",
        contents: ripgrep
          ? `import file from ${JSON.stringify(ripgrep.path.replaceAll("\\", "/"))} with { type: "file" }
export default { path: file, sha256: ${JSON.stringify(ripgrep.sha256)} }`
          : "export default undefined",
      }))
    },
  }
  const simulationInputs = new Set<string>()
  const simulationGraphPlugin: BunPlugin = {
    name: "mai-simulation-graph",
    setup(build) {
      build.onLoad(
        { filter: /packages[/\\]simulation[/\\]src[/\\](frontend[/\\](simulation|server)|control-server)\.ts$/ },
        (args) => void simulationInputs.add(args.path),
      )
    },
  }
  const parcelWatcherPackage = `@parcel/watcher-${item.os}-${item.arch}${item.os === "linux" ? `-${item.abi ?? "glibc"}` : ""}`
  const parcelWatcherPlugin: BunPlugin = {
    name: "parcel-watcher-binding",
    setup(build) {
      build.onLoad({ filter: /filesystem[/\\]watcher-binding\.ts$/ }, () => ({
        contents: `export default () => require(${JSON.stringify(parcelWatcherPackage)})`,
        loader: "js",
      }))
    },
  }
  // The machine link's Iroh binding: this target's native package is embedded, and a target with none (Intel Macs)
  // gets `undefined`, which the server takes as Iroh being unavailable.
  const irohPackage =
    item.os === "darwin" && item.arch === "x64"
      ? undefined
      : `@number0/iroh-${item.os}-${item.arch}${item.os === "linux" ? `-${item.abi === "musl" ? "musl" : "gnu"}` : item.os === "win32" ? "-msvc" : ""}`
  const irohBindingPlugin: BunPlugin = {
    name: "iroh-binding",
    setup(build) {
      build.onLoad({ filter: /machine[/\\]iroh-binding\.ts$/ }, () => ({
        contents: `export default async () => ${irohPackage ? `require(${JSON.stringify(irohPackage)})` : "undefined"}`,
        loader: "js",
      }))
    },
  }
  const target = targetName(item)
  const name = target.replace(binary, "cli")
  const executablePath = await compileExecutable(item)
  console.log(`building ${name}`)
  const result = await Bun.build({
    entrypoints: ["./src/index.ts", "./src/photon-worker.ts"],
    tsconfig: "./tsconfig.json",
    plugins: [
      appAssetsPlugin,
      solidPlugin,
      parcelWatcherPlugin,
      irohBindingPlugin,
      maiPtyPlugin,
      ripgrepPlugin,
      pluginRuntimePlugin,
      wsReexportPlugin,
      simulationGraphPlugin,
    ],
    external: ["node-gyp"],
    format: "esm",
    minify: true,
    bytecode: true,
    sourcemap: Script.channel === "dev" || Script.channel === "local" ? "inline" : "none",
    splitting: true,
    compile: {
      autoloadBunfig: false,
      autoloadDotenv: false,
      autoloadTsconfig: true,
      autoloadPackageJson: true,
      target: target.replace(binary, "bun") as Bun.Build.CompileTarget,
      ...(executablePath ? { executablePath } : {}),
      outfile: path.join(outdir, name, "bin", binary),
      execArgv: [
        "--smol",
        `--user-agent=mai/${Script.channel}/${Script.version}/cli`,
        "--use-system-ca",
        "--no-warnings",
        "--",
      ],
      windows: {},
    },
    define: {
      MAI_CODE_VERSION: `'${Script.version}'`,
      MAI_CODE_CLI_NAME: "'mai'",
      MAI_CODE_CHANNEL: `'${Script.channel}'`,
      MAI_CODE_ARTIFACT: `'cli'`,
      ...(highlights ? { MAI_CODE_RELEASE_HIGHLIGHTS: JSON.stringify(highlights) } : {}),
      MAI_CODE_LIBC: item.os === "linux" ? `'${item.abi ?? "glibc"}'` : "undefined",
      // FFF_LIBC selects the fff native lib variant: "musl" or "gnu".
      FFF_LIBC: item.os === "linux" ? `'${item.abi ?? "gnu"}'` : "undefined",
      ...(item.os === "linux" ? { "process.env.OPENTUI_LIBC": JSON.stringify(item.abi ?? "glibc") } : {}),
    },
  })

  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }
  verifySimulationGraph(simulationInputs)
  const executableName = item.os === "win32" ? `${binary}.exe` : binary
  const binDir = path.join(outdir, name, "bin")
  // Bun writes external chunk *.map files alongside the compiled binary when splitting + sourcemap are enabled on dev.
  for (const file of new Bun.Glob("*.map").scanSync({ cwd: binDir })) {
    await rm(path.join(binDir, file), { force: true })
  }
  await NativeArch.verify(path.join(binDir, executableName), item.arch)

  await Bun.write(
    path.join(outdir, name, "package.json"),
    JSON.stringify(
      {
        name: `@mdevs/mai-${name}`,
        version: Script.version,
        license: "MIT",
        repository: { type: "git", url: "git+https://github.com/mDevsLabs/Web.git" },
        os: [item.os],
        cpu: [item.arch],
        files: [`bin/${executableName}`],
      },
      null,
      2,
    ),
  )
  await verifyArtifact(path.join(outdir, name))
}

async function compileExecutable(item: (typeof allTargets)[number]) {
  const release = process.env.BUN_COMPILE_RELEASE
  if (!release) return

  const platform = item.os === "win32" ? "windows" : item.os
  const name = [
    "bun",
    platform,
    item.arch === "arm64" ? "aarch64" : item.arch,
    item.abi,
    item.avx2 === false ? "baseline" : undefined,
  ]
    .filter(Boolean)
    .join("-")
  const cache = path.join(outdir, ".bun", release)
  const executable = path.join(cache, name, item.os === "win32" ? "bun.exe" : "bun")
  if (await Bun.file(executable).exists()) return executable

  await mkdir(cache, { recursive: true })
  const archive = path.join(cache, `${name}.zip`)
  const assets = await compileReleaseAssets(release)
  const url = assets.get(`${name}.zip`)
  if (!url) throw new Error(`Bun release ${release} does not include ${name}.zip`)
  const sumsUrl = assets.get("SHASUMS256.txt")
  if (!sumsUrl) throw new Error(`Bun release ${release} does not include SHASUMS256.txt`)
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN
  const headers = { Accept: "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  const [response, sums] = await Promise.all([fetch(url, { headers }), fetch(sumsUrl, { headers })])
  if (!response.ok) throw new Error(`Failed to download ${name} from Bun release ${release}: ${response.status}`)
  if (!sums.ok) throw new Error(`Failed to download Bun release ${release} checksums: ${sums.status}`)
  const expected = (await sums.text())
    .split("\n")
    .find((line) => line.trimEnd().endsWith(`  ${name}.zip`))
    ?.split(/\s+/)[0]
  if (!expected) throw new Error(`Missing checksum for ${name}.zip in Bun release ${release}`)
  // Stream to disk instead of `Bun.write(archive, response)`: passing the Response object
  // hangs forever if it gets GC'd mid-download (https://github.com/oven-sh/bun/issues/40278).
  const hash = createHash("sha256")
  const sink = Bun.file(archive).writer()
  for await (const chunk of response.body!) {
    hash.update(chunk)
    await sink.write(chunk)
  }
  await sink.end()
  if (hash.digest("hex") !== expected) {
    await rm(archive)
    throw new Error(`Checksum mismatch for ${name}.zip in Bun release ${release}`)
  }
  await $`unzip -oq ${archive} -d ${cache}`
  await rm(archive)
  return executable
}

function compileReleaseAssets(release: string) {
  const existing = releaseAssets.get(release)
  if (existing) return existing
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN
  // Beta builds each CLI in its own job; authenticated requests avoid the per-IP limit on shared runners.
  const pending = fetch(`https://api.github.com/repos/oven-sh/bun/releases/tags/${release}?cache=${Date.now()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Failed to resolve Bun release ${release}: ${response.status}`)
      const data: unknown = await response.json()
      if (typeof data !== "object" || data === null || !("assets" in data) || !Array.isArray(data.assets)) {
        throw new Error(`Bun release ${release} returned invalid metadata`)
      }
      return new Map(
        data.assets
          .filter(
            (asset): asset is { name: string; url: string } =>
              typeof asset === "object" &&
              asset !== null &&
              "name" in asset &&
              typeof asset.name === "string" &&
              "url" in asset &&
              typeof asset.url === "string",
          )
          .map((asset) => [asset.name, asset.url]),
      )
    })
    .catch((error) => {
      releaseAssets.delete(release)
      throw error
    })
  releaseAssets.set(release, pending)
  return pending
}

function targetName(item: (typeof allTargets)[number]) {
  return [
    binary,
    item.os === "win32" ? "windows" : item.os,
    item.arch,
    item.avx2 === false ? "baseline" : undefined,
    item.abi,
  ]
    .filter(Boolean)
    .join("-")
}

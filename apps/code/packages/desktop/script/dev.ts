import { $ } from "bun"
import { Database } from "bun:sqlite"
import { Option, Schema } from "effect"
import { createHash } from "node:crypto"
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
} from "node:fs"
import { constants, homedir, hostname, setPriority, tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareDevElectron } from "./dev-electron"
import { downloadCliToResources, windowsify } from "./utils"

type ServerSource = { type: "build" } | { type: "download"; version: string }

type DevOptions = { server: ServerSource; electron: string[] }

async function main() {
  process.env.MAI_CODE_CHANNEL = "local"
  process.env.MAI_CODE_VERSION ??= "2.0.0-local"
  process.env.MAI_CODE_DISABLE_CHANNEL_DB = "0"
  const options = selectOptions()

  if (options.server.type === "build") process.env.MAI_CODE_DESKTOP_SERVER_CHANNEL = "local"
  process.env.MAI_CODE_DESKTOP_ISOLATED_SERVER ??= "1"
  cloneLockedDevProfile()
  await prepareDesktop()
  await prepareDevServer(options.server)
  await startDesktop(options.electron)
}

async function ensureElectronInstalled(desktopRoot: string) {
  const { existsSync, readFileSync } = await import("node:fs")
  const { dirname } = await import("node:path")
  try {
    const entry = Bun.fileURLToPath(import.meta.resolve("electron"))
    const dir = dirname(entry)
    const rel = readFileSync(join(dir, "path.txt"), "utf8").trim()
    if (rel && existsSync(join(dir, "dist", rel))) return
  } catch {
    // Repli sur le script d'installation Electron si le binaire local est introuvable.
  }
  await $`bun run install-electron`.cwd(desktopRoot)
}

async function ensureIconsCopied(desktopRoot: string, channel: string) {
  const { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } = await import("node:fs")
  const marker = join(desktopRoot, "node_modules/.cache/mai-desktop-icons-channel")
  const sourceChannel = existsSync(join(desktopRoot, "icons", channel, "icon.png")) ? channel : "dev"
  const srcIcon = join(desktopRoot, "icons", sourceChannel, "icon.png")
  const dstIcon = join(desktopRoot, "resources/icons/icon.png")

  try {
    const cached = existsSync(marker) ? readFileSync(marker, "utf8").trim() : ""
    if (cached === sourceChannel && existsSync(srcIcon) && existsSync(dstIcon)) {
      const srcStat = statSync(srcIcon)
      const dstStat = statSync(dstIcon)
      if (dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) return
    }
  } catch {
    // Recopie les icônes en cas d'erreur de lecture du cache.
  }

  await $`bun ./script/copy-icons.ts ${channel}`.cwd(desktopRoot)
  try {
    mkdirSync(join(desktopRoot, "node_modules/.cache"), { recursive: true })
    writeFileSync(marker, sourceChannel)
  } catch {
    // Cache purement d'optimisation.
  }
}

async function prepareDesktop() {
  const desktopRoot = join(import.meta.dirname, "..")
  const channel = process.env.MAI_CODE_CHANNEL ?? "dev"
  await Promise.all([ensureElectronInstalled(desktopRoot), ensureIconsCopied(desktopRoot, channel)])

  if (process.platform === "darwin") process.env.ELECTRON_EXEC_PATH = await prepareDevElectron()
}

function selectOptions(): DevOptions {
  const args = process.argv.slice(2)
  const build = args.indexOf("--build-server")
  const download = args.indexOf("--download-server")

  if (build >= 0 && download >= 0) {
    throw new Error("--build-server and --download-server cannot be used together")
  }

  if (download >= 0 && !args[download + 1]) throw new Error("--download-server requires a version")
  const consumed = new Set([build, download, download >= 0 ? download + 1 : -1])

  return {
    server: download >= 0 ? { type: "download", version: args[download + 1] } : { type: "build" },
    electron: args.filter((_, index) => !consumed.has(index)),
  }
}

async function prepareDevServer(source: ServerSource) {
  if (process.env.MAI_CODE_DESKTOP_REUSE_SERVER !== "1") return prepareServer(source)

  if (source.type === "download") {
    return downloadCliToResources(source.version, windowsify("resources/mai-cli-dev"))
  }

  process.env.MAI_CODE_DESKTOP_CLI_DEV = join(import.meta.dirname, "../../cli")
}

async function prepareServer(source: ServerSource) {
  if (source.type === "download") return downloadCliToResources(source.version, windowsify("resources/mai-cli-dev"))
  const { existsSync } = await import("node:fs")
  const webUiIndex = join(import.meta.dirname, "../../app/dist/index.html")
  const forceWebUi = process.env.MAI_CODE_DESKTOP_BUILD_WEB_UI === "1" || process.argv.includes("--build-web-ui")
  if (forceWebUi || !existsSync(webUiIndex)) buildWebUi()
  process.env.MAI_CODE_DESKTOP_CLI_DEV = join(import.meta.dirname, "../../cli")

  if (process.platform !== "win32") return
  process.env.MAI_CODE_DESKTOP_WSL_CLI_BUILD = join(import.meta.dirname, "../../cli/script/build.ts")
  process.env.MAI_CODE_DESKTOP_WSL_CLI_OUTPUT = join(import.meta.dirname, "../resources/mai-cli-wsl")
}

// The source CLI serves packages/app/dist only to paired devices, and nothing on the way to the
// desktop window reads it, so it builds alongside startup instead of before it. Idle priority also
// lowers its disk and memory priority on Windows; below-normal still delayed the window by seconds.
function buildWebUi() {
  const started = performance.now()

  const build = Bun.spawn(["bun", "run", "build"], {
    cwd: join(import.meta.dirname, "../../app"),
    env: { ...process.env, VITE_MAI_CODE_SERVER_MODE: "origin" },
    stdio: ["ignore", "ignore", "ignore"],
  })

  setPriority(build.pid, constants.priority.PRIORITY_LOW)
  build.unref()
  void build.exited.then((code) =>
    console.log(
      code === 0
        ? `Built the pairing web UI in ${((performance.now() - started) / 1000).toFixed(1)} s`
        : `Pairing web UI build failed with code ${code}; run 'bun run --cwd packages/app build' to see why`,
    ),
  )
}

function defaultDevUserData() {
  if (process.platform === "win32") {
    return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "app.mai.officiel.code.dev")
  }

  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "app.mai.officiel.code.dev")
  }

  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "app.mai.officiel.code.dev")
}

function isPidAlive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false

  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

function isProfileLocked(userData: string) {
  if (process.platform === "win32") {
    const lockfile = join(userData, "lockfile")

    if (!existsSync(lockfile)) return false

    try {
      const fd = openSync(lockfile, "r+")
      closeSync(fd)

      return false
    } catch {
      return true
    }
  }

  // On macOS and Linux, Chromium's SingletonLock is a dangling symlink targeting `<hostname>-<pid>`.
  const singleton = join(userData, "SingletonLock")
  let target: string

  try {
    target = readlinkSync(singleton)
  } catch {
    return false
  }

  const dash = target.lastIndexOf("-")

  if (dash <= 0) return true
  const lockHost = target.slice(0, dash)
  const pid = Number(target.slice(dash + 1))

  if (lockHost && lockHost !== hostname()) return true

  return isPidAlive(pid)
}

const RegisteredServicePid = Schema.fromJsonString(Schema.Struct({ pid: Schema.Number }))

function hasLiveRegisteredService(serviceFile: string) {
  if (!existsSync(serviceFile)) return false

  try {
    const decoded = Option.getOrUndefined(
      Schema.decodeUnknownOption(RegisteredServicePid)(readFileSync(serviceFile, "utf8")),
    )

    return decoded ? isPidAlive(decoded.pid) : false
  } catch {
    return false
  }
}

// When MaiCode Dev is already running, snapshot only its small desktop profile (`drafts.sqlite` + window state)
// into a per-worktree temp userData dir while sharing the main MaiCode database (`~/.local/share/mai`) in place.
function cloneLockedDevProfile() {
  if (process.env.MAI_CODE_DESKTOP_USER_DATA || process.env.MAI_CODE_DESKTOP_TEST_ROOT) return
  const sourceDir = defaultDevUserData()

  if (!isProfileLocked(sourceDir)) return
  const slug = createHash("sha1")
    .update(import.meta.dirname)
    .digest("hex")
    .slice(0, 8)
  const cloneDir = join(tmpdir(), `mai-code-desktop-dev-${slug}`)
  mkdirSync(cloneDir, { recursive: true })

  const sourceDb = join(sourceDir, "drafts.sqlite")
  const cloneDb = join(cloneDir, "drafts.sqlite")

  if (existsSync(sourceDb)) {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${cloneDb}${suffix}`, { force: true })
    const db = new Database(sourceDb, { readonly: true })
    db.exec(`VACUUM INTO ${JSON.stringify(cloneDb.replaceAll("\\", "/"))}`)
    db.close()
  }

  for (const entry of readdirSync(sourceDir)) {
    if (
      entry === "mai.settings" ||
      entry === "Local State" ||
      entry === "Preferences" ||
      entry.startsWith("window-state-")
    ) {
      copyFileSync(join(sourceDir, entry), join(cloneDir, entry))
    }
  }

  const isolatedServiceFile = join(sourceDir, "mai", "service-local.json")

  if (hasLiveRegisteredService(isolatedServiceFile)) {
    process.env.XDG_STATE_HOME = sourceDir
    process.env.MAI_CODE_DESKTOP_REUSE_SERVICE_FILE = isolatedServiceFile
  }

  process.env.MAI_CODE_DESKTOP_USER_DATA = cloneDir
  process.env.MAI_CODE_DESKTOP_REUSE_SERVER = "1"
  process.env.MAI_CODE_DESKTOP_ISOLATED_SERVER = "0"
  process.env.MAI_CODE_DESKTOP_REMOTE_DEBUGGING_PORT ??= "0"
  console.log(`MaiCode Dev is already running; cloned UI state into ${cloneDir} and reusing live background server`)
}

async function startDesktop(args: string[]) {
  // Bun's implicit spawn environment omits values set during preparation.
  process.exitCode = await Bun.spawn(
    ["node", fileURLToPath(new URL("../bin/electron-vite.js", import.meta.resolve("electron-vite"))), "dev", ...args],
    { env: process.env, stdio: ["inherit", "inherit", "inherit"] },
  ).exited
}

await main()

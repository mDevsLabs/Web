import { $ } from "bun"
import semver from "semver"
import path from "path"

const rootPkgPath = path.resolve(import.meta.dir, "../../../package.json")
const rootPkg = await Bun.file(rootPkgPath).json()
const expectedBunVersion = rootPkg.packageManager?.split("@")[1]

if (!expectedBunVersion) {
  throw new Error("packageManager field not found in root package.json")
}

// relax version requirement
const expectedBunVersionRange = `^${expectedBunVersion}`

if (!semver.satisfies(process.versions.bun, expectedBunVersionRange)) {
  throw new Error(`This script requires bun@${expectedBunVersionRange}, but you are using bun@${process.versions.bun}`)
}

const env = {
  MAI_CODE_CHANNEL: process.env["MAI_CODE_CHANNEL"],
  MAI_CODE_VERSION: process.env["MAI_CODE_VERSION"],
}
const CHANNEL = await (async () => {
  if (env.MAI_CODE_CHANNEL) return env.MAI_CODE_CHANNEL
  if (env.MAI_CODE_VERSION && !env.MAI_CODE_VERSION.startsWith("0.0.0-")) return "latest"
  const branch = await $`git branch --show-current`.text().then((x) => x.trim())
  if (!branch) return "detached"
  const channel = branch.replace(/[^a-zA-Z0-9._-]/g, "-")
  if (/^[a-zA-Z0-9]/.test(channel)) return channel
  return `branch-${channel}`
})()
const IS_PREVIEW = CHANNEL !== "latest"

// The release workflow's plan job owns release versions; builds only read them.
const VERSION = (() => {
  if (env.MAI_CODE_VERSION) return env.MAI_CODE_VERSION
  if (typeof rootPkg.version === "string" && rootPkg.version.trim()) return rootPkg.version.trim()
  throw new Error("Champ version introuvable dans apps/code/package.json")
})()

const bot = ["actions-user", "mai", "mai-agent[bot]"]
const teamPath = path.resolve(import.meta.dir, "../../../.github/TEAM_MEMBERS")
const teamFile = Bun.file(teamPath)
const team = [
  ...((await teamFile.exists())
    ? await teamFile
        .text()
        .then((x) => x.split(/\r?\n/).map((line) => line.trim()))
        .then((lines) => lines.filter((line) => line && !line.startsWith("#")))
    : []),
  ...bot,
]

export const Script = {
  get channel() {
    return CHANNEL
  },
  get version() {
    return VERSION
  },
  get preview() {
    return IS_PREVIEW
  },
  get team() {
    return team
  },
}
console.log(`mai script`, JSON.stringify(Script, null, 2))

#!/usr/bin/env bun
import { $ } from "bun"
import { exists } from "node:fs/promises"
import path from "node:path"
import { copyBuiltCliToResources, resolveBuiltCliDir, resolveChannel } from "./utils"
import { verifyBundles } from "./verify-bundles"

// Prepares resources/ (icons, metainfo, the bundled CLI) for MAI_CODE_CHANNEL and builds the app into out/.
// Aucun téléchargement externe de CLI n'est autorisé : le binaire CLI doit avoir été compilé depuis ../cli.
const dir = path.resolve(import.meta.dir, "..")

const cli = path.resolve(dir, "../cli/dist")

const channel = resolveChannel()

process.chdir(dir)

await $`bun ./script/copy-icons.ts ${channel}`

await $`bun ./script/copy-metainfo.ts ${channel}`

const built = (await Promise.all(resolveBuiltCliDir(cli).map((candidate) => exists(candidate)))).some(Boolean)

if (!built) {
  throw new Error(`Le build Desktop mAI Code requiert d'abord le binaire CLI compilé dans ${cli}.`)
}

await copyBuiltCliToResources(cli)

await $`bunx electron-vite build`

await verifyBundles(path.join(dir, "out"))

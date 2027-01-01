#!/usr/bin/env node

/**
 * Prépare un répertoire autonome pour publier `@mdevs/cli` sur npm sans
 * aucune dépendance `workspace:*` interne ni binaire natif mis en cache.
 *
 * Usage :
 *   node ./script/pack-npm.mjs [--prepare] [--pack] [--dry-run] [--publish] [--out-dir <dir>]
 */

import { spawnSync } from "node:child_process"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PKG_DIR = path.resolve(__dirname, "..")

/**
 * Construit le manifeste npm public pour `@mdevs/cli`, débarrassé des
 * dépendances `workspace:*` et des exports réservés au monorepo.
 *
 * @param {Record<string, unknown>} sourcePkg
 * @returns {Record<string, unknown>}
 */
export function buildPublicNpmManifest(sourcePkg) {
  return {
    name: sourcePkg.name ?? "@mdevs/cli",
    version: sourcePkg.version,
    description: sourcePkg.description,
    type: "module",
    license: sourcePkg.license ?? "MIT",
    author: sourcePkg.author,
    homepage: sourcePkg.homepage,
    bugs: sourcePkg.bugs,
    repository: sourcePkg.repository,
    keywords: sourcePkg.keywords,
    engines: sourcePkg.engines ?? { node: ">=20" },
    publishConfig: sourcePkg.publishConfig ?? { access: "public" },
    bin: {
      mai: "./bin/mai.cjs",
    },
    files: ["bin/mai.cjs", "script/postinstall.mjs", "LICENSE", "NOTICE.md", "README.md"],
    scripts: {
      postinstall: "node ./script/postinstall.mjs",
    },
  }
}

/**
 * Copie les fichiers nécessaires dans le dossier de staging npm.
 *
 * @param {{ pkgDir?: string; stagingDir?: string }} [options]
 * @returns {Promise<{ stagingDir: string; manifest: Record<string, unknown> }>}
 */
export async function prepareNpmStaging(options = {}) {
  const pkgDir = options.pkgDir ?? PKG_DIR
  const stagingDir = options.stagingDir ?? path.join(pkgDir, "dist", "npm-package")

  const sourcePkg = JSON.parse(await fsp.readFile(path.join(pkgDir, "package.json"), "utf8"))
  const manifest = buildPublicNpmManifest(sourcePkg)

  await fsp.rm(stagingDir, { recursive: true, force: true })
  await fsp.mkdir(path.join(stagingDir, "bin"), { recursive: true })
  await fsp.mkdir(path.join(stagingDir, "script"), { recursive: true })

  await fsp.copyFile(path.join(pkgDir, "bin", "mai.cjs"), path.join(stagingDir, "bin", "mai.cjs"))
  await fsp.chmod(path.join(stagingDir, "bin", "mai.cjs"), 0o755)

  await fsp.copyFile(path.join(pkgDir, "script", "postinstall.mjs"), path.join(stagingDir, "script", "postinstall.mjs"))
  await fsp.chmod(path.join(stagingDir, "script", "postinstall.mjs"), 0o755)

  for (const docFile of ["LICENSE", "NOTICE.md", "README.md"]) {
    const src = path.join(pkgDir, docFile)
    if (!fs.existsSync(src)) {
      throw new Error(`Fichier requis manquant pour la publication npm : ${src}`)
    }
    await fsp.copyFile(src, path.join(stagingDir, docFile))
  }

  await fsp.writeFile(path.join(stagingDir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8")

  return { stagingDir, manifest }
}

function runNpmCommand(args, cwd) {
  const cmd = process.platform === "win32" ? "npm.cmd" : "npm"
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: {
      ...process.env,
      MAI_CLI_SKIP_POSTINSTALL: "1",
    },
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(" ")} a échoué (code ${result.status})`)
  }
}

async function main() {
  const argv = process.argv.slice(2)
  const dryRun = argv.includes("--dry-run")
  const shouldPublish = argv.includes("--publish")
  const shouldPack = argv.includes("--pack") || dryRun || !shouldPublish
  const prepareOnly = argv.includes("--prepare")

  const outIdx = argv.indexOf("--out-dir")
  const stagingDir =
    outIdx >= 0 && argv[outIdx + 1] ? path.resolve(argv[outIdx + 1]) : path.join(PKG_DIR, "dist", "npm-package")

  // SEC-28 : refuse tout --out-dir hors dist/ sans marqueur explicite.
  const defaultRoot = path.resolve(PKG_DIR, "dist")
  const resolvedOut = path.resolve(stagingDir)
  const insideDist = resolvedOut === defaultRoot || resolvedOut.startsWith(`${defaultRoot}${path.sep}`)
  if (!insideDist && !argv.includes("--allow-external-out-dir")) {
    throw new Error(
      `Refus de supprimer ${resolvedOut} hors de ${defaultRoot} (SEC-28). Passez --allow-external-out-dir pour forcer.`,
    )
  }
  if (shouldPublish && !process.env.CI && !argv.includes("--provenance")) {
    console.warn("[pack-npm] ATTENTION : publication hors CI sans --provenance.")
  }
  const prepared = await prepareNpmStaging({ stagingDir: resolvedOut })
  console.log(`[pack-npm] Staging prêt dans ${prepared.stagingDir}`)

  if (prepareOnly) return

  if (shouldPack) {
    const packArgs = ["pack"]
    if (dryRun) packArgs.push("--dry-run")
    runNpmCommand(packArgs, prepared.stagingDir)
  }

  if (shouldPublish) {
    const publishArgs = ["publish", "--access", "public"]
    if (process.env.GITHUB_ACTIONS === "true" || argv.includes("--provenance")) {
      publishArgs.push("--provenance")
    }
    if (dryRun) publishArgs.push("--dry-run")
    runNpmCommand(publishArgs, prepared.stagingDir)
  }
}

const isEntrypoint =
  typeof process.argv[1] === "string" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[pack-npm] Erreur : ${message}`)
    process.exit(1)
  })
}

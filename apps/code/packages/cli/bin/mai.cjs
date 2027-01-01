#!/usr/bin/env node

/**
 * Point d'entrée npm/CLI de `@mdevs/cli`.
 *
 * Résout le binaire natif `mai` (variable d'environnement explicite, binaire
 * téléchargé par `postinstall`, build monorepo ou fallback Bun en dev) tout en
 * isolant l'environnement des clés API tierces avant le lancement.
 */

const childProcess = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")

/** Clés exactes de fournisseurs tiers retirées de l'environnement enfant. */
const THIRD_PARTY_EXACT_KEYS = new Set([
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_API_BASE",
  "OPENAI_ORG_ID",
  "OPENAI_PROJECT_ID",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "AZURE_OPENAI_API_KEY",
  "AZURE_OPENAI_ENDPOINT",
  "MISTRAL_API_KEY",
  "XAI_API_KEY",
  "DEEPSEEK_API_KEY",
  "GROQ_API_KEY",
  "TOGETHER_API_KEY",
  "COHERE_API_KEY",
  "CEREBRAS_API_KEY",
  "FIREWORKS_API_KEY",
  "PERPLEXITY_API_KEY",
  "REPLICATE_API_TOKEN",
])

/** Préfixes de variables de fournisseurs tiers retirés de l'environnement enfant. */
const THIRD_PARTY_PREFIXES = [
  "OPENAI_",
  "OPENROUTER_",
  "ANTHROPIC_",
  "GOOGLE_GENERATIVE_AI_",
  "AZURE_OPENAI_",
  "AWS_BEDROCK_",
  "VERTEX_",
  "GOOGLE_VERTEX_",
]

/**
 * Retourne une copie de l'environnement débarrassée des clés de fournisseurs tiers
 * afin de garantir que le CLI mAICLI utilise exclusivement l'API souveraine mAI.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
function sanitizeChildEnv(env = process.env) {
  /** @type {NodeJS.ProcessEnv} */
  const clean = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (THIRD_PARTY_EXACT_KEYS.has(key)) continue
    if (THIRD_PARTY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      continue
    }
    clean[key] = value
  }
  return clean
}

/**
 * Détermine les identifiants de cible compilée compatibles avec la machine courante.
 *
 * @param {NodeJS.Platform} [platform]
 * @param {string} [arch]
 * @returns {string[]}
 */
function resolveTargetNames(platform = process.platform, arch = process.arch) {
  const mappedPlatform = platform === "win32" ? "windows" : platform
  const targets = []

  if (mappedPlatform === "linux" && arch === "x64") {
    targets.push("linux-x64-baseline", "linux-x64", "linux-x64-baseline-musl", "linux-x64-musl")
  } else if (mappedPlatform === "linux" && arch === "arm64") {
    targets.push("linux-arm64", "linux-arm64-musl")
  } else if (mappedPlatform === "darwin" && arch === "x64") {
    targets.push("darwin-x64-baseline", "darwin-x64")
  } else if (mappedPlatform === "darwin" && arch === "arm64") {
    targets.push("darwin-arm64")
  } else if (mappedPlatform === "windows" && arch === "x64") {
    targets.push("windows-x64-baseline", "windows-x64")
  } else {
    targets.push(`${mappedPlatform}-${arch}`)
  }

  return targets
}

/**
 * Liste ordonnée des chemins candidats pour le binaire natif `mai`.
 *
 * @param {{
 *   scriptDir?: string;
 *   platform?: NodeJS.Platform;
 *   arch?: string;
 *   env?: NodeJS.ProcessEnv;
 * }} [options]
 * @returns {string[]}
 */
function resolveBinaryCandidates(options = {}) {
  const scriptDir = options.scriptDir ?? __dirname
  const pkgDir = path.resolve(scriptDir, "..")
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const env = options.env ?? process.env
  const exe = platform === "win32" ? "mai.exe" : "mai"
  const cachedExe = platform === "win32" ? ".mai.exe" : ".mai"

  const candidates = []

  const envBin = env.MAI_CODE_BIN_PATH || env.MAI_CLI_BIN_PATH
  if (envBin) {
    candidates.push(path.resolve(envBin))
  }

  // Binaire téléchargé par `script/postinstall.mjs` lors de l'installation npm
  candidates.push(path.join(scriptDir, cachedExe))
  if (cachedExe !== ".mai") {
    candidates.push(path.join(scriptDir, ".mai"))
  }

  // Binaires produits en local dans le monorepo (`bun run script/build.ts`)
  candidates.push(path.join(pkgDir, "dist", "bin", exe))
  for (const target of resolveTargetNames(platform, arch)) {
    candidates.push(path.join(pkgDir, "dist", `cli-${target}`, "bin", exe))
  }

  return candidates
}

/**
 * Résout le premier binaire natif existant, ou l'entrée source TypeScript si
 * le paquet est exécuté directement depuis le dépôt mAI.
 *
 * @param {{
 *   scriptDir?: string;
 *   platform?: NodeJS.Platform;
 *   arch?: string;
 *   env?: NodeJS.ProcessEnv;
 *   exists?: (targetPath: string) => boolean;
 * }} [options]
 */
function resolveLaunchTarget(options = {}) {
  const scriptDir = options.scriptDir ?? __dirname
  const pkgDir = path.resolve(scriptDir, "..")
  const env = options.env ?? process.env
  const exists = options.exists ?? fs.existsSync

  const envBin = env.MAI_CODE_BIN_PATH || env.MAI_CLI_BIN_PATH
  if (envBin) {
    const resolvedEnvBin = path.resolve(envBin)
    if (exists(resolvedEnvBin)) {
      return { type: "binary", path: resolvedEnvBin }
    }
    return { type: "missing-env-binary", path: resolvedEnvBin }
  }

  for (const candidate of resolveBinaryCandidates({ ...options, env })) {
    if (exists(candidate)) {
      return { type: "binary", path: candidate }
    }
  }

  const devEntry = path.join(pkgDir, "src", "index.ts")
  if (exists(devEntry)) {
    return { type: "bun-dev", entry: devEntry, cwd: pkgDir }
  }

  return { type: "missing" }
}

/**
 * Exécute un processus enfant en héritant de stdio et propage son code de sortie.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {childProcess.SpawnSyncOptions} options
 * @returns {number}
 */
function runForeground(command, args, options) {
  const result = childProcess.spawnSync(command, args, {
    stdio: "inherit",
    ...options,
  })

  if (result.error) {
    throw result.error
  }

  if (result.signal) {
    try {
      process.kill(process.pid, result.signal)
    } catch {
      return 1
    }
    return 1
  }

  return typeof result.status === "number" ? result.status : 0
}

function cleanupStaleBinaries(scriptDir) {
  try {
    for (const entry of fs.readdirSync(scriptDir)) {
      if (/^\.?mai(?:\.exe)?\.(?:bak-|old)/.test(entry)) {
        try {
          fs.rmSync(path.join(scriptDir, entry), { force: true })
        } catch {
          // Peut encore être verrouillé sous Windows jusqu'à fermeture complète.
        }
      }
    }
  } catch {
    // Dossier inaccessible : ignorer silencieusement.
  }
}

function main(argv = process.argv.slice(2)) {
  cleanupStaleBinaries(__dirname)
  const target = resolveLaunchTarget()
  const childEnv = sanitizeChildEnv(process.env)

  if (target.type === "binary") {
    try {
      const code = runForeground(target.path, argv, { env: childEnv })
      process.exit(code)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Échec du lancement de ${target.path} : ${message}`)
      process.exit(1)
    }
  }

  if (target.type === "bun-dev") {
    const bunBin = process.env.BUN_BIN || "bun"
    try {
      const code = runForeground(bunBin, ["run", "--cwd", target.cwd, target.entry, ...argv], { env: childEnv })
      process.exit(code)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Échec du lancement dev via ${bunBin} (${target.entry}) : ${message}`)
      process.exit(1)
    }
  }

  if (target.type === "missing-env-binary") {
    console.error(`Binaire mAI introuvable via MAI_CODE_BIN_PATH : ${target.path}`)
    process.exit(1)
  }

  console.error(
    [
      "Le binaire natif `mai` est introuvable pour cette machine.",
      "Réessayez l'installation du paquet :",
      "  npm install -g @mdevs/cli --foreground-scripts",
      "Ou lancez le script postinstall manuellement :",
      `  node "${path.resolve(__dirname, "..", "script", "postinstall.mjs")}" --force`,
    ].join("\n"),
  )
  process.exit(1)
}

if (require.main === module) {
  main()
}

module.exports = {
  THIRD_PARTY_EXACT_KEYS,
  THIRD_PARTY_PREFIXES,
  resolveBinaryCandidates,
  resolveLaunchTarget,
  resolveTargetNames,
  sanitizeChildEnv,
}

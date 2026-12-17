#!/usr/bin/env node

/**
 * Script postinstall npm pour `@mdevs/cli`.
 *
 * Télécharge le binaire compilé `mai` correspondant à la plateforme depuis les
 * releases GitHub `mDevsLabs/Web` (ou un miroir configuré via
 * `MAI_CODE_RELEASES_URL`), vérifie son empreinte SHA-256 via
 * `installer-manifest.json` et l'installe dans `bin/.mai(.exe)`.
 */

import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const DEFAULT_RELEASES_API_URL = "https://api.github.com/repos/mDevsLabs/Web/releases"

// Hôtes officiels de distribution. Un miroir privé doit être déclaré
// explicitement dans MAI_CODE_CLI_TRUSTED_HOSTS ; il n'est jamais déduit de
// l'URL fournie par l'environnement (sinon l'allowlist ne borne rien).
const OFFICIAL_DOWNLOAD_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "raw.githubusercontent.com",
  "codeload.github.com",
  "registry.npmjs.org",
])
for (const host of (process.env.MAI_CODE_CLI_TRUSTED_HOSTS ?? "")
  .split(",")
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean)) {
  OFFICIAL_DOWNLOAD_HOSTS.add(host)
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PKG_DIR = path.resolve(__dirname, "..")

/**
 * Détermine si l'environnement Linux courant s'appuie sur musl.
 *
 * @returns {boolean}
 */
export function isMuslLinux() {
  if (process.platform !== "linux") return false
  try {
    const report = process.report?.getReport?.()
    if (
      report &&
      typeof report === "object" &&
      "header" in report &&
      report.header &&
      typeof report.header === "object" &&
      "glibcVersionRuntime" in report.header &&
      report.header.glibcVersionRuntime
    ) {
      return false
    }
  } catch {
    // Poursuit avec l'inspection de /etc/os-release
  }
  try {
    const osRelease = fs.readFileSync("/etc/os-release", "utf8")
    return /alpine/i.test(osRelease)
  } catch {
    return false
  }
}

/**
 * Liste ordonnée des noms d'archives candidats sur GitHub Releases pour une
 * plateforme et une architecture données (alignée avec `updater.ts`).
 *
 * @param {NodeJS.Platform} [platform]
 * @param {string} [arch]
 * @param {{ musl?: boolean }} [options]
 * @returns {string[]}
 */
export function resolveCliAssetCandidates(platform = process.platform, arch = process.arch, options = {}) {
  const musl = options.musl ?? isMuslLinux()

  if (platform === "darwin" && arch === "arm64") {
    return ["mai-cli-darwin-arm64.tar.gz"]
  }
  if (platform === "darwin" && arch === "x64") {
    return ["mai-cli-darwin-x64-baseline.tar.gz", "mai-cli-darwin-x64.tar.gz"]
  }
  if (platform === "linux" && arch === "x64") {
    return musl
      ? [
          "mai-cli-linux-x64-baseline-musl.tar.gz",
          "mai-cli-linux-x64-musl.tar.gz",
          "mai-cli-linux-x64-baseline.tar.gz",
          "mai-cli-linux-x64.tar.gz",
        ]
      : ["mai-cli-linux-x64-baseline.tar.gz", "mai-cli-linux-x64.tar.gz"]
  }
  if (platform === "linux" && arch === "arm64") {
    return musl ? ["mai-cli-linux-arm64-musl.tar.gz", "mai-cli-linux-arm64.tar.gz"] : ["mai-cli-linux-arm64.tar.gz"]
  }
  if (platform === "win32" && arch === "x64") {
    return ["mai-cli-windows-x64-baseline.zip", "mai-cli-windows-x64.zip"]
  }
  if (platform === "win32" && arch === "arm64") {
    return ["mai-cli-windows-arm64.zip", "mai-cli-windows-x64-baseline.zip"]
  }

  return []
}

/**
 * Sélectionne le premier nom d'archive de release correspondant à la plateforme.
 *
 * @param {NodeJS.Platform} [platform]
 * @param {string} [arch]
 * @returns {string | null}
 */
export function resolveCliAssetName(platform = process.platform, arch = process.arch) {
  return resolveCliAssetCandidates(platform, arch)[0] ?? null
}

/**
 * Indique si les tags d'une release GitHub correspondent à une version donnée.
 *
 * @param {string} tagName
 * @param {string} version
 * @returns {boolean}
 */
export function matchesReleaseVersion(tagName, version) {
  if (!tagName || !version) return false
  return (
    tagName === `stable.${version}` ||
    tagName === `v${version}` ||
    tagName === version ||
    tagName === `beta.${version}` ||
    tagName.startsWith(`beta.${version}-`)
  )
}

/**
 * Extrait l'empreinte SHA-256 attendue d'un asset depuis les métadonnées GitHub
 * (`asset.digest`) ou depuis un fichier `installer-manifest.json`.
 *
 * @param {unknown} manifest
 * @param {string} assetName
 * @param {string | undefined} [assetDigest]
 * @returns {string | null}
 */
export function findExpectedSha256(manifest, assetName, assetDigest) {
  if (typeof assetDigest === "string") {
    const prefixed = assetDigest.match(/^sha256:([a-f0-9]{64})$/i)
    if (prefixed?.[1]) return prefixed[1].toLowerCase()
  }

  if (!manifest || typeof manifest !== "object") return null
  const record = /** @type {Record<string, unknown>} */ (manifest)

  const fromAssets =
    record.assets && typeof record.assets === "object"
      ? /** @type {Record<string, unknown>} */ (record.assets)[assetName]
      : undefined
  const direct = record[assetName]
  const candidate =
    fromAssets && typeof fromAssets === "object"
      ? fromAssets
      : direct && typeof direct === "object"
        ? direct
        : Array.isArray(record.files)
          ? record.files.find(
              (entry) =>
                entry && typeof entry === "object" && /** @type {Record<string, unknown>} */ (entry).name === assetName,
            )
          : undefined

  if (candidate && typeof candidate === "object") {
    const sha = /** @type {Record<string, unknown>} */ (candidate).sha256
    if (typeof sha === "string" && /^[a-f0-9]{64}$/i.test(sha.trim())) {
      return sha.trim().toLowerCase()
    }
  }

  return null
}

/**
 * Calcule le hash SHA-256 hexadécimal d'un tampon ou fichier.
 *
 * @param {Uint8Array | Buffer} data
 * @returns {string}
 */
export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex")
}

async function fetchJson(url, headers = {}, fetchFn = fetch) {
  const response = await fetchFn(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "mdevs-mai-cli-postinstall",
      ...headers,
    },
    redirect: "follow",
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} sur ${url}`)
  }
  return response.json()
}

async function fetchBuffer(url, fetchFn = fetch) {
  const response = await fetchFn(url, {
    headers: {
      "User-Agent": "mdevs-mai-cli-postinstall",
    },
    redirect: "follow",
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} lors du téléchargement de ${url}`)
  }
  return Buffer.from(await response.arrayBuffer())
}

/**
 * Résout la release GitHub appropriée pour la version demandée.
 *
 * @param {string} releasesBaseUrl
 * @param {string} version
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{ tag_name?: string; assets?: Array<{ name: string; browser_download_url: string; digest?: string }> }>}
 */
export async function resolveReleaseMetadata(releasesBaseUrl, version, fetchFn = fetch) {
  const base = releasesBaseUrl.replace(/\/+$/, "")
  const endpoints = [
    `${base}/tags/stable.${encodeURIComponent(version)}`,
    `${base}/tags/v${encodeURIComponent(version)}`,
  ]

  for (const endpoint of endpoints) {
    try {
      const release = await fetchJson(endpoint, {}, fetchFn)
      if (release && Array.isArray(release.assets)) {
        return release
      }
    } catch {
      // Tente la stratégie suivante
    }
  }

  try {
    const list = await fetchJson(`${base}?per_page=20`, {}, fetchFn)
    if (Array.isArray(list)) {
      const matched = list.find(
        (item) =>
          item &&
          typeof item.tag_name === "string" &&
          matchesReleaseVersion(item.tag_name, version) &&
          Array.isArray(item.assets),
      )
      if (matched) return matched
    }
  } catch {
    // Repli vers /latest
  }

  const latest = await fetchJson(`${base}/latest`, {}, fetchFn)
  if (!latest || !Array.isArray(latest.assets)) {
    throw new Error(`Aucune release exploitable trouvée sur ${base} pour la version ${version}`)
  }
  return latest
}

/**
 * Recherche récursivement le fichier binaire extrait dans un dossier temporaire.
 *
 * @param {string} dir
 * @param {string} fileName
 * @returns {Promise<string | null>}
 */
async function findExtractedBinary(dir, fileName) {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isFile() && entry.name === fileName) {
      return fullPath
    }
    if (entry.isDirectory()) {
      const nested = await findExtractedBinary(fullPath, fileName)
      if (nested) return nested
    }
  }
  return null
}

/**
 * Extrait une archive `.tar.gz` ou `.zip` vers un répertoire cible.
 *
 * @param {string} archivePath
 * @param {string} destDir
 * @param {NodeJS.Platform} [platform]
 */
function extractArchive(archivePath, destDir, platform = process.platform) {
  if (archivePath.endsWith(".tar.gz") || archivePath.endsWith(".tgz")) {
    const res = spawnSync("tar", ["-xzf", archivePath, "-C", destDir], {
      encoding: "utf8",
    })
    if (res.status !== 0) {
      throw new Error(`Échec extraction tar (${res.status}) : ${res.stderr || res.error?.message || ""}`)
    }
    return
  }

  if (archivePath.endsWith(".zip")) {
    if (platform === "win32") {
      const psCmd = `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`
      const ps = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", psCmd], { encoding: "utf8" })
      if (ps.status === 0) return
    }

    const bsdtar = spawnSync("tar", ["-xf", archivePath, "-C", destDir], {
      encoding: "utf8",
    })
    if (bsdtar.status === 0) return

    const unzip = spawnSync("unzip", ["-oq", archivePath, "-d", destDir], {
      encoding: "utf8",
    })
    if (unzip.status === 0) return

    throw new Error(
      `Impossible d'extraire l'archive ZIP (${unzip.stderr || bsdtar.stderr || "aucun outil disponible"})`,
    )
  }

  throw new Error(`Format d'archive non supporté : ${archivePath}`)
}

/**
 * Télécharge, vérifie et installe le binaire natif `mai` dans `bin/.mai(.exe)`.
 *
 * @param {{
 *   pkgDir?: string;
 *   version?: string;
 *   platform?: NodeJS.Platform;
 *   arch?: string;
 *   releasesBaseUrl?: string;
 *   directDownloadUrl?: string;
 *   expectedSha256?: string;
 *   skipVerifyExec?: boolean;
 *   fetchFn?: typeof fetch;
 * }} [options]
 */
export async function installBinary(options = {}) {
  const pkgDir = options.pkgDir ?? PKG_DIR
  const fetchFn = options.fetchFn ?? fetch
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const pkgJsonPath = path.join(pkgDir, "package.json")
  const pkgJson = JSON.parse(await fsp.readFile(pkgJsonPath, "utf8"))
  const version = options.version ?? String(pkgJson.version || "0.9.8")
  const releasesBaseUrl = options.releasesBaseUrl ?? process.env.MAI_CODE_RELEASES_URL ?? DEFAULT_RELEASES_API_URL
  const directDownloadUrl = options.directDownloadUrl ?? process.env.MAI_CODE_CLI_DOWNLOAD_URL

  const candidateAssets = resolveCliAssetCandidates(platform, arch)
  if (candidateAssets.length === 0) {
    throw new Error(`Plateforme non prise en charge pour @mdevs/cli : ${platform}/${arch}`)
  }

  let assetName = candidateAssets[0]
  let downloadUrl = directDownloadUrl
  let expectedSha = options.expectedSha256?.toLowerCase() ?? null

  if (!downloadUrl) {
    const release = await resolveReleaseMetadata(releasesBaseUrl, version, fetchFn)
    const assets = Array.isArray(release.assets) ? release.assets : []
    const matchedAsset = candidateAssets.map((name) => assets.find((item) => item?.name === name)).find(Boolean)

    if (!matchedAsset?.browser_download_url) {
      throw new Error(
        `Aucun binaire trouvé dans la release ${release.tag_name ?? version} pour ${candidateAssets.join(", ")}`,
      )
    }

    assetName = matchedAsset.name
    downloadUrl = matchedAsset.browser_download_url

    const manifestAsset = assets.find((item) => item?.name === "installer-manifest.json")
    let manifestJson = null
    if (manifestAsset?.browser_download_url) {
      try {
        manifestJson = await fetchJson(manifestAsset.browser_download_url, {}, fetchFn)
      } catch {
        // Repli sur asset.digest si manifeste indisponible
      }
    }

    expectedSha = findExpectedSha256(manifestJson, assetName, matchedAsset.digest)
  }

  // FAIL-CLOSED : sans empreinte SHA-256, aucune installation. Un manifeste
  // absent, illisible ou sans empreinte n'est plus un « avertissement » :
  // c'est un refus, car le binaire téléchargé s'exécuterait avec les droits
  // de l'utilisateur.
  if (!expectedSha) {
    throw new Error(`Empreinte SHA-256 obligatoire absente pour ${assetName}. Installation refusée (fail-closed).`)
  }
  const parsedDownloadUrl = new URL(downloadUrl)
  const loopback =
    parsedDownloadUrl.hostname === "localhost" ||
    parsedDownloadUrl.hostname === "127.0.0.1" ||
    parsedDownloadUrl.hostname === "[::1]" ||
    parsedDownloadUrl.hostname === "::1"
  const https = parsedDownloadUrl.protocol === "https:"
  // HTTP n'est toléré que sur la boucle locale (tests et miroir local).
  if ((!https && !loopback) || parsedDownloadUrl.username || parsedDownloadUrl.password) {
    throw new Error(`URL de téléchargement non HTTPS ou porteuse d'identifiants : ${downloadUrl}`)
  }
  if (
    !loopback &&
    parsedDownloadUrl.hostname !== "github.com" &&
    !OFFICIAL_DOWNLOAD_HOSTS.has(parsedDownloadUrl.hostname)
  ) {
    throw new Error(`Hôte de téléchargement non officiel : ${parsedDownloadUrl.hostname}`)
  }

  const archiveBuffer = await fetchBuffer(downloadUrl, fetchFn)
  const actualSha = sha256Hex(archiveBuffer)
  if (actualSha !== expectedSha) {
    throw new Error(`Vérification SHA-256 échouée pour ${assetName} : attendu ${expectedSha}, obtenu ${actualSha}`)
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "mai-cli-install-"))
  try {
    const archivePath = path.join(tmpRoot, assetName)
    const extractDir = path.join(tmpRoot, "extract")
    await fsp.mkdir(extractDir, { recursive: true })
    await fsp.writeFile(archivePath, archiveBuffer)

    extractArchive(archivePath, extractDir, platform)

    const exeName = platform === "win32" ? "mai.exe" : "mai"
    const extracted = await findExtractedBinary(extractDir, exeName)
    if (!extracted) {
      throw new Error(`Binaire ${exeName} introuvable dans l'archive ${assetName}`)
    }

    const binDir = path.join(pkgDir, "bin")
    await fsp.mkdir(binDir, { recursive: true })
    const destName = platform === "win32" ? ".mai.exe" : ".mai"
    const destPath = path.join(binDir, destName)
    const stagePath = path.join(binDir, `${destName}.tmp-${process.pid}`)

    await fsp.copyFile(extracted, stagePath)
    if (platform !== "win32") {
      await fsp.chmod(stagePath, 0o755)
    }
    await fsp.rename(stagePath, destPath)

    if (!options.skipVerifyExec) {
      const check = spawnSync(destPath, ["--version"], {
        encoding: "utf8",
        timeout: 15000,
      })
      if (check.error) {
        throw new Error(`Binaire installé mais non exécutable (${destPath}) : ${check.error.message}`)
      }
      if (check.status !== 0) {
        throw new Error(`Vérification '--version' échouée (${check.status}) : ${check.stderr || check.stdout}`)
      }
    }

    return {
      assetName,
      destPath,
      sha256: sha256Hex(archiveBuffer),
      verifiedSha256: Boolean(expectedSha),
      version,
    }
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true })
  }
}

async function main() {
  const args = new Set(process.argv.slice(2))
  const force = args.has("--force") || process.env.MAI_CLI_FORCE_POSTINSTALL === "1"

  const skipFlag = process.env.MAI_CLI_SKIP_POSTINSTALL
  if (skipFlag === "1" || skipFlag === "true") {
    return
  }

  // En monorepo (sources présentes), `bun install` ne doit pas télécharger depuis GitHub
  if (!force && fs.existsSync(path.join(PKG_DIR, "src", "index.ts"))) {
    return
  }

  const destName = process.platform === "win32" ? ".mai.exe" : ".mai"
  const destPath = path.join(PKG_DIR, "bin", destName)
  if (!force && fs.existsSync(destPath)) {
    return
  }

  const result = await installBinary()
  console.log(`[mai-cli] Binaire ${result.assetName} installé (${result.destPath})`)
}

const isEntrypoint =
  typeof process.argv[1] === "string" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[mai-cli] Échec du postinstall : ${message}`)
    process.exit(1)
  })
}

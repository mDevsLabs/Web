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
import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const DEFAULT_RELEASES_API_URL = "https://api.github.com/repos/mDevsLabs/Web/releases"

/**
 * Clé publique Ed25519 épinglée dans le code (SEC-20 / SEC-21 / Q3).
 * Aucun remplacement par variable d'environnement n'est accepté.
 * Tant qu'elle reste vide, la vérification de signature échoue fermée.
 */
export const PINNED_MANIFEST_PUBLIC_KEY_PEM = ""

export function verifyManifestSignature(manifestText, signatureBase64, publicKeyPem = PINNED_MANIFEST_PUBLIC_KEY_PEM) {
  const pem = String(publicKeyPem ?? "").trim()
  if (!pem || !pem.includes("BEGIN PUBLIC KEY")) return false
  try {
    const normalizedSig = String(signatureBase64 ?? "").replace(/\s+/g, "")
    if (!/^[A-Za-z0-9+/]{86}==$/.test(normalizedSig)) return false
    const keyObject = createPublicKey({ format: "pem", key: pem, type: "spki" })
    if (keyObject.asymmetricKeyType !== "ed25519") return false
    return cryptoVerify(null, Buffer.from(manifestText, "utf8"), keyObject, Buffer.from(normalizedSig, "base64"))
  } catch {
    return false
  }
}

// SEC-21 : hôtes officiels uniquement. Un élargissement exige MAI_CODE_CLI_TRUSTED_HOSTS
// ET MAI_CODE_ALLOW_CUSTOM_HOSTS=1 explicitement (journalisé).
const OFFICIAL_DOWNLOAD_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "raw.githubusercontent.com",
  "codeload.github.com",
  "registry.npmjs.org",
])
if (process.env.MAI_CODE_ALLOW_CUSTOM_HOSTS === "1" && process.env.MAI_CODE_CLI_TRUSTED_HOSTS?.trim()) {
  const extraHosts = process.env.MAI_CODE_CLI_TRUSTED_HOSTS.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  if (extraHosts.length > 0) {
    console.warn(`[mAI CLI] ATTENTION : hôtes personnalisés autorisés explicitement : ${extraHosts.join(", ")}`)
    for (const host of extraHosts) OFFICIAL_DOWNLOAD_HOSTS.add(host)
  }
}

function assertAllowedDownloadUrl(rawUrl, allowLoopback = false) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`URL de téléchargement invalide : ${rawUrl}`)
  }
  if (parsed.username || parsed.password) {
    throw new Error(`URL porteuse d'identifiants refusée : ${rawUrl}`)
  }
  const host = parsed.hostname.toLowerCase()
  const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]"
  if (loopback && allowLoopback) return parsed
  if (parsed.protocol !== "https:") {
    throw new Error(`HTTPS obligatoire pour ${rawUrl}`)
  }
  if (!OFFICIAL_DOWNLOAD_HOSTS.has(host)) {
    throw new Error(`Hôte de téléchargement non autorisé : ${host}`)
  }
  return parsed
}

const MAX_MANIFEST_BYTES = 1024 * 1024
const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024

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

async function fetchWithValidatedRedirects(url, headers = {}, fetchFn = fetch, options = {}) {
  const maxRedirects = options.maxRedirects ?? 5
  const maxBytes = options.maxBytes ?? MAX_MANIFEST_BYTES
  const timeoutMs = options.timeoutMs ?? 30_000
  const allowLoopback = options.allowLoopback ?? false
  let current = url
  for (let hop = 0; hop <= maxRedirects; hop++) {
    assertAllowedDownloadUrl(current, allowLoopback)
    const response = await fetchFn(current, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location")
      if (!location) throw new Error(`Redirection sans Location depuis ${current}`)
      current = new URL(location, current).href
      continue
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} sur ${current}`)
    }
    const contentLength = Number(response.headers.get("content-length") ?? "0")
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`Réponse trop volumineuse (${contentLength} > ${maxBytes} octets)`)
    }
    const buf = Buffer.from(await response.arrayBuffer())
    if (buf.byteLength > maxBytes) {
      throw new Error(`Réponse trop volumineuse (${buf.byteLength} > ${maxBytes} octets)`)
    }
    return buf
  }
  throw new Error(`Trop de redirections pour ${url}`)
}

async function fetchJson(url, headers = {}, fetchFn = fetch, allowLoopback = false) {
  const buf = await fetchWithValidatedRedirects(
    url,
    {
      Accept: "application/vnd.github+json",
      "User-Agent": "mdevs-mai-cli-postinstall",
      ...headers,
    },
    fetchFn,
    { maxBytes: MAX_MANIFEST_BYTES, timeoutMs: 15_000, allowLoopback },
  )
  return JSON.parse(buf.toString("utf8"))
}

async function fetchBuffer(url, fetchFn = fetch, options = {}) {
  return fetchWithValidatedRedirects(url, { "User-Agent": "mdevs-mai-cli-postinstall" }, fetchFn, {
    maxBytes: options.maxBytes ?? MAX_ARCHIVE_BYTES,
    timeoutMs: 120_000,
    allowLoopback: options.allowLoopback ?? false,
  })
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

  // SEC-20 : pas de repli silencieux vers /latest ; la version exacte est obligatoire.
  throw new Error(`Version exacte ${version} introuvable sur ${base} (repli /latest interdit).`)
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
/**
 * SEC-27 : valide toutes les entrées d'une archive tar.gz / zip avant extraction
 * (aucun chemin absolu, aucun `..`, aucun lien symbolique ni hardlink).
 */
function validateArchiveEntries(archivePath, kind) {
  if (kind === "tar") {
    const list = spawnSync("tar", ["-tvzf", archivePath], { encoding: "utf8" })
    if (list.status !== 0) throw new Error(`Impossible de lister l'archive tar : ${list.stderr || ""}`)
    for (const line of (list.stdout || "").split(/\r?\n/)) {
      if (!line.trim()) continue
      const typeChar = line[0]
      if (typeChar === "l" || typeChar === "h" || typeChar === "c" || typeChar === "b" || typeChar === "p") {
        throw new Error(`Entrée d'archive dangereuse refusée (${typeChar}) : ${line}`)
      }
      const entryPath = line.trim().split(/\s+/).slice(8).join(" ")
      if (entryPath.startsWith("/") || entryPath.includes("..") || entryPath.includes("\\")) {
        throw new Error(`Chemin d'archive interdit (zip-slip) : ${entryPath}`)
      }
    }
    return
  }
  const list = spawnSync("unzip", ["-Z1", archivePath], { encoding: "utf8" })
  if (list.status === 0) {
    for (const entry of (list.stdout || "").split(/\r?\n/)) {
      if (!entry.trim()) continue
      if (entry.startsWith("/") || entry.includes("..") || entry.includes("\\") || /^[A-Za-z]:/.test(entry)) {
        throw new Error(`Chemin d'archive ZIP interdit (zip-slip) : ${entry}`)
      }
    }
  }
}

function extractArchive(archivePath, destDir, platform = process.platform) {
  if (archivePath.endsWith(".tar.gz") || archivePath.endsWith(".tgz")) {
    validateArchiveEntries(archivePath, "tar")
    const res = spawnSync("tar", ["-xzf", archivePath, "--no-same-owner", "--no-same-permissions", "-C", destDir], {
      encoding: "utf8",
    })
    if (res.status !== 0) {
      throw new Error(`Échec extraction tar (${res.status}) : ${res.stderr || res.error?.message || ""}`)
    }
    return
  }

  if (archivePath.endsWith(".zip")) {
    validateArchiveEntries(archivePath, "zip")
    if (platform === "win32") {
      const psCmd = `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`
      const ps = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", psCmd], { encoding: "utf8" })
      if (ps.status === 0) return
    }

    const bsdtar = spawnSync("tar", ["-xf", archivePath, "--no-same-owner", "--no-same-permissions", "-C", destDir], {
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
    const sigAsset = assets.find((item) => item?.name === "installer-manifest.json.sig")
    if (!manifestAsset?.browser_download_url || !sigAsset?.browser_download_url) {
      throw new Error("Manifeste signé (installer-manifest.json + .sig) requis (SEC-20, fail-closed).")
    }
    const manifestText = (
      await fetchWithValidatedRedirects(manifestAsset.browser_download_url, {}, fetchFn, {
        maxBytes: MAX_MANIFEST_BYTES,
      })
    ).toString("utf8")
    const signatureText = (
      await fetchWithValidatedRedirects(sigAsset.browser_download_url, {}, fetchFn, { maxBytes: 4096 })
    ).toString("utf8")
    if (!verifyManifestSignature(manifestText, signatureText)) {
      throw new Error("Signature Ed25519 du manifeste invalide ou clé publique non épinglée (SEC-20, fail-closed).")
    }
    const manifestJson = JSON.parse(manifestText)

    expectedSha = findExpectedSha256(manifestJson, assetName, undefined)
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

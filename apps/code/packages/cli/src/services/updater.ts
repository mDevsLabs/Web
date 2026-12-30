import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Context, Effect, Layer } from "effect"
import { parse, type ParseError } from "jsonc-parser"
import { openUrl } from "@mdevs/mai-util/open"
import { MAI_CODE_VERSION } from "../version"
import { action, parseReleaseVersion, type Policy } from "./updater-action"

export const methods = ["curl", "npm", "pnpm", "bun", "yarn", "vp", "brew", "winget"] as const

export const AUTO_UPDATE_METHODS = new Set<Method>(["curl", "npm", "pnpm", "bun", "yarn", "brew"])

export type Method = (typeof methods)[number]
export type RunResult = {
  readonly type: "available" | "installed"
  readonly version: string
  readonly notes?: string
  readonly htmlUrl?: string
}
export type CheckResult = RunResult | { readonly type: "unavailable"; readonly message: string }

export interface DownloadProgress {
  readonly downloadedBytes: number
  readonly totalBytes?: number
  readonly percent?: number
}

export interface CliRestartSpec {
  readonly command: string
  readonly args: ReadonlyArray<string>
}

let pendingCliRestart: CliRestartSpec | undefined

export function schedulePendingCliRestart(spec: CliRestartSpec): void {
  pendingCliRestart = spec
}

export function consumePendingCliRestart(): CliRestartSpec | undefined {
  const next = pendingCliRestart
  pendingCliRestart = undefined
  return next
}

export interface ReleaseAsset {
  readonly name: string
  readonly browser_download_url: string
  readonly size: number
}

export interface InstallerManifestEntry {
  readonly name: string
  readonly sha256: string
  readonly size: number
}

export const MAI_RELEASES_API_URL = "https://api.github.com/repos/mDevsLabs/Web/releases/latest"
export const MAI_RELEASES_PAGE_URL = "https://github.com/mDevsLabs/Web/releases"
export const MAI_INSTALL_SCRIPT_URL = "https://mai-officiel.vercel.app/install.sh"

export class UpgradeError extends Error {
  readonly title: string
  readonly detail: string
  readonly command?: string
  readonly retry: string

  constructor(
    input: {
      readonly title: string
      readonly detail: string
      readonly command?: string
      readonly retry: string
    },
    options?: ErrorOptions,
  ) {
    super(input.detail, options)
    this.name = "UpgradeError"
    this.title = input.title
    this.detail = input.detail
    this.command = input.command
    this.retry = input.retry
  }
}

export interface Interface {
  readonly run: (onInstall?: (version: string) => void) => Effect.Effect<RunResult | undefined>
  readonly check: () => Effect.Effect<CheckResult | undefined, Error>
  readonly apply: (version: string) => Effect.Effect<void, Error>
  readonly method: () => Effect.Effect<Method | undefined>
  readonly managed: (version?: string) => Effect.Effect<UpgradeError | undefined, Error>
  readonly latest: (method?: Method) => Effect.Effect<string, Error>
  readonly upgrade: (method: Method, version: string) => Effect.Effect<void, Error>
  readonly removal: (
    method: Method,
  ) => { readonly command: ReadonlyArray<string>; readonly run: Effect.Effect<void, Error> } | undefined
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/cli/Updater") {}

export function decodePolicy(text: string): Policy | undefined {
  const errors: ParseError[] = []
  const input: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof input !== "object" || input === null) return
  if ("update" in input) {
    const value = input.update
    if (value === "disable" || value === "notify" || value === "auto") return value
    return
  }
  if (!("autoupdate" in input)) return
  if (input.autoupdate === false) return "disable"
  if (input.autoupdate === "notify") return "notify"
  if (input.autoupdate === true) return "auto"
}

export function extractSemverFromTag(raw: string): string | undefined {
  const match = raw.trim().match(/([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)/)
  if (!match) return undefined
  const parsed = parseReleaseVersion(match[1])
  return parsed ? match[1] : undefined
}

function compareSemver(aRaw: string, bRaw: string): number {
  const a = parseReleaseVersion(aRaw)
  const b = parseReleaseVersion(bRaw)
  if (!a || !b) return 0
  const pa = a.core.split(".").map(Number)
  const pb = b.core.split(".").map(Number)
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  if (a.prerelease.length === 0 && b.prerelease.length > 0) return 1
  if (a.prerelease.length > 0 && b.prerelease.length === 0) return -1
  const len = Math.max(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const ai = a.prerelease[i]
    const bi = b.prerelease[i]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    if (ai !== bi) return ai > bi ? 1 : -1
  }
  return 0
}

export function resolveCliAssetName(
  platform: string = process.platform,
  arch: string = process.arch,
): string | undefined {
  if (platform === "linux" && arch === "x64") return "mai-cli-linux-x64-baseline.tar.gz"
  if (platform === "linux" && arch === "arm64") return "mai-cli-linux-arm64.tar.gz"
  if (platform === "darwin" && arch === "arm64") return "mai-cli-darwin-arm64.tar.gz"
  if (platform === "darwin" && arch === "x64") return "mai-cli-darwin-x64.tar.gz"
  if (platform === "win32" && arch === "x64") return "mai-cli-windows-x64-baseline.zip"
  return undefined
}

function safeRealpath(target: string): string {
  if (!target) return ""
  try {
    return fs.realpathSync(target)
  } catch {
    return target
  }
}

export function detectInstallMethod(
  execPath = process.execPath,
  argv1 = process.argv[1] ?? "",
  env: Record<string, string | undefined> = process.env,
): Method | undefined {
  const override = env.MAI_INSTALL_METHOD?.trim().toLowerCase()
  if (override && (methods as ReadonlyArray<string>).includes(override)) {
    return override as Method
  }

  const realExec = safeRealpath(execPath)
  const realArgv1 = safeRealpath(argv1)
  const normalizedArgv1 = `${argv1} ${realArgv1}`.replaceAll("\\", "/").toLowerCase()
  if (normalizedArgv1.includes("/src/index.ts") || normalizedArgv1.endsWith("src/index.ts")) {
    return undefined
  }

  const full = `${execPath} ${realExec} ${argv1} ${realArgv1}`.replaceAll("\\", "/").toLowerCase()
  if (full.includes("/.pnpm/") || full.includes("/pnpm/global/")) return "pnpm"
  if (full.includes("/.bun/install/global/") || (full.includes("/.bun/") && full.includes("@mdevs/"))) return "bun"
  if ((full.includes("/.yarn/") || full.includes("/yarn/global/")) && full.includes("@mdevs/")) return "yarn"
  if (full.includes("/homebrew/") || full.includes("/linuxbrew/") || full.includes("/cellar/")) return "brew"
  // Le paquet s'appelait `@mdevs/mai-cli` avant 0.9.8 : une installation
  // existante doit encore être reconnue comme npm, sinon `mai upgrade`
  // basculerait sur le chemin « curl » et échouerait.
  if (full.includes("node_modules/@mdevs/cli") || full.includes("node_modules/@mdevs/mai-cli")) return "npm"
  const execBase = path.basename(execPath).toLowerCase()
  const normalizedExec = `${execPath} ${realExec}`.replaceAll("\\", "/").toLowerCase()
  if (
    normalizedExec.includes("/.mai/bin/") ||
    (!full.includes("node_modules") && (execBase === "mai" || execBase === "mai.exe"))
  ) {
    return "curl"
  }
  return undefined
}

export function cleanupStaleUpgradeBackups(dirs?: ReadonlyArray<string>): void {
  const candidates = new Set<string>(
    dirs ?? [path.dirname(path.resolve(process.execPath)), path.join(os.homedir(), ".mai", "bin")],
  )
  for (const dir of candidates) {
    if (!dir) continue
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (/^\.?mai(?:\.exe)?\.(?:bak-|old)/.test(entry)) {
          try {
            fs.rmSync(path.join(dir, entry), { force: true })
          } catch {
            // Fichier encore verrouillé sous Windows : sera nettoyé au prochain lancement.
          }
        }
      }
    } catch {
      // Dossier inexistant ou non lisible.
    }
  }
}

export function buildCliRestartSpec(input: {
  readonly argv: ReadonlyArray<string>
  readonly execPath?: string
  readonly argv0?: string
  readonly scriptPath?: string
  readonly method?: Method
  readonly sessionID?: string
}): CliRestartSpec {
  const execPath = input.execPath ?? process.execPath
  const args = [...input.argv]
  if (input.sessionID && !args.some((arg) => arg === "--session" || arg === "-s" || arg.startsWith("--session="))) {
    const cleaned = args.filter((arg) => arg !== "--continue" && arg !== "-c")
    cleaned.unshift("--session", input.sessionID)
    args.splice(0, args.length, ...cleaned)
  }
  const scriptPath = input.scriptPath ?? process.argv[1]
  const execBase = path.basename(execPath).toLowerCase()
  if (
    scriptPath &&
    (input.method === "npm" ||
      input.method === "pnpm" ||
      input.method === "bun" ||
      input.method === "yarn" ||
      execBase === "node" ||
      execBase === "node.exe" ||
      execBase === "bun" ||
      execBase === "bun.exe")
  ) {
    return { command: execPath, args: [scriptPath, ...args] }
  }
  return { command: execPath, args }
}

export function verifyArchiveIntegrity(
  bytes: Uint8Array,
  expectedSha256: string,
  expectedSize?: number,
): { readonly ok: true; readonly digest: string } | { readonly ok: false; readonly reason: string } {
  const normalizedExpected = expectedSha256.trim().toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return { ok: false, reason: "Empreinte SHA-256 absente ou invalide dans installer-manifest.json." }
  }
  if (
    typeof expectedSize === "number" &&
    Number.isFinite(expectedSize) &&
    expectedSize > 0 &&
    bytes.byteLength !== expectedSize
  ) {
    return {
      ok: false,
      reason: `Taille d’archive inattendue : ${bytes.byteLength} octets reçus contre ${expectedSize} attendus.`,
    }
  }
  const digest = crypto.createHash("sha256").update(bytes).digest("hex").toLowerCase()
  if (digest !== normalizedExpected) {
    return {
      ok: false,
      reason: `Empreinte SHA-256 invalide (${digest.slice(0, 12)}… ≠ ${normalizedExpected.slice(0, 12)}…).`,
    }
  }
  return { ok: true, digest }
}

/**
 * Clé publique Ed25519 épinglée dans le code (SEC-20 / SEC-21 / Q3).
 * Aucun remplacement par variable d'environnement n'est accepté.
 * Tant qu'elle reste vide, la vérification échoue fermée.
 */
export const PINNED_MANIFEST_PUBLIC_KEY_PEM = ""

export function verifyUpdaterManifestSignature(
  manifestText: string,
  signatureBase64: string,
  publicKeyPem: string = PINNED_MANIFEST_PUBLIC_KEY_PEM,
): boolean {
  const pem = publicKeyPem.trim()
  if (!pem || !pem.includes("BEGIN PUBLIC KEY")) return false
  try {
    const normalizedSig = signatureBase64.replace(/\s+/g, "")
    if (!/^[A-Za-z0-9+/]{86}==$/.test(normalizedSig)) return false
    const keyObject = crypto.createPublicKey({ format: "pem", key: pem, type: "spki" })
    if (keyObject.asymmetricKeyType !== "ed25519") return false
    return crypto.verify(null, Buffer.from(manifestText, "utf8"), keyObject, Buffer.from(normalizedSig, "base64"))
  } catch {
    return false
  }
}

/** SEC-25 : comparaison semver numérique des préversions (ex. beta.10 > beta.2). */
export function compareVersionsNumeric(left: string, right: string): number {
  const parse = (raw: string) => {
    const clean = raw.trim().replace(/^v/, "")
    const [corePart = "0.0.0", prePart = ""] = clean.split("-", 2)
    const core = corePart.split(".").map((n) => Number.parseInt(n, 10) || 0)
    const pre = prePart ? prePart.split(".") : []
    return { core, pre }
  }
  const a = parse(left)
  const b = parse(right)
  const maxCore = Math.max(a.core.length, b.core.length)
  for (let i = 0; i < maxCore; i++) {
    const av = a.core[i] ?? 0
    const bv = b.core[i] ?? 0
    if (av !== bv) return av > bv ? 1 : -1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  const maxPre = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < maxPre; i++) {
    const ap = a.pre[i]
    const bp = b.pre[i]
    if (ap === undefined) return -1
    if (bp === undefined) return 1
    const aNum = /^\d+$/.test(ap)
    const bNum = /^\d+$/.test(bp)
    if (aNum && bNum) {
      const diff = Number(ap) - Number(bp)
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1
    } else if (ap !== bp) {
      return ap > bp ? 1 : -1
    }
  }
  return 0
}

export async function fetchLatestMaiRelease(input?: {
  readonly releasesUrl?: string
  readonly fetcher?: typeof fetch
}): Promise<
  | {
      readonly ok: true
      readonly version: string
      readonly tagName: string
      readonly htmlUrl: string
      readonly notes?: string
      readonly publishedAt?: string
      readonly assets: ReadonlyArray<ReleaseAsset>
    }
  | { readonly ok: false; readonly message: string }
> {
  // SEC-20 / SEC-21 : épinglage de clé publique Ed25519 (fail-closed tant que vide) + allowlist HTTPS.
  const pinnedManifestKey = ""
  const releasesUrl = input?.releasesUrl || process.env.MAI_CODE_RELEASES_URL?.trim() || MAI_RELEASES_API_URL
  const parsedReleasesUrl = new URL(releasesUrl)
  const allowedReleaseHosts = new Set(["api.github.com", "github.com", "objects.githubusercontent.com"])
  const isLoopbackRelease = parsedReleasesUrl.hostname === "127.0.0.1" || parsedReleasesUrl.hostname === "localhost"
  if (
    !isLoopbackRelease &&
    (parsedReleasesUrl.protocol !== "https:" || !allowedReleaseHosts.has(parsedReleasesUrl.hostname.toLowerCase()))
  ) {
    return {
      ok: false,
      message: `URL de releases refusée (${parsedReleasesUrl.origin}). HTTPS et hôte officiel obligatoires.`,
    }
  }
  void pinnedManifestKey
  const fetcher = input?.fetcher ?? fetch
  try {
    const response = await fetcher(releasesUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `mai/${MAI_CODE_VERSION}`,
      },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      return {
        ok: false,
        message: `Version actuelle ${MAI_CODE_VERSION}. Impossible d’interroger mDevsLabs/Web (HTTP ${response.status}).`,
      }
    }
    const payload = (await response.json()) as {
      tag_name?: unknown
      name?: unknown
      html_url?: unknown
      body?: unknown
      published_at?: unknown
      assets?: unknown
    }
    const tagRaw =
      typeof payload.tag_name === "string" ? payload.tag_name : typeof payload.name === "string" ? payload.name : ""
    const semver = extractSemverFromTag(tagRaw)
    if (!semver) {
      return {
        ok: false,
        message: `Version actuelle ${MAI_CODE_VERSION}. Impossible d’analyser le tag de release mDevsLabs/Web.`,
      }
    }
    const htmlUrl = typeof payload.html_url === "string" ? payload.html_url : MAI_RELEASES_PAGE_URL
    const notes = typeof payload.body === "string" && payload.body.trim() ? payload.body.trim() : undefined
    const publishedAt = typeof payload.published_at === "string" ? payload.published_at : undefined
    const rawAssets = Array.isArray(payload.assets) ? payload.assets : []
    const assets: ReleaseAsset[] = rawAssets.flatMap((item) => {
      if (typeof item !== "object" || item === null) return []
      const candidate = item as { name?: unknown; browser_download_url?: unknown; size?: unknown }
      if (typeof candidate.name !== "string" || typeof candidate.browser_download_url !== "string") return []
      return [
        {
          name: candidate.name,
          browser_download_url: candidate.browser_download_url,
          size: typeof candidate.size === "number" ? candidate.size : 0,
        },
      ]
    })
    return { ok: true, version: semver, tagName: tagRaw, htmlUrl, notes, publishedAt, assets }
  } catch {
    return {
      ok: false,
      message: `Version actuelle ${MAI_CODE_VERSION}. Hors ligne ou releases mDevsLabs/Web inaccessibles (${MAI_RELEASES_PAGE_URL}).`,
    }
  }
}

export async function checkMaiUpdateStatus(input?: {
  readonly currentVersion?: string
  readonly releasesUrl?: string
  readonly fetcher?: typeof fetch
}): Promise<CheckResult | undefined> {
  const currentVersion = input?.currentVersion ?? MAI_CODE_VERSION
  const latest = await fetchLatestMaiRelease({
    releasesUrl: input?.releasesUrl,
    fetcher: input?.fetcher,
  })
  if (!latest.ok) {
    return { type: "unavailable", message: latest.message }
  }
  const decision = action(currentVersion, latest.version, "notify")
  if (decision !== "none" && compareSemver(latest.version, currentVersion) > 0) {
    return { type: "available", version: latest.version, notes: latest.notes, htmlUrl: latest.htmlUrl }
  }
  return undefined
}

export interface ApplyUpdateOptions {
  readonly releasesUrl?: string
  readonly fetcher?: typeof fetch
  readonly targetExecPath?: string
  readonly platform?: string
  readonly arch?: string
  readonly openBrowser?: boolean
  readonly allowFallbackDir?: boolean
  readonly force?: boolean
  readonly onProgress?: (progress: DownloadProgress) => void
}

function findExtractedBinary(dir: string, binName: string): string | undefined {
  const direct = path.join(dir, binName)
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = findExtractedBinary(full, binName)
      if (nested) return nested
    } else if (entry.isFile() && entry.name === binName) {
      return full
    }
  }
  return undefined
}

async function readResponseWithProgress(
  response: Response,
  expectedSize: number | undefined,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<Uint8Array> {
  const headerLength = Number.parseInt(response.headers?.get?.("content-length") ?? "", 10)
  const totalBytes = Number.isFinite(headerLength) && headerLength > 0 ? headerLength : expectedSize
  if (!response.body || typeof response.body.getReader !== "function") {
    const bytes = new Uint8Array(await response.arrayBuffer())
    onProgress?.({
      downloadedBytes: bytes.byteLength,
      totalBytes: totalBytes ?? bytes.byteLength,
      percent: 100,
    })
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let downloadedBytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      chunks.push(value)
      downloadedBytes += value.byteLength
      const percent =
        totalBytes && totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : undefined
      onProgress?.({ downloadedBytes, totalBytes, percent })
    }
  }
  const merged = new Uint8Array(downloadedBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  onProgress?.({ downloadedBytes, totalBytes: totalBytes ?? downloadedBytes, percent: 100 })
  return merged
}

async function applyCurlSelfUpdate(version: string, options?: ApplyUpdateOptions): Promise<void> {
  const platform = options?.platform ?? process.platform
  const arch = options?.arch ?? process.arch
  const assetName = resolveCliAssetName(platform, arch)
  if (!assetName) {
    throw new Error(`Plateforme non prise en charge pour l’auto-mise à jour : ${platform}/${arch}`)
  }

  const binName = platform === "win32" ? "mai.exe" : "mai"
  let targetExec = path.resolve(options?.targetExecPath ?? process.execPath)
  let targetDir = path.dirname(targetExec)
  try {
    fs.accessSync(targetDir, fs.constants.W_OK)
  } catch {
    const fallbackDir = path.join(os.homedir(), ".mai", "bin")
    const canFallback = options?.allowFallbackDir !== false && !options?.targetExecPath
    if (canFallback) {
      try {
        fs.mkdirSync(fallbackDir, { recursive: true })
        fs.accessSync(fallbackDir, fs.constants.W_OK)
        targetDir = fallbackDir
        targetExec = path.join(fallbackDir, binName)
      } catch {
        throw new Error(
          `Dossier « ${targetDir} » en lecture seule. Mettez à jour via mAI Desktop ou « curl -fsSL ${MAI_INSTALL_SCRIPT_URL} | bash ».`,
        )
      }
    } else {
      throw new Error(
        `Dossier « ${targetDir} » en lecture seule. Mettez à jour via mAI Desktop ou « curl -fsSL ${MAI_INSTALL_SCRIPT_URL} | bash ».`,
      )
    }
  }

  const release = await fetchLatestMaiRelease({
    releasesUrl: options?.releasesUrl,
    fetcher: options?.fetcher,
  })
  if (!release.ok) {
    throw new Error(release.message)
  }

  const asset = release.assets.find((item) => item.name === assetName)
  const manifestAsset = release.assets.find((item) => item.name === "installer-manifest.json")
  const sigAsset = release.assets.find((item) => item.name === "installer-manifest.json.sig")
  if (!asset || !manifestAsset || !sigAsset) {
    throw new Error(
      `Archive ${assetName} ou manifeste signé (installer-manifest.json + .sig) introuvable pour la version ${version}. Téléchargez depuis ${MAI_RELEASES_PAGE_URL}.`,
    )
  }

  // SEC-20 : refus d'installation d'une version inférieure ou égale à la version courante sans --force.
  if (compareVersionsNumeric(release.version, MAI_CODE_VERSION) <= 0 && !options?.force) {
    throw new Error(`Refus de downgrade/réinstallation (${release.version} <= ${MAI_CODE_VERSION}) sans --force.`)
  }
  if (version && release.version !== version) {
    throw new Error(`Version reçue (${release.version}) différente de la version demandée (${version}).`)
  }

  const fetcher = options?.fetcher ?? fetch
  const manifestRes = await fetcher(manifestAsset.browser_download_url, {
    headers: { "User-Agent": `mai/${MAI_CODE_VERSION}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!manifestRes.ok) {
    throw new Error(`Impossible de télécharger installer-manifest.json (HTTP ${manifestRes.status}).`)
  }
  const manifestText = await manifestRes.text()
  const sigRes = await fetcher(sigAsset.browser_download_url, {
    headers: { "User-Agent": `mai/${MAI_CODE_VERSION}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!sigRes.ok) {
    throw new Error(`Impossible de télécharger installer-manifest.json.sig (HTTP ${sigRes.status}).`)
  }
  const sigText = (await sigRes.text()).trim()
  // Clé publique Ed25519 épinglée (Q3 : constante vide fail-closed tant que non fournie).
  if (!verifyUpdaterManifestSignature(manifestText, sigText)) {
    throw new Error("Signature Ed25519 du manifeste invalide ou clé publique non épinglée (SEC-20, fail-closed).")
  }
  const manifestJson = JSON.parse(manifestText) as { files?: ReadonlyArray<Partial<InstallerManifestEntry>> }
  const manifestEntry = Array.isArray(manifestJson.files)
    ? manifestJson.files.find((entry) => entry?.name === assetName)
    : undefined
  if (!manifestEntry || typeof manifestEntry.sha256 !== "string") {
    throw new Error(`Entrée ${assetName} absente de installer-manifest.json : mise à jour annulée par sécurité.`)
  }

  const archiveRes = await fetcher(asset.browser_download_url, {
    headers: { "User-Agent": `mai/${MAI_CODE_VERSION}` },
    signal: AbortSignal.timeout(120_000),
  })
  if (!archiveRes.ok) {
    throw new Error(`Téléchargement de ${assetName} impossible (HTTP ${archiveRes.status}).`)
  }
  const expectedSize = typeof manifestEntry.size === "number" ? manifestEntry.size : asset.size
  const archiveBytes = await readResponseWithProgress(archiveRes, expectedSize, options?.onProgress)
  const integrity = verifyArchiveIntegrity(archiveBytes, manifestEntry.sha256, expectedSize)
  if (!integrity.ok) {
    throw new Error(integrity.reason)
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-cli-upgrade-"))
  const archiveFile = path.join(tmpDir, assetName)
  const extractDir = path.join(tmpDir, "extract")
  fs.mkdirSync(extractDir, { recursive: true })
  try {
    fs.writeFileSync(archiveFile, archiveBytes)
    if (assetName.endsWith(".tar.gz")) {
      const tarRes = spawnSync("tar", ["-xzf", archiveFile, "-C", extractDir], { encoding: "utf8", timeout: 60_000 })
      if (tarRes.status !== 0) {
        throw new Error(tarRes.stderr?.trim() || "Échec de décompression tar.gz.")
      }
    } else if (platform === "win32") {
      // ZipFile::ExtractToDirectory + $ErrorActionPreference='Stop' évite les échecs silencieux
      // (code de sortie 0) et les problèmes de caractères spéciaux/jokers d'Expand-Archive.
      const psRes = spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:MAI_ZIP_ARCHIVE, $env:MAI_ZIP_DEST)",
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            MAI_ZIP_ARCHIVE: archiveFile,
            MAI_ZIP_DEST: extractDir,
          },
          timeout: 60_000,
        },
      )
      if (psRes.status !== 0) {
        throw new Error(psRes.stderr?.trim() || psRes.stdout?.trim() || "Échec de décompression zip.")
      }
    } else {
      const unzipRes = spawnSync("unzip", ["-oq", archiveFile, "-d", extractDir], { encoding: "utf8", timeout: 60_000 })
      if (unzipRes.status !== 0) {
        throw new Error(unzipRes.stderr?.trim() || "Échec de décompression zip.")
      }
    }

    const binName = platform === "win32" ? "mai.exe" : "mai"
    const extractedBin = findExtractedBinary(extractDir, binName)
    if (!extractedBin) {
      let foundEntries: string[] = []
      try {
        foundEntries = fs.readdirSync(extractDir, { recursive: true }).map((entry) => String(entry))
      } catch {
        // ignore
      }
      const detail = foundEntries.length > 0 ? ` (trouvé : ${foundEntries.slice(0, 10).join(", ")})` : " (dossier vide)"
      throw new Error(`Binaire « ${binName} » introuvable dans l’archive extraite${detail}.`)
    }

    const stagedPath = path.join(targetDir, `.${binName}.upgrade-${process.pid}`)
    const backupPath = path.join(targetDir, `.${binName}.bak-${process.pid}`)
    fs.copyFileSync(extractedBin, stagedPath)
    if (platform !== "win32") {
      fs.chmodSync(stagedPath, 0o755)
    }

    const hadTarget = fs.existsSync(targetExec)
    try {
      if (hadTarget) {
        fs.renameSync(targetExec, backupPath)
      }
      fs.renameSync(stagedPath, targetExec)
    } catch (swapError) {
      fs.rmSync(stagedPath, { force: true })
      if (hadTarget && fs.existsSync(backupPath) && !fs.existsSync(targetExec)) {
        try {
          fs.renameSync(backupPath, targetExec)
        } catch {
          // Meilleur effort de restauration
        }
      }
      throw swapError
    }
    if (hadTarget && fs.existsSync(backupPath)) {
      try {
        fs.rmSync(backupPath, { force: true })
      } catch {
        // Sous Windows le binaire en cours d'exécution reste verrouillé jusqu'à la sortie.
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

export async function applyMaiUpdate(
  version: string,
  method = detectInstallMethod(),
  options?: ApplyUpdateOptions,
): Promise<void> {
  const clean = extractSemverFromTag(version)
  if (!clean) {
    throw new Error(`Version de mise à jour mAICLI invalide : ${version}`)
  }
  if (method === "curl") {
    await applyCurlSelfUpdate(clean, options)
    return
  }
  if (method === "npm" || method === "pnpm" || method === "bun" || method === "yarn" || method === "brew") {
    const commandByMethod: Record<"npm" | "pnpm" | "bun" | "yarn" | "brew", { cmd: string; args: string[] }> = {
      npm: { cmd: "npm", args: ["install", "-g", `@mdevs/cli@${clean}`] },
      pnpm: { cmd: "pnpm", args: ["add", "-g", `@mdevs/cli@${clean}`] },
      bun: { cmd: "bun", args: ["add", "-g", `@mdevs/cli@${clean}`] },
      yarn: { cmd: "yarn", args: ["global", "add", `@mdevs/cli@${clean}`] },
      brew: { cmd: "brew", args: ["upgrade", "maicli"] },
    }
    const { cmd, args } = commandByMethod[method]
    const result = spawnSync(cmd, args, { encoding: "utf8", timeout: 120_000 })
    if (result.status !== 0) {
      throw new Error(result.stderr?.trim() || `Échec de ${cmd} ${args.join(" ")}`)
    }
    return
  }
  if (options?.openBrowser !== false && process.stdout.isTTY) {
    await openUrl(`${MAI_RELEASES_PAGE_URL}`).catch(() => undefined)
  }
  throw new Error(
    `Mise à jour manuelle requise pour la version ${clean} : utilisez mAI Desktop, « curl -fsSL ${MAI_INSTALL_SCRIPT_URL} | bash » ou ${MAI_RELEASES_PAGE_URL}`,
  )
}

/**
 * Service de mise à jour mAICLI (/update et `mai upgrade`).
 * Interroge uniquement les releases officielles mDevsLabs/Web à la demande (jamais l'upstream).
 */
export const layer = Layer.succeed(
  Service,
  Service.of({
    run: () =>
      Effect.tryPromise(async () => {
        if (process.env.NODE_ENV === "test") return undefined
        const status = await checkMaiUpdateStatus()
        if (status?.type === "available" || status?.type === "installed") {
          return status
        }
        return undefined
      }).pipe(Effect.catch(() => Effect.succeed(undefined))),
    check: () => Effect.tryPromise(() => checkMaiUpdateStatus()),
    apply: (version) => Effect.tryPromise(() => applyMaiUpdate(version)),
    method: () => Effect.succeed(detectInstallMethod()),
    managed: () => Effect.succeed(undefined),
    latest: () =>
      Effect.tryPromise(async () => {
        const res = await fetchLatestMaiRelease()
        return res.ok ? res.version : MAI_CODE_VERSION
      }),
    upgrade: (method, version) => Effect.tryPromise(() => applyMaiUpdate(version, method)),
    removal: () => undefined,
  }),
)

export * as Updater from "./updater"
export { action, type Action, type Policy } from "./updater-action"

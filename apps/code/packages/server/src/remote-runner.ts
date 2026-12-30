import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  assertLocalPathConfined,
  canonicalizePath,
  extractLocalEnvVarNames,
  isBlockedSensitiveLocalPath,
  isLocalSecretEnvFile,
} from "@mdevs/mai-util/security/path-confinement"

/**
 * Contrôleur local d'exécution distante sur l'appareil (Phase 6) :
 * - concurrence bornée selon CPU/RAM avec file visible (CLI-D31) ;
 * - avertissement et détection de conflits sur même dossier en parallèle (CLI-D32) ;
 * - approbation de session bornée à (conversationId, toolType) (CLI-D33) ;
 * - checkpoint pré-run et annulation du dernier run entier avec garde de conflit (CLI-D37) ;
 * - explorateur de fichiers en lecture seule confiné (CLI-D36, D28, D29, D30).
 */

export const LOCAL_MAX_CONCURRENT_HARD_CAP = 6
export const LOCAL_EXPLORER_MAX_FILE_BYTES = 512 * 1024
export const LOCAL_EXPLORER_MAX_ENTRIES = 250

export function computeLocalConcurrencyLimit(
  cpuCount = os.cpus().length,
  totalRamMb = Math.round(os.totalmem() / (1024 * 1024)),
): number {
  const cpus = Math.max(1, Math.floor(cpuCount))
  const ramGb = Math.max(1, Math.floor(totalRamMb / 1024))
  return Math.min(LOCAL_MAX_CONCURRENT_HARD_CAP, Math.max(1, Math.min(Math.floor(cpus / 2), Math.floor(ramGb / 4))))
}

export interface ActiveLocalRun {
  readonly runId: string
  readonly chatId: string
  readonly directory: string
  readonly mode: "agent" | "plan"
  readonly startedAt: number
  readonly touchedFiles: Set<string>
}

export interface PreRunCheckpoint {
  readonly runId: string
  readonly chatId: string
  readonly directory: string
  readonly createdAt: number
  /** Contenu avant le run (null = le fichier n'existait pas avant le run). */
  readonly beforeSnapshots: Map<string, Buffer | null>
  /** Empreinte SHA-256 attendue après la fin du run (pour détecter une modif externe). */
  readonly afterHashes: Map<string, string | null>
}

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex")
}

export class LocalRemoteRunCoordinator {
  private readonly active = new Map<string, ActiveLocalRun>()
  private readonly queue: Array<{ readonly runId: string; readonly chatId: string; readonly directory: string }> = []
  private readonly sessionApprovals = new Set<string>()
  private readonly lastCheckpointByChat = new Map<string, PreRunCheckpoint>()
  private readonly maxConcurrent: number

  constructor(maxConcurrent = computeLocalConcurrencyLimit()) {
    this.maxConcurrent = Math.max(1, Math.min(LOCAL_MAX_CONCURRENT_HARD_CAP, maxConcurrent))
  }

  get limit(): number {
    return this.maxConcurrent
  }

  /**
   * Enregistre le démarrage (ou la mise en file) d'un run et signale si un
   * autre run tourne déjà sur le même dossier (CLI-D31 / CLI-D32).
   */
  admitRun(input: {
    readonly runId: string
    readonly chatId: string
    readonly directory: string
    readonly mode: "agent" | "plan"
  }): {
    readonly started: boolean
    readonly queuedPosition: number
    readonly parallelSameFolderWarning: boolean
    readonly parallelRunIds: string[]
  } {
    const canonicalDir = canonicalizePath(input.directory)
    const parallelRunIds = [...this.active.values()]
      .filter((r) => r.directory === canonicalDir && r.runId !== input.runId)
      .map((r) => r.runId)

    if (this.active.size >= this.maxConcurrent) {
      this.queue.push({ chatId: input.chatId, directory: canonicalDir, runId: input.runId })
      return {
        parallelRunIds,
        parallelSameFolderWarning: parallelRunIds.length > 0,
        queuedPosition: this.queue.length,
        started: false,
      }
    }

    this.active.set(input.runId, {
      chatId: input.chatId,
      directory: canonicalDir,
      mode: input.mode,
      runId: input.runId,
      startedAt: Date.now(),
      touchedFiles: new Set(),
    })

    return {
      parallelRunIds,
      parallelSameFolderWarning: parallelRunIds.length > 0,
      queuedPosition: 0,
      started: true,
    }
  }

  /**
   * Enregistre une écriture de fichier et détecte un conflit si un autre run
   * actif sur le même dossier a déjà modifié ce fichier (CLI-D32).
   */
  recordFileTouch(runId: string, filePath: string): { readonly conflictWithRunIds: string[] } {
    const run = this.active.get(runId)
    if (!run) return { conflictWithRunIds: [] }
    const canonical = canonicalizePath(filePath)
    run.touchedFiles.add(canonical)
    const conflictWithRunIds: string[] = []
    for (const other of this.active.values()) {
      if (other.runId !== runId && other.directory === run.directory && other.touchedFiles.has(canonical)) {
        conflictWithRunIds.push(other.runId)
      }
    }
    return { conflictWithRunIds }
  }

  finishRun(runId: string): { readonly nextQueuedRunId?: string } {
    this.active.delete(runId)
    const idx = this.queue.findIndex((q) => q.runId === runId)
    if (idx !== -1) this.queue.splice(idx, 1)
    const next = this.queue.shift()
    return { nextQueuedRunId: next?.runId }
  }

  /**
   * CLI-D33 : approbation de session bornée à `(conversationId, toolType)`.
   * Jamais globale à l'appareil ni permanente.
   */
  grantSessionToolApproval(conversationId: string, toolType: string): void {
    this.sessionApprovals.add(`${conversationId}::${toolType}`)
  }

  hasSessionToolApproval(conversationId: string, toolType: string): boolean {
    return this.sessionApprovals.has(`${conversationId}::${toolType}`)
  }

  clearConversationApprovals(conversationId: string): void {
    const prefix = `${conversationId}::`
    for (const key of this.sessionApprovals) {
      if (key.startsWith(prefix)) this.sessionApprovals.delete(key)
    }
  }

  /**
   * CLI-D37 : capture un checkpoint avant modification d'un fichier dans un run
   * Agent et enregistre l'empreinte finale pour détecter toute modification
   * ultérieure avant d'autoriser une annulation.
   */
  beginCheckpoint(chatId: string, runId: string, directory: string): PreRunCheckpoint {
    const cp: PreRunCheckpoint = {
      afterHashes: new Map(),
      beforeSnapshots: new Map(),
      chatId,
      createdAt: Date.now(),
      directory: canonicalizePath(directory),
      runId,
    }
    this.lastCheckpointByChat.set(chatId, cp)
    return cp
  }

  captureBeforeEdit(chatId: string, filePath: string): void {
    const cp = this.lastCheckpointByChat.get(chatId)
    if (!cp) return
    const canonical = canonicalizePath(filePath)
    if (cp.beforeSnapshots.has(canonical)) return
    try {
      cp.beforeSnapshots.set(canonical, fs.readFileSync(canonical))
    } catch {
      cp.beforeSnapshots.set(canonical, null)
    }
  }

  finalizeCheckpointAfterRun(chatId: string): void {
    const cp = this.lastCheckpointByChat.get(chatId)
    if (!cp) return
    for (const filePath of cp.beforeSnapshots.keys()) {
      try {
        cp.afterHashes.set(filePath, sha256Buffer(fs.readFileSync(filePath)))
      } catch {
        cp.afterHashes.set(filePath, null)
      }
    }
  }

  hasRevertibleCheckpoint(chatId: string): boolean {
    const cp = this.lastCheckpointByChat.get(chatId)
    return Boolean(cp && cp.beforeSnapshots.size > 0)
  }

  /**
   * CLI-D37 : annule uniquement le dernier run entier. Signale les conflits
   * si des fichiers ont été modifiés depuis la fin du run (aucun écrasement silencieux).
   */
  revertLastRun(
    chatId: string,
    options?: { readonly forceOnConflict?: boolean },
  ):
    | { readonly ok: true; readonly revertedFiles: string[] }
    | {
        readonly ok: false
        readonly code: "no_checkpoint" | "conflict"
        readonly conflictFiles?: string[]
        readonly message: string
      } {
    const cp = this.lastCheckpointByChat.get(chatId)
    if (!cp) {
      return {
        code: "no_checkpoint",
        message: "Aucun checkpoint disponible pour annuler le dernier run de cette conversation.",
        ok: false,
      }
    }

    const conflictFiles: string[] = []
    for (const [filePath, expectedAfterHash] of cp.afterHashes) {
      let currentHash: string | null = null
      try {
        currentHash = sha256Buffer(fs.readFileSync(filePath))
      } catch {
        currentHash = null
      }
      if (currentHash !== expectedAfterHash) {
        conflictFiles.push(path.relative(cp.directory, filePath))
      }
    }

    if (conflictFiles.length > 0 && !options?.forceOnConflict) {
      return {
        code: "conflict",
        conflictFiles,
        message:
          "Des fichiers ont été modifiés depuis la fin du dernier run. L'annulation automatique a été interrompue pour éviter tout écrasement silencieux.",
        ok: false,
      }
    }

    const revertedFiles: string[] = []
    for (const [filePath, beforeContent] of cp.beforeSnapshots) {
      if (beforeContent === null) {
        if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true })
      } else {
        fs.mkdirSync(path.dirname(filePath), { recursive: true })
        fs.writeFileSync(filePath, beforeContent)
      }
      revertedFiles.push(path.relative(cp.directory, filePath))
    }

    this.lastCheckpointByChat.delete(chatId)
    return { ok: true, revertedFiles }
  }
}

/**
 * Charge les motifs simples du `.gitignore` racine pour filtrer la navigation
 * distante (CLI-D29).
 */
function loadGitignoreMatchers(directory: string): ReadonlySet<string> {
  const ignored = new Set<string>(["node_modules", ".git", ".next", "dist", ".turbo"])
  try {
    const raw = fs.readFileSync(path.join(directory, ".gitignore"), "utf8")
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith("#") || line.startsWith("!")) continue
      ignored.add(line.replace(/^\/+/, "").replace(/\/+$/, ""))
    }
  } catch {
    // Aucun .gitignore présent
  }
  return ignored
}

export function listConfinedDirectory(input: {
  readonly directory: string
  readonly approvedRoots: readonly string[]
  readonly maxEntries?: number
}):
  | {
      readonly ok: true
      readonly directory: string
      readonly entries: Array<{
        readonly name: string
        readonly type: "file" | "directory"
        readonly size?: number
        readonly envProtected?: boolean
      }>
      readonly truncated: boolean
    }
  | { readonly ok: false; readonly reason: string } {
  const check = assertLocalPathConfined({
    approvedRoots: input.approvedRoots,
    isRemote: true,
    targetPath: input.directory,
  })
  if (!check.ok) return check

  const maxEntries = Math.min(LOCAL_EXPLORER_MAX_ENTRIES, Math.max(1, input.maxEntries ?? LOCAL_EXPLORER_MAX_ENTRIES))
  const gitignore = loadGitignoreMatchers(check.canonicalPath)
  const rawEntries = fs.readdirSync(check.canonicalPath, { withFileTypes: true })
  const entries: Array<{
    readonly name: string
    readonly type: "file" | "directory"
    readonly size?: number
    readonly envProtected?: boolean
  }> = []
  let truncated = false

  for (const dirent of rawEntries.sort((a, b) => a.name.localeCompare(b.name, "fr"))) {
    const full = path.join(check.canonicalPath, dirent.name)
    if (isBlockedSensitiveLocalPath(full)) continue
    const isEnv = isLocalSecretEnvFile(dirent.name)
    // CLI-D29 : fichiers cachés et entrées .gitignore masqués par défaut (sauf
    // indicateur `.env` protégé pour afficher uniquement les noms de variables).
    if (!isEnv && (dirent.name.startsWith(".") || gitignore.has(dirent.name))) continue
    if (entries.length >= maxEntries) {
      truncated = true
      break
    }
    if (dirent.isDirectory()) {
      entries.push({ name: dirent.name, type: "directory" })
    } else if (dirent.isFile()) {
      let size = 0
      try {
        size = fs.statSync(full).size
      } catch {
        size = 0
      }
      entries.push({ ...(isEnv ? { envProtected: true } : {}), name: dirent.name, size, type: "file" })
    }
  }

  return { directory: check.canonicalPath, entries, ok: true, truncated }
}

export function readConfinedFile(input: {
  readonly directory: string
  readonly relativeFile: string
  readonly approvedRoots: readonly string[]
  readonly maxBytes?: number
}):
  | {
      readonly ok: true
      readonly content: string | null
      readonly truncated: boolean
      readonly envProtected?: boolean
      readonly variableNames?: string[]
    }
  | { readonly ok: false; readonly reason: string } {
  const targetPath = path.join(input.directory, input.relativeFile)
  if (isLocalSecretEnvFile(targetPath)) {
    const envCheck = assertLocalPathConfined({
      approvedRoots: input.approvedRoots,
      isRemote: false,
      targetPath,
    })
    if (!envCheck.ok) return envCheck
    try {
      const raw = fs.readFileSync(envCheck.canonicalPath, "utf8")
      return {
        content: null,
        envProtected: true,
        ok: true,
        truncated: false,
        variableNames: extractLocalEnvVarNames(raw),
      }
    } catch {
      return { ok: false, reason: "Fichier .env introuvable." }
    }
  }

  const check = assertLocalPathConfined({
    approvedRoots: input.approvedRoots,
    isRemote: true,
    targetPath,
  })
  if (!check.ok) return check

  const maxBytes = Math.min(
    LOCAL_EXPLORER_MAX_FILE_BYTES,
    Math.max(1024, input.maxBytes ?? LOCAL_EXPLORER_MAX_FILE_BYTES),
  )
  try {
    const stat = fs.statSync(check.canonicalPath)
    if (!stat.isFile()) return { ok: false, reason: "La cible n'est pas un fichier lisible." }
    const buf = fs.readFileSync(check.canonicalPath)
    const truncated = buf.byteLength > maxBytes
    const content = (truncated ? buf.subarray(0, maxBytes) : buf).toString("utf8")
    return { content, ok: true, truncated }
  } catch {
    return { ok: false, reason: "Impossible de lire ce fichier." }
  }
}

/**
 * Liste uniquement les noms de sous-dossiers non cachés et non sensibles à
 * partir d'un dossier de base (par défaut `$HOME`), sans jamais exposer le
 * contenu d'aucun fichier. Utilisé pour parcourir et demander l'ajout d'une
 * racine autorisée (toujours soumise à validation locale CLI-D8).
 */
export function listSafeLocalDirectories(input: {
  readonly base?: string
  readonly query?: string
  readonly maxEntries?: number
}):
  | {
      readonly ok: true
      readonly base: string
      readonly home: string
      readonly parent: string | null
      readonly directories: Array<{ readonly name: string; readonly path: string }>
      readonly truncated: boolean
    }
  | { readonly ok: false; readonly reason: string } {
  const home = canonicalizePath(os.homedir())
  const rawBase = input.base?.trim() ? path.resolve(input.base.trim()) : home
  let canonicalBase: string
  try {
    canonicalBase = canonicalizePath(rawBase)
  } catch {
    return { ok: false, reason: "Chemin de dossier invalide." }
  }
  if (isBlockedSensitiveLocalPath(canonicalBase)) {
    return { ok: false, reason: "Ce dossier est protégé par la liste d'interdiction locale (CLI-D28)." }
  }
  if (!fs.existsSync(canonicalBase) || !fs.statSync(canonicalBase).isDirectory()) {
    return { ok: false, reason: "Dossier introuvable sur cet appareil." }
  }

  const normalizedQuery = (input.query ?? "").trim().toLowerCase()
  const maxEntries = Math.min(100, Math.max(1, input.maxEntries ?? 100))

  let rawEntries: fs.Dirent[]
  try {
    rawEntries = fs.readdirSync(canonicalBase, { withFileTypes: true })
  } catch {
    return { ok: false, reason: "Impossible de lire ce dossier sur cet appareil." }
  }

  const matches: Array<{ readonly name: string; readonly path: string }> = []
  for (const dirent of rawEntries) {
    if (!dirent.isDirectory()) continue
    if (dirent.name.startsWith(".")) continue
    if (normalizedQuery && !dirent.name.toLowerCase().includes(normalizedQuery)) continue
    const candidate = path.join(canonicalBase, dirent.name)
    let canonicalChild: string
    try {
      canonicalChild = canonicalizePath(candidate)
    } catch {
      continue
    }
    if (isBlockedSensitiveLocalPath(canonicalChild)) continue
    matches.push({ name: dirent.name, path: canonicalChild })
  }
  matches.sort((a, b) => a.name.localeCompare(b.name, "fr"))

  const parentDir = path.dirname(canonicalBase)
  const parent =
    parentDir !== canonicalBase && !isBlockedSensitiveLocalPath(parentDir) ? canonicalizePath(parentDir) : null

  return {
    base: canonicalBase,
    directories: matches.slice(0, maxEntries),
    home,
    ok: true,
    parent,
    truncated: matches.length > maxEntries,
  }
}

export const LOCAL_GIT_DIFF_MAX_BYTES = 256 * 1024

/**
 * Lit en lecture seule le statut et le diff Git d'un dossier confiné aux racines
 * approuvées, en excluant tout fichier sensible (.env, clés, secrets).
 */
export function readConfinedGitDiff(input: {
  readonly directory: string
  readonly approvedRoots: readonly string[]
  readonly maxBytes?: number
}):
  | {
      readonly ok: true
      readonly isGitRepo: boolean
      readonly branch: string | null
      readonly changedFiles: Array<{ readonly path: string; readonly status: string }>
      readonly diffText: string
      readonly truncated: boolean
    }
  | { readonly ok: false; readonly reason: string } {
  const check = assertLocalPathConfined({
    approvedRoots: input.approvedRoots,
    isRemote: true,
    targetPath: input.directory,
  })
  if (!check.ok) return check

  const maxBytes = Math.min(LOCAL_GIT_DIFF_MAX_BYTES, Math.max(4096, input.maxBytes ?? LOCAL_GIT_DIFF_MAX_BYTES))
  const cwd = check.canonicalPath

  const runGit = (args: string[]): string | null => {
    try {
      return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: maxBytes + 64 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 8_000,
      })
    } catch {
      return null
    }
  }

  const inside = runGit(["rev-parse", "--is-inside-work-tree"])
  if (!inside || inside.trim() !== "true") {
    return {
      branch: null,
      changedFiles: [],
      diffText: "",
      isGitRepo: false,
      ok: true,
      truncated: false,
    }
  }

  const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"])?.trim() || null
  const rawStatus = runGit(["status", "--porcelain=v1", "-uall"]) ?? ""
  const changedFiles: Array<{ readonly path: string; readonly status: string }> = []
  const safePaths: string[] = []

  for (const line of rawStatus.split(/\r?\n/)) {
    if (!line || line.length < 4) continue
    const status = line.slice(0, 2).trim() || "M"
    const rawRel = line.slice(3).trim()
    const relPath = rawRel.includes(" -> ") ? (rawRel.split(" -> ").at(-1) ?? rawRel) : rawRel
    const full = path.join(cwd, relPath)
    if (isLocalSecretEnvFile(relPath) || isBlockedSensitiveLocalPath(full)) continue
    changedFiles.push({ path: relPath, status })
    safePaths.push(relPath)
  }

  let diffText = ""
  if (safePaths.length > 0) {
    const unstaged = runGit(["diff", "--no-color", "--no-ext-diff", "--", ...safePaths.slice(0, 80)]) ?? ""
    const staged = runGit(["diff", "--cached", "--no-color", "--no-ext-diff", "--", ...safePaths.slice(0, 80)]) ?? ""
    diffText = [staged.trim(), unstaged.trim()].filter(Boolean).join("\n")
  }

  const buf = Buffer.from(diffText, "utf8")
  const truncated = buf.byteLength > maxBytes
  const finalDiff = truncated
    ? `${buf.subarray(0, maxBytes).toString("utf8")}\n… [diff tronqué à ${Math.round(maxBytes / 1024)} Ko]`
    : diffText

  return {
    branch,
    changedFiles: changedFiles.slice(0, 150),
    diffText: finalDiff,
    isGitRepo: true,
    ok: true,
    truncated,
  }
}

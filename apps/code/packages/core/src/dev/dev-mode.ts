/**
 * Opérations du Mode Dev : synchronisation du dépôt upstream, inspection 3-voies des conflits,
 * résolution de fichiers et gestion/exécution des commandes développeur sauvegardées.
 */

import { execFile, spawn } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { gitExecutable } from "../util/git-executable.js"
import {
  applyResolutionStrategy,
  buildUpstreamConflictPrompt,
  DEFAULT_UPSTREAM_REPO,
  defaultSavedCommands,
  hasConflictMarkers,
  parseConflictHunks,
  type ConflictedFileDetail,
  type ConflictStrategy,
  type DevCommandRunResult,
  type DevUpstreamStatus,
  type SavedCommand,
  type UpstreamMetadata,
  type UpstreamSyncResult,
} from "./upstream-conflicts.js"

const execFileAsync = promisify(execFile)

interface GitExecResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

async function runGit(cwd: string, args: readonly string[]): Promise<GitExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync(gitExecutable(), [...args], {
      cwd,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
    })
    return { code: 0, stdout, stderr }
  } catch (error) {
    const err = error as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    return {
      code: typeof err.code === "number" ? err.code : 1,
      stdout: err.stdout ?? "",
      stderr: err.stderr ?? err.message ?? "Erreur Git inconnue",
    }
  }
}

async function resolveGitRoot(repoDir: string): Promise<string> {
  const rootRes = await runGit(repoDir, ["rev-parse", "--show-toplevel"])
  if (rootRes.code !== 0 || !rootRes.stdout.trim()) {
    throw new Error(`Le dossier « ${repoDir} » n’est pas un dépôt Git valide.`)
  }
  return path.resolve(rootRes.stdout.trim())
}

async function resolveSafePath(gitRoot: string, relativeOrSubPath: string): Promise<string> {
  const normalized = relativeOrSubPath.replaceAll("\\", "/").replace(/^\/+/, "")
  if (!normalized || normalized.includes("\0")) {
    throw new Error("Chemin de fichier invalide.")
  }
  const resolved = path.resolve(gitRoot, normalized)
  const rel = path.relative(gitRoot, resolved)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Chemin hors du dépôt Git refusé : ${relativeOrSubPath}`)
  }
  return resolved
}

async function readUpstreamMetadata(gitRoot: string, fallbackRepoDir: string): Promise<UpstreamMetadata | undefined> {
  const candidates = [
    path.join(fallbackRepoDir, "UPSTREAM.json"),
    path.join(gitRoot, "apps", "code", "UPSTREAM.json"),
    path.join(gitRoot, "UPSTREAM.json"),
  ]
  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8")
      const parsed = JSON.parse(raw) as Partial<UpstreamMetadata>
      if (typeof parsed.upstreamRepo === "string") {
        return {
          upstreamRepo: parsed.upstreamRepo,
          tag: typeof parsed.tag === "string" ? parsed.tag : "",
          commit: typeof parsed.commit === "string" ? parsed.commit : "",
          mapping: typeof parsed.mapping === "string" ? parsed.mapping : undefined,
          denylist: typeof parsed.denylist === "string" ? parsed.denylist : undefined,
        }
      }
    } catch {
      // Essayer le candidat suivant.
    }
  }
  return undefined
}

async function readGitStage(gitRoot: string, stage: 1 | 2 | 3, filePath: string): Promise<string> {
  const res = await runGit(gitRoot, ["show", `:${stage}:${filePath}`])
  return res.code === 0 ? res.stdout : ""
}

async function loadConflictedFileDetail(gitRoot: string, filePath: string): Promise<ConflictedFileDetail> {
  const normalized = filePath.replaceAll("\\", "/")
  const fullPath = await resolveSafePath(gitRoot, normalized)
  let merged = ""
  let binary = false
  try {
    const buf = await fs.readFile(fullPath)
    binary = buf.subarray(0, 4096).includes(0)
    merged = binary ? "" : buf.toString("utf8")
  } catch {
    merged = ""
  }

  const [base, ours, theirs] = binary
    ? ["", "", ""]
    : await Promise.all([
        readGitStage(gitRoot, 1, normalized),
        readGitStage(gitRoot, 2, normalized),
        readGitStage(gitRoot, 3, normalized),
      ])

  const hunks = binary ? [] : parseConflictHunks(merged)
  return {
    path: normalized,
    status: hasConflictMarkers(merged) || binary ? "conflicted" : "resolved",
    ours,
    theirs,
    base,
    merged,
    hunks,
    binary,
  }
}

/** Retourne l'état Dev Git/Upstream et les conflits détaillés 3-voies du dépôt. */
export async function getDevUpstreamStatus(
  repoDir: string,
  options?: { readonly remote?: string; readonly branch?: string },
): Promise<DevUpstreamStatus> {
  const gitRoot = await resolveGitRoot(repoDir)
  const metadata = await readUpstreamMetadata(gitRoot, repoDir)
  const upstreamRemote = options?.remote?.trim() || "upstream"
  const upstreamBranch = options?.branch?.trim() || "dev"

  const [branchRes, remoteUrlRes, statusRes, mergeHeadRes, unmergedRes] = await Promise.all([
    runGit(gitRoot, ["rev-parse", "--abbrev-ref", "HEAD"]),
    runGit(gitRoot, ["remote", "get-url", upstreamRemote]),
    runGit(gitRoot, ["status", "--porcelain=v1"]),
    runGit(gitRoot, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]),
    runGit(gitRoot, ["diff", "--name-only", "--diff-filter=U"]),
  ])

  const branch = branchRes.code === 0 ? branchRes.stdout.trim() : "HEAD"
  const upstreamRepo =
    remoteUrlRes.code === 0 && remoteUrlRes.stdout.trim()
      ? remoteUrlRes.stdout.trim()
      : (metadata?.upstreamRepo ?? DEFAULT_UPSTREAM_REPO)

  const conflictedPaths = unmergedRes.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  let ahead = 0
  let behind = 0
  const countRes = await runGit(gitRoot, [
    "rev-list",
    "--left-right",
    "--count",
    `HEAD...${upstreamRemote}/${upstreamBranch}`,
  ])
  if (countRes.code === 0) {
    const parts = countRes.stdout.trim().split(/\s+/)
    ahead = Number.parseInt(parts[0] ?? "0", 10) || 0
    behind = Number.parseInt(parts[1] ?? "0", 10) || 0
  }

  const conflicts = await Promise.all(conflictedPaths.map((p) => loadConflictedFileDetail(gitRoot, p)))

  return {
    repoDir: path.resolve(repoDir),
    gitRoot,
    branch,
    upstreamRemote,
    upstreamRepo,
    upstreamBranch,
    upstreamTag: metadata?.tag || undefined,
    upstreamCommit: metadata?.commit || undefined,
    mergeInProgress: mergeHeadRes.code === 0,
    dirty: statusRes.stdout.trim().length > 0,
    ahead,
    behind,
    conflicts,
  }
}

/**
 * Exécute `git fetch upstream` puis `git merge` (ou prévisualisation `dryRun`)
 * et retourne l'état détaillé ainsi que le prompt IA en cas de conflits.
 */
export async function pullUpstream(
  repoDir: string,
  options?: {
    readonly remoteName?: string
    readonly remoteUrl?: string
    readonly branch?: string
    readonly dryRun?: boolean
    readonly savedCommands?: readonly SavedCommand[]
  },
): Promise<UpstreamSyncResult> {
  const gitRoot = await resolveGitRoot(repoDir)
  const metadata = await readUpstreamMetadata(gitRoot, repoDir)
  const remoteName = options?.remoteName?.trim() || "upstream"
  const upstreamBranch = options?.branch?.trim() || "dev"
  const desiredUrl = options?.remoteUrl?.trim() || metadata?.upstreamRepo || DEFAULT_UPSTREAM_REPO

  const existingRemote = await runGit(gitRoot, ["remote", "get-url", remoteName])
  if (existingRemote.code !== 0) {
    const added = await runGit(gitRoot, ["remote", "add", remoteName, desiredUrl])
    if (added.code !== 0) {
      throw new Error(`Impossible d’ajouter le remote « ${remoteName} » (${desiredUrl}) : ${added.stderr.trim()}`)
    }
  } else if (options?.remoteUrl?.trim() && existingRemote.stdout.trim() !== options.remoteUrl.trim()) {
    const updated = await runGit(gitRoot, ["remote", "set-url", remoteName, options.remoteUrl.trim()])
    if (updated.code !== 0) {
      throw new Error(`Impossible de mettre à jour le remote « ${remoteName} » : ${updated.stderr.trim()}`)
    }
  }

  const fetchRes = await runGit(gitRoot, ["fetch", remoteName, upstreamBranch])
  if (fetchRes.code !== 0) {
    throw new Error(
      `Échec du fetch depuis ${remoteName}/${upstreamBranch} : ${fetchRes.stderr.trim() || fetchRes.stdout.trim()}`,
    )
  }

  if (options?.dryRun) {
    const state = await getDevUpstreamStatus(repoDir, { remote: remoteName, branch: upstreamBranch })
    const summary =
      state.behind > 0
        ? `Prévisualisation : ${state.behind} commit(s) en attente depuis ${remoteName}/${upstreamBranch}.`
        : `La branche ${state.branch} est déjà à jour par rapport à ${remoteName}/${upstreamBranch}.`
    return {
      ok: true,
      status: "dry-run",
      summary,
      state,
      prompt: buildUpstreamConflictPrompt({
        repoDir: state.repoDir,
        branch: state.branch,
        upstreamRepo: state.upstreamRepo,
        targetRef: `${remoteName}/${upstreamBranch}`,
        upstreamTag: state.upstreamTag,
        conflicts: state.conflicts,
        savedCommands: options?.savedCommands,
      }),
    }
  }

  const currentStatus = await getDevUpstreamStatus(repoDir, { remote: remoteName, branch: upstreamBranch })
  if (currentStatus.mergeInProgress) {
    throw new Error("Une fusion Git est déjà en cours. Résolvez les conflits existants ou annulez la fusion.")
  }

  const mergeArgs = ["merge", "--no-commit", "--no-ff", `${remoteName}/${upstreamBranch}`]
  const authorCheck = await runGit(gitRoot, ["config", "--get", "user.email"])
  const mergePrefix =
    authorCheck.code === 0 && authorCheck.stdout.trim()
      ? []
      : ["-c", "user.name=mAI Code Dev", "-c", "user.email=dev@mdevslabs.com"]
  const mergeRes = await runGit(gitRoot, [...mergePrefix, ...mergeArgs])
  const nextState = await getDevUpstreamStatus(repoDir, { remote: remoteName, branch: upstreamBranch })
  const prompt = buildUpstreamConflictPrompt({
    repoDir: nextState.repoDir,
    branch: nextState.branch,
    upstreamRepo: nextState.upstreamRepo,
    targetRef: `${remoteName}/${upstreamBranch}`,
    upstreamTag: nextState.upstreamTag,
    conflicts: nextState.conflicts,
    savedCommands: options?.savedCommands,
  })

  if (mergeRes.code === 0 && nextState.conflicts.length === 0) {
    const clean = !nextState.dirty && nextState.behind === 0
    return {
      ok: true,
      status: clean ? "clean" : "merged",
      summary: clean
        ? `Déjà à jour avec ${remoteName}/${upstreamBranch}.`
        : `Fusion depuis ${remoteName}/${upstreamBranch} préparée sans conflit.`,
      state: nextState,
      prompt,
    }
  }

  if (nextState.conflicts.length > 0) {
    return {
      ok: true,
      status: "conflicted",
      summary: `${nextState.conflicts.length} fichier(s) en conflit lors du pull depuis ${remoteName}/${upstreamBranch}.`,
      state: nextState,
      prompt,
    }
  }

  throw new Error(
    `Impossible d’exécuter la fusion ${remoteName}/${upstreamBranch} : ${mergeRes.stderr.trim() || mergeRes.stdout.trim()}`,
  )
}

/** Applique une résolution de conflit (`ours`, `theirs`, `custom`) sur un fichier et l'indexe dans Git. */
export async function resolveUpstreamConflict(
  repoDir: string,
  input: {
    readonly filePath: string
    readonly strategy: ConflictStrategy
    readonly content?: string
    readonly stage?: boolean
    readonly remote?: string
    readonly branch?: string
  },
): Promise<DevUpstreamStatus> {
  const gitRoot = await resolveGitRoot(repoDir)
  const fullPath = await resolveSafePath(gitRoot, input.filePath)
  const detail = await loadConflictedFileDetail(gitRoot, input.filePath)

  const resolved = applyResolutionStrategy({
    strategy: input.strategy,
    ours: detail.ours,
    theirs: detail.theirs,
    merged: detail.merged,
    customContent: input.content,
  })

  if (hasConflictMarkers(resolved)) {
    throw new Error(`Le fichier « ${input.filePath} » contient encore des marqueurs de conflit Git.`)
  }

  await fs.mkdir(path.dirname(fullPath), { recursive: true })
  await fs.writeFile(fullPath, resolved, "utf8")

  if (input.stage !== false) {
    const addRes = await runGit(gitRoot, ["add", "--", detail.path])
    if (addRes.code !== 0) {
      throw new Error(`Échec de git add pour ${detail.path} : ${addRes.stderr.trim()}`)
    }
  }

  return getDevUpstreamStatus(repoDir, { remote: input.remote, branch: input.branch })
}

/** Annule une fusion upstream en cours (`git merge --abort`). */
export async function abortUpstreamMerge(
  repoDir: string,
  options?: { readonly remote?: string; readonly branch?: string },
): Promise<DevUpstreamStatus> {
  const gitRoot = await resolveGitRoot(repoDir)
  const current = await getDevUpstreamStatus(repoDir, options)
  if (!current.mergeInProgress) {
    return current
  }
  const abortRes = await runGit(gitRoot, ["merge", "--abort"])
  if (abortRes.code !== 0) {
    throw new Error(`Échec de git merge --abort : ${abortRes.stderr.trim() || abortRes.stdout.trim()}`)
  }
  return getDevUpstreamStatus(repoDir, options)
}

export async function readSavedCommands(storeFile: string, fallbackRepoDir: string): Promise<SavedCommand[]> {
  try {
    const raw = await fs.readFile(storeFile, "utf8")
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return defaultSavedCommands(fallbackRepoDir)
    return parsed.filter(
      (item): item is SavedCommand =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedCommand).id === "string" &&
        typeof (item as SavedCommand).label === "string" &&
        typeof (item as SavedCommand).command === "string",
    )
  } catch {
    return defaultSavedCommands(fallbackRepoDir)
  }
}

export async function upsertSavedCommand(
  storeFile: string,
  fallbackRepoDir: string,
  input: {
    readonly id?: string
    readonly label: string
    readonly command: string
    readonly cwd?: string
    readonly pinned?: boolean
  },
): Promise<SavedCommand[]> {
  const label = input.label.trim()
  const command = input.command.trim()
  if (!label || !command) {
    throw new Error("Le libellé et la commande sont obligatoires.")
  }
  const list = await readSavedCommands(storeFile, fallbackRepoDir)
  const now = new Date().toISOString()
  const id = input.id?.trim() || `cmd_${crypto.randomUUID().slice(0, 8)}`
  const existingIndex = list.findIndex((item) => item.id === id)
  const entry: SavedCommand = {
    id,
    label,
    command,
    cwd: input.cwd?.trim() || undefined,
    pinned: input.pinned ?? (existingIndex >= 0 ? list[existingIndex]!.pinned : false),
    updatedAt: now,
  }
  const next =
    existingIndex >= 0 ? list.map((item, idx) => (idx === existingIndex ? entry : item)) : [entry, ...list]
  await fs.mkdir(path.dirname(storeFile), { recursive: true })
  await fs.writeFile(storeFile, JSON.stringify(next, null, 2), "utf8")
  return next
}

export async function removeSavedCommand(
  storeFile: string,
  fallbackRepoDir: string,
  id: string,
): Promise<SavedCommand[]> {
  const list = await readSavedCommands(storeFile, fallbackRepoDir)
  const next = list.filter((item) => item.id !== id)
  await fs.mkdir(path.dirname(storeFile), { recursive: true })
  await fs.writeFile(storeFile, JSON.stringify(next, null, 2), "utf8")
  return next
}

/** Exécute une commande développeur sauvegardée dans le répertoire cible avec délai borné. */
export async function executeSavedCommand(input: {
  readonly id?: string
  readonly command: string
  readonly cwd: string
  readonly timeoutMs?: number
}): Promise<DevCommandRunResult> {
  const started = Date.now()
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? 60_000, 1_000), 180_000)
  const shell = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "/bin/sh"
  const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", input.command] : ["-c", input.command]

  return new Promise<DevCommandRunResult>((resolve, reject) => {
    let stdout = ""
    let stderr = ""
    let timedOut = false
    const maxBytes = 256 * 1024

    const child = spawn(shell, shellArgs, {
      cwd: input.cwd,
      env: { ...process.env, CI: process.env.CI ?? "1" },
      stdio: ["ignore", "pipe", "pipe"],
    })

    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill("SIGTERM")
      } catch {
        // Ignorer si déjà terminé.
      }
    }, timeoutMs)

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < maxBytes) stdout += chunk.toString("utf8").slice(0, maxBytes - stdout.length)
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < maxBytes) stderr += chunk.toString("utf8").slice(0, maxBytes - stderr.length)
    })

    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })

    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({
        id: input.id,
        command: input.command,
        cwd: input.cwd,
        exitCode: typeof code === "number" ? code : 1,
        stdout,
        stderr,
        durationMs: Date.now() - started,
        timedOut,
      })
    })
  })
}

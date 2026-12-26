import fs from "node:fs"
import path from "node:path"

/**
 * Confinement strict des fichiers côté appareil local (SEC-3, CLI-D28, CLI-D29, CLI-D30).
 *
 * Placé dans `@mdevs/mai-util` pour rester partageable entre `@mdevs/cli`,
 * `@mdevs/mai-server` et `@mdevs/mai-core` sans faire dépendre le CLI de Core.
 * Canonicalise chaque chemin via `realpathSync`, bloque les dossiers sensibles
 * multi-OS, masque les entrées `.gitignore`/cachées en navigation distante et
 * interdit toute lecture du contenu des fichiers `.env` (noms de variables seuls).
 */

const BLOCKED_PATTERNS: readonly RegExp[] = [
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.gnupg(\/|$)/i,
  /(^|\/)\.aws(\/|$)/i,
  /(^|\/)\.kube(\/|$)/i,
  /(^|\/)\.config\/(google-chrome|chromium|bravesoftware|microsoft-edge)(\/|$)/i,
  /(^|\/)\.mozilla\/firefox(\/|$)/i,
  /(^|\/)application support\/(google\/chrome|firefox\/profiles|bravesoftware|microsoft edge|1password|bitwarden)(\/|$)/i,
  /(^|\/)library\/(safari|keychains)(\/|$)/i,
  /(^|\/)appdata\/(local|roaming)\/(google\/chrome\/user data|mozilla\/firefox\/profiles|bravesoftware|microsoft\/edge\/user data|microsoft\/credentials|microsoft\/vault|microsoft\/protect)(\/|$)/i,
  /(^|\/)\.local\/share\/(keyrings|mai)(\/|$)/i,
  /^\/(etc\/shadow|etc\/gshadow|proc|sys)(\/|$)/i,
]

const BLOCKED_BASENAMES = new Set([
  ".npmrc",
  ".netrc",
  ".pypirc",
  ".git-credentials",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  "device-key.json",
  "session.json",
])

const BLOCKED_EXTENSIONS = [".pem", ".key", ".p12", ".pfx", ".kdbx", ".jks", ".keystore"] as const
const ENV_TEMPLATE_ALLOW = new Set([".env.example", ".env.sample", ".env.template", ".env.dist"])

function toPosix(raw: string): string {
  return raw.replaceAll("\\", "/").replaceAll(/\/+/g, "/")
}

export function canonicalizePath(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  try {
    return fs.realpathSync(resolved)
  } catch {
    const parent = path.dirname(resolved)
    if (parent === resolved) return resolved
    return path.join(canonicalizePath(parent), path.basename(resolved))
  }
}

export function isBlockedSensitiveLocalPath(targetPath: string): boolean {
  const norm = toPosix(targetPath.trim())
  if (!norm || norm.includes("\0")) return true
  if (BLOCKED_PATTERNS.some((p) => p.test(norm))) return true
  const base = path.posix.basename(norm).toLowerCase()
  if (BLOCKED_BASENAMES.has(base)) return true
  return BLOCKED_EXTENSIONS.some((ext) => base.endsWith(ext))
}

export function isLocalSecretEnvFile(targetPath: string): boolean {
  const base = path.posix.basename(toPosix(targetPath)).toLowerCase()
  if (!base || ENV_TEMPLATE_ALLOW.has(base)) return false
  return base === ".env" || base.startsWith(".env.") || /\.secrets?(\.|$)/i.test(base)
}

export function extractLocalEnvVarNames(content: string): string[] {
  const out = new Set<string>()
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(stripped)
    if (match?.[1]) out.add(match[1])
  }
  return [...out].sort()
}

export function assertLocalPathConfined(input: {
  readonly targetPath: string
  readonly approvedRoots: readonly string[]
  readonly isRemote?: boolean
  readonly explicitLocalFile?: boolean
}): { readonly ok: true; readonly canonicalPath: string } | { readonly ok: false; readonly reason: string } {
  if (!input.targetPath || input.targetPath.includes("\0")) {
    return { ok: false, reason: "Chemin invalide." }
  }
  const canonicalPath = canonicalizePath(input.targetPath)
  if (isBlockedSensitiveLocalPath(canonicalPath)) {
    return { ok: false, reason: "Accès refusé : dossier ou fichier sensible interdit (CLI-D28)." }
  }
  if (input.isRemote) {
    let matchedRoot: string | undefined
    for (const root of input.approvedRoots) {
      const canonicalRoot = canonicalizePath(root)
      if (isBlockedSensitiveLocalPath(canonicalRoot)) continue
      const rel = path.relative(canonicalRoot, canonicalPath)
      if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
        matchedRoot = canonicalRoot
        break
      }
    }
    if (!matchedRoot) {
      return { ok: false, reason: "Accès distant refusé : chemin hors des racines autorisées (SEC-3)." }
    }
    const relFromRoot = toPosix(path.relative(matchedRoot, canonicalPath))
    if (
      relFromRoot
        .split("/")
        .filter(Boolean)
        .some((seg) => seg.startsWith("."))
    ) {
      return { ok: false, reason: "Fichiers et dossiers cachés masqués en accès distant (CLI-D29)." }
    }
  }
  return { ok: true, canonicalPath }
}

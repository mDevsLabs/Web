import { createHash, randomBytes } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * Politique centrale de confiance des espaces de travail et de filtrage des
 * documents de configuration par origine et capacité (SEC-01).
 *
 * Règles impératives :
 * 1. Chaque document de configuration porte une origine typée déterminée une
 *    seule fois au chargement par `realpath` (jamais lexicalement).
 * 2. Tout document sans chemin et sans preuve d'origine système/intégration est
 *    traité comme `"unknown"` (origine la plus restrictive).
 * 3. Tout fichier situé dans un répertoire ancêtre hors du workspace trusté
 *    reste `"project_untrusted"`.
 * 4. Toute exécution distante (`MAI_REMOTE_RUN=1` ou `workspaceID` défini)
 *    désactive définitivement la confiance projet.
 * 5. Toute capacité sensible d'un projet trusté (exécution, réseau, skill URL,
 *    référence git, formatter, identity) exige une approbation explicite liée
 *    au hash SHA-256 du contenu et expirant par défaut après 90 jours.
 * 6. Tout consommateur passe par `estAutorise` / `filterEntriesForCapability` :
 *    aucune réimplémentation ad hoc des tests d'origine.
 */

export type ConfigOrigin =
  "system" | "integration" | "global" | "explicit" | "project_trusted" | "project_untrusted" | "env_content" | "unknown"

export type ConfigCapability =
  | "execute"
  | "network"
  | "host_read"
  | "sovereign_override"
  | "policy_override"
  | "agent_permissions"
  | "flags"
  | "commands"
  | "skills"
  | "references"
  | "settings_sensitive"
  | "settings_safe"

export interface ConfigOriginRoots {
  readonly globalDir?: string
  readonly globalHome?: string
  readonly systemDir?: string
  readonly workspaceDir?: string
  readonly globalDataDir?: string
  readonly isRemoteRun?: boolean
  readonly workspaceID?: string
}

export interface EntryLike {
  readonly type: "document" | "directory"
  readonly path?: string
  readonly integrationID?: unknown
}

export interface CapabilityApprovalRecord {
  readonly workspace: string
  readonly capability: ConfigCapability
  readonly source: string
  readonly contentHash: string
  readonly approvedAt: string
  readonly expiresAt: string
}

interface TrustStorePayload {
  readonly workspaces: string[]
  readonly approvals: CapabilityApprovalRecord[]
}

/** Durée de validité par défaut d'une approbation de capacité (Q6 : 90 jours). */
export const WORKSPACE_TRUST_TTL_MS = 90 * 24 * 60 * 60 * 1000
export const WORKSPACE_TRUST_TTL_DAYS = 90

/**
 * Matrice centrale origine × capacité (fail-closed : toute combinaison absente
 * est refusée). Les capacités `"sovereign_override"` et `"policy_override"`
 * restent réservées exclusivement à `"system"`.
 */
const ORIGIN_CAPABILITY_MATRIX: Readonly<Record<ConfigOrigin, Readonly<Record<ConfigCapability, boolean>>>> = {
  system: {
    execute: true,
    network: true,
    host_read: true,
    sovereign_override: true,
    policy_override: true,
    agent_permissions: true,
    flags: true,
    commands: true,
    skills: true,
    references: true,
    settings_sensitive: true,
    settings_safe: true,
  },
  global: {
    execute: true,
    network: true,
    host_read: true,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: true,
    flags: true,
    commands: true,
    skills: true,
    references: true,
    settings_sensitive: true,
    settings_safe: true,
  },
  explicit: {
    execute: true,
    network: true,
    host_read: true,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: true,
    flags: true,
    commands: true,
    skills: true,
    references: true,
    settings_sensitive: true,
    settings_safe: true,
  },
  integration: {
    execute: false,
    network: true,
    host_read: false,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: false,
    flags: false,
    commands: false,
    skills: false,
    references: false,
    settings_sensitive: false,
    settings_safe: true,
  },
  project_trusted: {
    execute: true,
    network: true,
    host_read: false,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: false,
    flags: false,
    commands: true,
    skills: true,
    references: true,
    settings_sensitive: false,
    settings_safe: true,
  },
  project_untrusted: {
    execute: false,
    network: false,
    host_read: false,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: false,
    flags: false,
    commands: true,
    skills: true,
    references: true,
    settings_sensitive: false,
    settings_safe: true,
  },
  env_content: {
    execute: false,
    network: false,
    host_read: false,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: false,
    flags: false,
    commands: false,
    skills: false,
    references: false,
    settings_sensitive: false,
    settings_safe: true,
  },
  unknown: {
    execute: false,
    network: false,
    host_read: false,
    sovereign_override: false,
    policy_override: false,
    agent_permissions: false,
    flags: false,
    commands: false,
    skills: false,
    references: false,
    settings_sensitive: false,
    settings_safe: true,
  },
}

const stampedOrigins = new WeakMap<object, ConfigOrigin>()

/** Attache l'origine calculée au chargement sur une entrée de configuration. */
export function stampConfigOrigin<T extends object>(entry: T, origin: ConfigOrigin): T {
  stampedOrigins.set(entry, origin)
  return entry
}

/** Lit l'origine précédemment attachée à une entrée de configuration. */
export function getStampedConfigOrigin(entry: object): ConfigOrigin | undefined {
  return stampedOrigins.get(entry)
}

/**
 * Indique si le contexte courant correspond à une exécution distante (un run
 * distant ne fait jamais confiance à une config projet locale).
 */
export function isRemoteExecution(options?: {
  readonly isRemoteRun?: boolean
  readonly workspaceID?: string | undefined
}): boolean {
  if (options?.isRemoteRun === true) return true
  if (options?.workspaceID !== undefined && options.workspaceID.length > 0) return true
  return process.env.MAI_REMOTE_RUN === "1"
}

/**
 * Résout `realpath` sur le plus long préfixe existant afin qu'un lien
 * symbolique (existant ou parent) ne puisse jamais tromper une classification
 * de répertoire ou une vérification de confinement.
 */
export function canonicalizeWithLongestPrefix(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  const suffix: string[] = []
  let current = resolved
  while (true) {
    try {
      const real = fs.realpathSync(current)
      return suffix.length === 0 ? real : path.join(real, ...suffix.toReversed())
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return resolved
      suffix.push(path.basename(current))
      current = parent
    }
  }
}

/** Retourne vrai si `candidate` est égal à ou contenu dans `root` après realpath. */
export function isCanonicalPathWithin(root: string, candidate: string): boolean {
  const canonicalRoot = canonicalizeWithLongestPrefix(root)
  const canonicalCandidate = canonicalizeWithLongestPrefix(candidate)
  if (canonicalCandidate === canonicalRoot) return true
  const prefix = canonicalRoot.endsWith(path.sep) ? canonicalRoot : `${canonicalRoot}${path.sep}`
  return canonicalCandidate.startsWith(prefix)
}

/** Vérifie si une entrée de configuration appartient au périmètre projet (realpath). */
export function isProjectScopedConfigPath(
  configPath: string,
  roots: {
    readonly globalDir?: string
    readonly globalHome?: string
    readonly systemDir?: string
  },
): boolean {
  const canonical = canonicalizeWithLongestPrefix(configPath)
  const trustedDirs = [
    roots.systemDir,
    roots.globalDir,
    roots.globalHome ? path.join(roots.globalHome, ".claude") : undefined,
    roots.globalHome ? path.join(roots.globalHome, ".agents") : undefined,
  ].filter((d): d is string => Boolean(d))

  for (const dir of trustedDirs) {
    if (isCanonicalPathWithin(dir, canonical)) return false
  }
  return true
}

/**
 * Classe un chemin de configuration en origine typée via `realpath`.
 * Les répertoires ancêtres situés hors du `workspaceDir` sont toujours
 * classés `"project_untrusted"`, même lorsque le workspace est trusté.
 */
export function classifyConfigPathOrigin(configPath: string, roots: ConfigOriginRoots): ConfigOrigin {
  const canonical = canonicalizeWithLongestPrefix(configPath)
  if (roots.systemDir && isCanonicalPathWithin(roots.systemDir, canonical)) return "system"
  if (roots.globalDir && isCanonicalPathWithin(roots.globalDir, canonical)) return "global"
  if (roots.globalHome) {
    if (isCanonicalPathWithin(path.join(roots.globalHome, ".claude"), canonical)) return "global"
    if (isCanonicalPathWithin(path.join(roots.globalHome, ".agents"), canonical)) return "global"
  }

  const remote = isRemoteExecution(roots)
  if (remote) return "project_untrusted"

  if (roots.workspaceDir && isCanonicalPathWithin(roots.workspaceDir, canonical)) {
    if (
      roots.globalDataDir &&
      isWorkspaceExplicitlyTrusted(roots.workspaceDir, roots.globalDataDir, {
        isRemoteRun: remote,
        workspaceID: roots.workspaceID,
      })
    ) {
      return "project_trusted"
    }
  }

  return "project_untrusted"
}

/**
 * Résout l'origine d'une entrée de configuration.
 * - Si l'entrée a été tamponnée au chargement par `Config.load`, son origine
 *   est réévaluée seulement en baisse si le contexte courant est distant.
 * - Si c'est un document d'intégration (`integrationID` présent), retourne `"integration"`.
 * - Si l'entrée n'a ni tampon ni chemin, retourne `"unknown"` (fail-closed).
 */
export function resolveEntryOrigin(entry: EntryLike, roots: ConfigOriginRoots = {}): ConfigOrigin {
  const remote = isRemoteExecution(roots)
  const stamped = getStampedConfigOrigin(entry)
  if (stamped !== undefined) {
    if (stamped === "project_trusted" && remote) return "project_untrusted"
    return stamped
  }
  if (typeof entry.integrationID === "string" && entry.integrationID.length > 0) {
    return "integration"
  }
  if (entry.path === undefined) {
    return "unknown"
  }
  return classifyConfigPathOrigin(entry.path, roots)
}

/** API centrale unique : autorise-t-on `capacite` pour une `origine` donnée ? */
export function estAutorise(origine: ConfigOrigin, capacite: ConfigCapability): boolean {
  const row = ORIGIN_CAPABILITY_MATRIX[origine]
  if (!row) return false
  return row[capacite] === true
}

export const isAuthorized = estAutorise

/** Vrai si l'origine correspond à un document de projet (trusté ou non), env ou inconnu. */
export function isUntrustedOrProjectOrigin(origin: ConfigOrigin): boolean {
  return (
    origin === "project_trusted" || origin === "project_untrusted" || origin === "env_content" || origin === "unknown"
  )
}

/** Vrai si l'origine peut modifier des comportements privilégiés hors souveraineté `mai`. */
export function isTrustedUserOrSystemOrigin(origin: ConfigOrigin): boolean {
  return origin === "system" || origin === "global" || origin === "explicit"
}

/** Filtre centralisé d'entrées de configuration par capacité. */
export function filterEntriesForCapability<T extends EntryLike>(
  entries: readonly T[],
  capability: ConfigCapability,
  roots: ConfigOriginRoots = {},
): {
  readonly allowed: T[]
  readonly denied: Array<{ readonly entry: T; readonly origin: ConfigOrigin }>
} {
  const allowed: T[] = []
  const denied: Array<{ readonly entry: T; readonly origin: ConfigOrigin }> = []
  for (const entry of entries) {
    const origin = resolveEntryOrigin(entry, roots)
    if (estAutorise(origin, capability)) {
      allowed.push(entry)
    } else {
      denied.push({ entry, origin })
    }
  }
  return { allowed, denied }
}

/** Libellé français d'origine pour l'UI, l'aide CLI et les journaux d'approbation. */
export function formatOriginBadge(origin: ConfigOrigin): string {
  switch (origin) {
    case "system":
      return "système"
    case "integration":
      return "intégration"
    case "global":
      return "global"
    case "explicit":
      return "explicite"
    case "project_trusted":
      return "projet"
    case "project_untrusted":
      return "projet (non approuvé)"
    case "env_content":
      return "contenu d'environnement"
    case "unknown":
      return "origine inconnue"
  }
}

/** Calcul déterministe d'une empreinte SHA-256 pour le contenu approuvé. */
export function computeConfigContentHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex")
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return String(value)
  if (typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`
}

/** Construit le message de demande d'approbation en français (capacité, source, hash, expiration). */
export function buildApprovalPrompt(input: {
  readonly capability: ConfigCapability
  readonly source: string
  readonly contentHash: string
  readonly ttlDays?: number
}): string {
  const ttlDays = input.ttlDays ?? WORKSPACE_TRUST_TTL_DAYS
  const label = capabilityLabelFr(input.capability)
  return [
    `Approbation requise pour la capacité « ${label} » (${input.capability}).`,
    `Source exacte : ${input.source}`,
    `Empreinte SHA-256 du contenu : ${input.contentHash}`,
    `Validité maximale : ${ttlDays} jours (revalidation exigée si le contenu change).`,
  ].join("\n")
}

function capabilityLabelFr(capability: ConfigCapability): string {
  switch (capability) {
    case "execute":
      return "exécution locale"
    case "network":
      return "réseau sortant"
    case "host_read":
      return "lecture de fichiers hôte"
    case "sovereign_override":
      return "surcharge du fournisseur souverain mAI"
    case "policy_override":
      return "surcharge de politique de sécurité"
    case "agent_permissions":
      return "permissions et agents"
    case "flags":
      return "drapeaux expérimentaux"
    case "commands":
      return "commandes personnalisées"
    case "skills":
      return "compétences (skills)"
    case "references":
      return "références externes"
    case "settings_sensitive":
      return "réglages sensibles"
    case "settings_safe":
      return "réglages généraux"
  }
}

function trustStorePath(globalDataDir: string): string {
  return path.join(globalDataDir, "trusted-workspaces.json")
}

function readTrustStore(globalDataDir: string): TrustStorePayload {
  try {
    const file = trustStorePath(globalDataDir)
    const stat = fs.lstatSync(file)
    if (stat.isSymbolicLink() || !stat.isFile()) return { workspaces: [], approvals: [] }
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
      workspaces?: unknown
      approvals?: unknown
    }
    const workspaces = Array.isArray(parsed.workspaces)
      ? parsed.workspaces.filter((item): item is string => typeof item === "string" && item.length > 0)
      : []
    const approvals = Array.isArray(parsed.approvals) ? parsed.approvals.filter(isValidApprovalRecord) : []
    return { workspaces, approvals }
  } catch {
    return { workspaces: [], approvals: [] }
  }
}

function isValidApprovalRecord(value: unknown): value is CapabilityApprovalRecord {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.workspace === "string" &&
    record.workspace.length > 0 &&
    typeof record.capability === "string" &&
    record.capability in ORIGIN_CAPABILITY_MATRIX.system &&
    typeof record.source === "string" &&
    record.source.length > 0 &&
    typeof record.contentHash === "string" &&
    /^[0-9a-f]{64}$/i.test(record.contentHash) &&
    typeof record.approvedAt === "string" &&
    typeof record.expiresAt === "string" &&
    Number.isFinite(Date.parse(record.expiresAt))
  )
}

function writeTrustStore(globalDataDir: string, payload: TrustStorePayload): void {
  const file = trustStorePath(globalDataDir)
  const dir = path.dirname(file)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { mode: 0o700, recursive: true })
  }
  const tmpFile = path.join(dir, `.trusted-workspaces.${process.pid}.${randomBytes(8).toString("hex")}.tmp`)
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0)
  const fd = fs.openSync(tmpFile, flags, 0o600)
  try {
    fs.fchmodSync(fd, 0o600)
    fs.writeFileSync(fd, JSON.stringify(payload, null, 2), "utf8")
  } finally {
    fs.closeSync(fd)
  }
  try {
    const existing = fs.lstatSync(file)
    if (existing.isSymbolicLink()) {
      fs.rmSync(tmpFile, { force: true })
      throw new Error("Refus d'écrire trusted-workspaces.json à travers un lien symbolique.")
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      fs.rmSync(tmpFile, { force: true })
      throw error
    }
  }
  fs.renameSync(tmpFile, file)
}

export function listTrustedWorkspaces(globalDataDir: string): string[] {
  return readTrustStore(globalDataDir).workspaces
}

export function listWorkspaceApprovals(globalDataDir: string, workspaceDir?: string): CapabilityApprovalRecord[] {
  const store = readTrustStore(globalDataDir)
  if (!workspaceDir) return store.approvals
  const canonical = canonicalizeWithLongestPrefix(workspaceDir)
  return store.approvals.filter((entry) => canonicalizeWithLongestPrefix(entry.workspace) === canonical)
}

export function isWorkspaceExplicitlyTrusted(
  workspaceDir: string,
  globalDataDir: string,
  options?: { readonly isRemoteRun?: boolean; readonly workspaceID?: string },
): boolean {
  if (isRemoteExecution(options)) return false
  const canonical = canonicalizeWithLongestPrefix(workspaceDir)
  const store = readTrustStore(globalDataDir)
  return store.workspaces.some((entry) => canonicalizeWithLongestPrefix(entry) === canonical)
}

export function trustWorkspaceExplicitly(workspaceDir: string, globalDataDir: string): void {
  const canonical = canonicalizeWithLongestPrefix(workspaceDir)
  const store = readTrustStore(globalDataDir)
  const existing = new Set(store.workspaces.map(canonicalizeWithLongestPrefix))
  existing.add(canonical)
  writeTrustStore(globalDataDir, {
    workspaces: [...existing].sort(),
    approvals: store.approvals,
  })
}

export function revokeWorkspaceTrust(workspaceDir: string, globalDataDir: string): void {
  const canonical = canonicalizeWithLongestPrefix(workspaceDir)
  const store = readTrustStore(globalDataDir)
  writeTrustStore(globalDataDir, {
    workspaces: store.workspaces.filter((entry) => canonicalizeWithLongestPrefix(entry) !== canonical),
    approvals: store.approvals.filter((entry) => canonicalizeWithLongestPrefix(entry.workspace) !== canonical),
  })
}

export function isCapabilityApproved(input: {
  readonly workspaceDir: string
  readonly globalDataDir: string
  readonly capability: ConfigCapability
  readonly source: string
  readonly contentHash: string
  readonly isRemoteRun?: boolean
  readonly workspaceID?: string
  readonly now?: number
}): boolean {
  if (isRemoteExecution(input)) return false
  const now = input.now ?? Date.now()
  const canonical = canonicalizeWithLongestPrefix(input.workspaceDir)
  const store = readTrustStore(input.globalDataDir)
  return store.approvals.some((record) => {
    if (canonicalizeWithLongestPrefix(record.workspace) !== canonical) return false
    if (record.capability !== input.capability) return false
    if (record.source !== input.source) return false
    if (record.contentHash !== input.contentHash) return false
    const expiresAt = Date.parse(record.expiresAt)
    return Number.isFinite(expiresAt) && now < expiresAt
  })
}

export function grantCapabilityApproval(input: {
  readonly workspaceDir: string
  readonly globalDataDir: string
  readonly capability: ConfigCapability
  readonly source: string
  readonly contentHash: string
  readonly ttlMs?: number
  readonly now?: number
}): CapabilityApprovalRecord {
  const now = input.now ?? Date.now()
  const ttlMs = Math.min(WORKSPACE_TRUST_TTL_MS, Math.max(1_000, input.ttlMs ?? WORKSPACE_TRUST_TTL_MS))
  const canonical = canonicalizeWithLongestPrefix(input.workspaceDir)
  const store = readTrustStore(input.globalDataDir)
  const nextRecord: CapabilityApprovalRecord = {
    workspace: canonical,
    capability: input.capability,
    source: input.source,
    contentHash: input.contentHash,
    approvedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
  }
  const filtered = store.approvals.filter(
    (record) =>
      !(
        canonicalizeWithLongestPrefix(record.workspace) === canonical &&
        record.capability === input.capability &&
        record.source === input.source
      ),
  )
  const workspaces = new Set(store.workspaces.map(canonicalizeWithLongestPrefix))
  workspaces.add(canonical)
  writeTrustStore(input.globalDataDir, {
    workspaces: [...workspaces].sort(),
    approvals: [...filtered, nextRecord],
  })
  return nextRecord
}

export function revokeCapabilityApproval(input: {
  readonly workspaceDir: string
  readonly globalDataDir: string
  readonly capability: ConfigCapability
  readonly source: string
}): void {
  const canonical = canonicalizeWithLongestPrefix(input.workspaceDir)
  const store = readTrustStore(input.globalDataDir)
  writeTrustStore(input.globalDataDir, {
    workspaces: store.workspaces,
    approvals: store.approvals.filter(
      (record) =>
        !(
          canonicalizeWithLongestPrefix(record.workspace) === canonical &&
          record.capability === input.capability &&
          record.source === input.source
        ),
    ),
  })
}

/** Variables d'environnement non sensibles autorisées dans `{env:}` côté projet (SEC-05). */
export const PROJECT_SAFE_ENV_ALLOWLIST: ReadonlySet<string> = new Set([
  "PWD",
  "LANG",
  "LC_ALL",
  "TERM",
  "NO_COLOR",
  "CI",
  "NODE_ENV",
  "TZ",
])

/** Chemins sensibles jamais lisibles par `{file:}` en configuration projet (SEC-05). */
export function isSensitiveConfigFileTarget(resolvedTarget: string, homeDir = os.homedir()): boolean {
  const canonical = canonicalizeWithLongestPrefix(resolvedTarget)
  const normalized = canonical.replaceAll("\\", "/").toLowerCase()
  const base = path.basename(normalized)
  if (
    base === ".env" ||
    base.startsWith(".env.") ||
    base === "id_rsa" ||
    base === "id_ed25519" ||
    base === "id_ecdsa" ||
    base === "id_dsa" ||
    base.endsWith(".pem") ||
    base.endsWith(".key") ||
    base.endsWith(".p12") ||
    base.endsWith(".pfx") ||
    base === "credentials.json" ||
    base === "session.json" ||
    base === "trusted-workspaces.json" ||
    base === "auth.json"
  ) {
    return true
  }
  const homeNormalized = canonicalizeWithLongestPrefix(homeDir).replaceAll("\\", "/").toLowerCase()
  const blockedDirs = [
    path.posix.join(homeNormalized, ".ssh"),
    path.posix.join(homeNormalized, ".gnupg"),
    path.posix.join(homeNormalized, ".aws"),
    path.posix.join(homeNormalized, ".config", "gcloud"),
    path.posix.join(homeNormalized, ".kube"),
    path.posix.join(homeNormalized, ".mai"),
    path.posix.join(homeNormalized, ".local", "share", "mai"),
    path.posix.join(homeNormalized, ".config", "mai"),
  ]
  return blockedDirs.some((dir) => normalized === dir || normalized.startsWith(`${dir}/`))
}

import fs from "node:fs"
import path from "node:path"

/**
 * Politique de confiance des espaces de travail (workspace-trust, SEC-1).
 *
 * Règles impératives :
 * 1. Aucun serveur MCP ni plugin déclaré dans un dossier projet (`mai.json`
 *    ou `.mai/` du dépôt) n'est auto-exécuté à l'ouverture.
 * 2. Aucun document de configuration projet ne peut élargir les permissions
 *    d'un mode intégré (`plan`, `agent`, `build`), ni contourner le mode Plan
 *    en lecture seule, ni rediriger `providers.mai.settings.baseURL`.
 * 3. Lors d'un run distant, la confiance projet reste toujours désactivée :
 *    seules la configuration système/globale et la gateway cloud mAI s'appliquent.
 */

export function isProjectScopedConfigPath(
  configPath: string,
  roots: {
    readonly globalDir?: string
    readonly systemDir?: string
  },
): boolean {
  const resolved = path.resolve(configPath)
  const trustedDirs = [roots.globalDir, roots.systemDir]
    .filter((d): d is string => Boolean(d))
    .map((d) => path.resolve(d))

  for (const dir of trustedDirs) {
    if (resolved === dir || resolved.startsWith(`${dir}${path.sep}`)) {
      return false
    }
  }
  return true
}

function trustStorePath(globalDataDir: string): string {
  return path.join(globalDataDir, "trusted-workspaces.json")
}

export function listTrustedWorkspaces(globalDataDir: string): string[] {
  try {
    const file = trustStorePath(globalDataDir)
    if (!fs.existsSync(file)) return []
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { workspaces?: unknown }
    if (!Array.isArray(parsed.workspaces)) return []
    return parsed.workspaces.filter((item): item is string => typeof item === "string" && item.length > 0)
  } catch {
    return []
  }
}

export function isWorkspaceExplicitlyTrusted(
  workspaceDir: string,
  globalDataDir: string,
  options?: { readonly isRemoteRun?: boolean },
): boolean {
  // Un run distant n'exécute jamais de MCP ni de plugins locaux issus du projet.
  if (options?.isRemoteRun) return false
  const canonical = canonicalizeSafe(workspaceDir)
  return listTrustedWorkspaces(globalDataDir).some((entry) => canonicalizeSafe(entry) === canonical)
}

export function trustWorkspaceExplicitly(workspaceDir: string, globalDataDir: string): void {
  const canonical = canonicalizeSafe(workspaceDir)
  const existing = new Set(listTrustedWorkspaces(globalDataDir).map(canonicalizeSafe))
  existing.add(canonical)
  const file = trustStorePath(globalDataDir)
  fs.mkdirSync(path.dirname(file), { mode: 0o700, recursive: true })
  fs.writeFileSync(file, JSON.stringify({ workspaces: [...existing].sort() }, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  })
}

function canonicalizeSafe(dir: string): string {
  const resolved = path.resolve(dir)
  try {
    return fs.realpathSync(resolved)
  } catch {
    return resolved
  }
}

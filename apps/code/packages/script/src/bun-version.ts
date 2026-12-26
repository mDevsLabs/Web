import semver from "semver"

export interface RootPackageManifest {
  packageManager?: unknown
  engines?: {
    bun?: unknown
  }
}

/**
 * Résout la plage semver de Bun requise pour exécuter les scripts de build.
 * Le monorepo racine épingle `packageManager` sur pnpm ; on n'utilise donc
 * `packageManager` que s'il déclare explicitement `bun@…`, et sinon `engines.bun`.
 */
export function resolveExpectedBunVersionRange(pkg: RootPackageManifest): string {
  const packageManager = typeof pkg.packageManager === "string" ? pkg.packageManager.trim() : ""
  const bunFromPackageManager = packageManager.startsWith("bun@") ? packageManager.slice("bun@".length).trim() : ""
  const bunFromEngines = typeof pkg.engines?.bun === "string" ? pkg.engines.bun.trim() : ""
  const rawExpectedBun = bunFromPackageManager || bunFromEngines

  if (!rawExpectedBun) {
    throw new Error("Version Bun requise introuvable dans apps/code/package.json (engines.bun ou packageManager bun@)")
  }

  // Assouplit une version exacte (ex. 1.4.4) en ^1.4.4 tout en conservant une plage déjà définie.
  const range = semver.valid(rawExpectedBun) ? `^${rawExpectedBun}` : rawExpectedBun
  if (!semver.validRange(range)) {
    throw new Error(`Plage de version Bun invalide dans apps/code/package.json : ${rawExpectedBun}`)
  }

  return range
}

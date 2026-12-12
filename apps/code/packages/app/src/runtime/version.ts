import pkg from "../../package.json"

/**
 * Résout la version affichée de mAI Code depuis `apps/code/package.json` (injectée
 * par Vite/Electron) avec repli vers la version synchronisée du paquet app.
 */
export function resolveCodeAppVersion(): string {
  const fromEnv = import.meta.env.VITE_MAI_CODE_VERSION
  if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv.trim()
  return pkg.version
}

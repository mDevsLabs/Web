/**
 * Nettoyage impératif des secrets mAI avant de lancer tout sous-processus
 * shell, PTY ou serveur MCP local (SEC-1 : aucun JWT mAI ni mot de passe
 * serveur ne doit jamais atteindre l'environnement d'un processus enfant).
 */

const STRIPPED_EXACT_KEYS = new Set([
  "MAI_SESSION_TOKEN",
  "MAI_CODE_PASSWORD",
  "MAI_CODE_SERVER_PASSWORD",
  "MAI_DEVICE_PRIVATE_KEY",
  "MAI_RELAY_SECRET",
  "MAI_CLI_REFRESH_TOKEN",
  "OSC7577_TOKEN",
])

const STRIPPED_PREFIXES = ["MAI_INTERNAL_SECRET_", "MAI_RELAY_"] as const

export function sanitizeChildProcessEnv<T extends Record<string, string | undefined>>(
  source: Readonly<T>,
): Record<string, string> {
  const cleaned: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue
    if (STRIPPED_EXACT_KEYS.has(key)) continue
    if (STRIPPED_PREFIXES.some((prefix) => key.startsWith(prefix))) continue
    cleaned[key] = value
  }
  return cleaned
}

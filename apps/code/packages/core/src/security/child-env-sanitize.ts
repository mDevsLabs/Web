/**
 * Nettoyage impératif des secrets avant de lancer tout sous-processus
 * shell, PTY, MCP local, formatter, git ou identity command (SEC-03/04/45/48/53).
 *
 * - `sanitizeChildProcessEnv` purge de façon insensible à la casse tous les
 *   secrets mAI, mots de passe serveur et familles de clés fournisseurs/cloud.
 * - `buildAllowlistedChildEnv` ne transmet qu'un ensemble minimal de variables
 *   système (PATH, HOME, TMPDIR, locale, etc.) aux commandes non privilégiées
 *   ou exécutant du code défini en configuration.
 */

const STRIPPED_EXACT_KEYS_UPPER = new Set([
  "MAI_SESSION_TOKEN",
  "MAI_CODE_PASSWORD",
  "MAI_CODE_SERVER_PASSWORD",
  "MAI_SERVER_PASSWORD",
  "MAI_DEVICE_PRIVATE_KEY",
  "MAI_RELAY_SECRET",
  "MAI_CLI_REFRESH_TOKEN",
  "MAI_JWT_SECRET",
  "OSC7577_TOKEN",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "MISTRAL_API_KEY",
  "COHERE_API_KEY",
  "OPENROUTER_API_KEY",
  "DEEPSEEK_API_KEY",
  "XAI_API_KEY",
  "PERPLEXITY_API_KEY",
  "TOGETHER_API_KEY",
  "FIREWORKS_API_KEY",
  "HF_TOKEN",
  "HUGGINGFACE_API_KEY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AZURE_OPENAI_API_KEY",
  "AZURE_CLIENT_SECRET",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "NPM_TOKEN",
])

const STRIPPED_PREFIXES_UPPER = [
  "MAI_INTERNAL_SECRET_",
  "MAI_RELAY_",
  "AWS_SECRET_",
  "AWS_ACCESS_KEY_",
  "AZURE_OPENAI_",
  "GOOGLE_CLOUD_",
] as const

const CHILD_ENV_ALLOWLIST_UPPER = new Set([
  "PATH",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "USER",
  "LOGNAME",
  "SHELL",
  "COMSPEC",
  "TMP",
  "TEMP",
  "TMPDIR",
  "SYSTEMROOT",
  "WINDIR",
  "SYSTEMDRIVE",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "APPDATA",
  "LOCALAPPDATA",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  "LANG",
  "LANGUAGE",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "TZ",
  "TERM",
  "COLORTERM",
  "NO_COLOR",
  "FORCE_COLOR",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
])

function isStrippedSecretKey(key: string): boolean {
  const upper = key.toUpperCase()
  if (STRIPPED_EXACT_KEYS_UPPER.has(upper)) return true
  if (STRIPPED_PREFIXES_UPPER.some((prefix) => upper.startsWith(prefix))) return true
  return false
}

export function sanitizeChildProcessEnv<T extends Record<string, string | undefined>>(
  source: Readonly<T>,
): Record<string, string> {
  const cleaned: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue
    if (isStrippedSecretKey(key)) continue
    cleaned[key] = value
  }
  return cleaned
}

/**
 * Construit un environnement minimal en allowlist pour les processus enfants
 * issus de la configuration (identity command, formatter, MCP stdio, worktree start).
 * Les variables explicitement fournies par `overrides` sont acceptées seulement
 * si elles ne figurent pas dans la liste noire des secrets mAI/cloud.
 */
export function buildAllowlistedChildEnv(
  source: Readonly<Record<string, string | undefined>>,
  overrides?: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue
    const upper = key.toUpperCase()
    if (!CHILD_ENV_ALLOWLIST_UPPER.has(upper)) continue
    if (isStrippedSecretKey(key)) continue
    result[key] = value
  }
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) continue
      if (isStrippedSecretKey(key)) continue
      result[key] = value
    }
  }
  return result
}

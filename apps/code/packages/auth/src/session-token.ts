import fs from "node:fs"

/**
 * Validation locale et lecture par handoff du JWT de session mAI.
 *
 * La signature n'est pas vérifiée côté client (seul le serveur mAI fait autorité) ;
 * en revanche tout jeton malformé, expiré ou sans identité est rejeté immédiatement.
 */
export interface MaiJwtPayload {
  readonly sub?: string
  readonly user_id?: string | number
  readonly email?: string
  readonly username?: string
  readonly tier?: string
  readonly exp?: number
  readonly iat?: number
  readonly [key: string]: unknown
}

export interface MaiTokenValidation {
  readonly valid: boolean
  readonly token?: string
  readonly reason?: "missing" | "malformed" | "missing_identity" | "expired"
  readonly payload?: MaiJwtPayload
  readonly expiresAtMs?: number
}

export function decodeMaiJwtPayload(token: string): MaiJwtPayload | null {
  const parts = token.trim().split(".")
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    return null
  }
  try {
    const segment = parts[1] ?? ""
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/")
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4)
    const decoded = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as unknown
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      return null
    }
    return decoded as MaiJwtPayload
  } catch {
    return null
  }
}

export function validateMaiSessionToken(value: string | undefined | null, now = Date.now()): MaiTokenValidation {
  const token = (value ?? "").trim()
  if (!token) {
    return { valid: false, reason: "missing" }
  }
  if (token.length > 8192) {
    return { valid: false, reason: "malformed" }
  }
  const payload = decodeMaiJwtPayload(token)
  if (!payload) {
    return { valid: false, reason: "malformed" }
  }

  const hasIdentity = ["sub", "email", "username", "user_id"].some((key) => {
    const identity = payload[key]
    return (
      (typeof identity === "string" && identity.trim().length > 0) ||
      (typeof identity === "number" && Number.isFinite(identity))
    )
  })
  if (!hasIdentity) {
    return { valid: false, reason: "missing_identity" }
  }

  // SEC-58 : expiration obligatoire et vérifiée localement (aucun jeton sans `exp` accepté).
  let expiresAtMs: number | undefined
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { valid: false, reason: "malformed", payload }
  }
  expiresAtMs = payload.exp * 1000
  if (expiresAtMs <= now) {
    return { valid: false, reason: "expired", payload, expiresAtMs }
  }
  if (payload.iss !== undefined && payload.iss !== "mai" && payload.iss !== "https://mai-officiel.vercel.app") {
    return { valid: false, reason: "malformed", payload }
  }

  return { valid: true, token, payload, expiresAtMs }
}

export function isUsableMaiSessionToken(value: string | undefined | null, now = Date.now()): boolean {
  return validateMaiSessionToken(value, now).valid
}

/**
 * Stockage en mémoire du jeton de session mAI (SEC-1) : évite d'écrire le JWT
 * dans `process.env.MAI_SESSION_TOKEN` où tout processus enfant pourrait le lire.
 */
let inMemorySessionToken: string | undefined

export function setInMemoryMaiSessionToken(token: string | undefined | null): void {
  const cleaned = (token ?? "").trim()
  inMemorySessionToken = cleaned.length > 0 ? cleaned : undefined
}

export function getInMemoryMaiSessionToken(): string | undefined {
  return inMemorySessionToken
}

export function clearInMemoryMaiSessionToken(): void {
  inMemorySessionToken = undefined
}

/**
 * Lit le jeton transmis par mAI Desktop soit via mémoire interne, soit via un
 * fichier temporaire (permissions 0600) passé avec `--mai-session-token-file=<chemin>`
 * (effacé après lecture), soit via `MAI_SESSION_TOKEN` en dernier repli.
 */
export function readSessionTokenFromHandoff(options?: {
  readonly argv?: readonly string[]
  readonly env?: Record<string, string | undefined>
  readonly now?: number
}): MaiTokenValidation {
  const argv = options?.argv ?? process.argv.slice(2)
  const env = options?.env ?? process.env
  const now = options?.now ?? Date.now()

  let tokenFilePath: string | undefined
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ""
    if (arg.startsWith("--mai-session-token-file=")) {
      tokenFilePath = arg.slice("--mai-session-token-file=".length).trim()
    } else if (arg === "--mai-session-token-file" && argv[i + 1]) {
      tokenFilePath = (argv[i + 1] ?? "").trim()
      i += 1
    }
  }

  if (tokenFilePath) {
    try {
      // SEC-59 : refuser tout lien symbolique, propriétaire étranger ou permission ouverte (groupe/autres).
      const st = fs.lstatSync(tokenFilePath)
      if (st.isSymbolicLink() || !st.isFile()) {
        return { valid: false, reason: "missing" }
      }
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
        return { valid: false, reason: "missing" }
      }
      if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
        return { valid: false, reason: "missing" }
      }
      const fromFile = fs.readFileSync(tokenFilePath, "utf8")
      // Effacer systématiquement le fichier de handoff à usage unique dès lecture (SEC-59).
      try {
        fs.rmSync(tokenFilePath, { force: true })
      } catch {
        // Suppression opportuniste
      }
      const check = validateMaiSessionToken(fromFile, now)
      if (check.valid && check.token) {
        inMemorySessionToken = check.token
        return check
      }
      if (!env.MAI_SESSION_TOKEN && !inMemorySessionToken) return check
    } catch {
      if (!env.MAI_SESSION_TOKEN && !inMemorySessionToken) {
        return { valid: false, reason: "missing" }
      }
    }
  }

  if (inMemorySessionToken) {
    const memCheck = validateMaiSessionToken(inMemorySessionToken, now)
    if (memCheck.valid) return memCheck
  }

  if (env.MAI_SESSION_TOKEN) {
    return validateMaiSessionToken(env.MAI_SESSION_TOKEN, now)
  }

  return { valid: false, reason: "missing" }
}

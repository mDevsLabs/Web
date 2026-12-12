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

  let expiresAtMs: number | undefined
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
    expiresAtMs = payload.exp * 1000
    if (expiresAtMs <= now) {
      return { valid: false, reason: "expired", payload, expiresAtMs }
    }
  }

  return { valid: true, token, payload, expiresAtMs }
}

export function isUsableMaiSessionToken(value: string | undefined | null, now = Date.now()): boolean {
  return validateMaiSessionToken(value, now).valid
}

/**
 * Lit le jeton transmis par mAI Desktop soit via `MAI_SESSION_TOKEN`, soit via
 * un fichier temporaire (permissions 0600) passé avec `--mai-session-token-file=<chemin>`.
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
      const fromFile = fs.readFileSync(tokenFilePath, "utf8")
      const check = validateMaiSessionToken(fromFile, now)
      if (check.valid) return check
      if (!env.MAI_SESSION_TOKEN) return check
    } catch {
      if (!env.MAI_SESSION_TOKEN) {
        return { valid: false, reason: "missing" }
      }
    }
  }

  if (env.MAI_SESSION_TOKEN) {
    return validateMaiSessionToken(env.MAI_SESSION_TOKEN, now)
  }

  return { valid: false, reason: "missing" }
}

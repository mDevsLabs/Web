import fs from "node:fs"
import path from "node:path"
import { getMaiCodeApiBase } from "./api-base.js"
import { clearAllMaiCaches, isMaiOffline, resolveMaiDataDir } from "./cache.js"
import { formatMaiHttpError } from "./errors.js"
import type { FetchLike } from "./models.js"
import { decodeMaiJwtPayload, validateMaiSessionToken } from "./session-token.js"

/**
 * Magasin d'authentification et de session mAI partagé entre la CLI et l'application Desktop.
 *
 * Sécurité :
 * - Desktop injecte `SafeStorageAdapter` (chiffrement OS `safeStorage` préfixé `enc:`).
 * - CLI écrit en fichier `0600` sous `~/.local/share/mai/session.json` (dossier `0700`).
 * - Aucun secret ni JWT n'est jamais journalisé.
 */
export interface SafeStorageAdapter {
  isAvailable(): boolean
  encryptString(plaintext: string): string
  decryptString(ciphertext: string): string
}

export interface StoredMaiSession {
  readonly token: string
  readonly email?: string
  readonly username?: string
  readonly avatarUrl?: string
  readonly tier?: string
  readonly updatedAt: string
}

export interface MaiAiUsageMetrics {
  readonly tokensUsed: number
  readonly limit: number
  readonly percent: number
  readonly resetAt?: string | null
  readonly weekStart?: string | null
}

export interface MaiImagesUsageMetrics {
  readonly usedToday: number
  readonly dailyLimit: number
  readonly percent: number
  readonly resetAt?: string | null
}

export interface MaiSpeechUsageMetrics {
  readonly tokensUsed: number
  readonly limit: number
  readonly requestsCount?: number
  readonly transcriptionDailyMinutesLimit?: number
  readonly percent: number
  readonly resetAt?: string | null
}

export interface MaiStorageUsageMetrics {
  readonly bytesUsed: number
  readonly bytesLimit: number
  readonly percent: number
  readonly filesCount: number
  readonly overLimit: boolean
}

export interface MaiUsageSnapshot {
  readonly ok: true
  readonly id?: string
  readonly email?: string
  readonly username?: string
  readonly avatarUrl?: string
  readonly tier: string
  readonly tokensUsed: number
  readonly limit: number
  readonly resetAt?: string
  readonly weekStart?: string
  readonly usageUrl?: string
  readonly ai?: MaiAiUsageMetrics
  readonly images?: MaiImagesUsageMetrics | null
  readonly speech?: MaiSpeechUsageMetrics | null
  readonly storage?: MaiStorageUsageMetrics | null
}

export type MaiAuthStepResult =
  | {
      readonly ok: true
      readonly status: "verification_required"
      readonly email: string
      readonly challengeToken?: string
    }
  | {
      readonly ok: true
      readonly status: "totp_required"
      readonly email: string
      readonly totpChallengeToken: string
    }
  | {
      readonly ok: true
      readonly status: "authenticated"
      readonly token: string
      readonly tier: string
      readonly email?: string
      readonly username?: string
    }
  | {
      readonly ok: false
      readonly status: number
      readonly code: string
      readonly message: string
    }

export type MaiUsageResult =
  | MaiUsageSnapshot
  | {
      readonly ok: false
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requiresRelogin: boolean
    }

export function resolveMaiSessionFilePath(env: Record<string, string | undefined> = process.env): string {
  if (env.MAI_SESSION_FILE?.trim()) {
    return path.resolve(env.MAI_SESSION_FILE.trim())
  }
  return path.join(resolveMaiDataDir(env), "session.json")
}

function protectToken(token: string, adapter?: SafeStorageAdapter): string {
  try {
    if (adapter?.isAvailable()) {
      return `enc:${adapter.encryptString(token)}`
    }
  } catch {
    // Repli fichier 0600 strict
  }
  return token
}

function unprotectToken(stored: string | undefined, adapter?: SafeStorageAdapter): string {
  const raw = (stored ?? "").trim()
  if (!raw) return ""
  if (!raw.startsWith("enc:")) return raw
  const body = raw.slice(4)
  if (!adapter?.isAvailable()) return ""
  try {
    return adapter.decryptString(body)
  } catch {
    return ""
  }
}

export function writeStoredMaiSession(
  session: StoredMaiSession,
  options?: {
    readonly sessionFilePath?: string
    readonly safeStorage?: SafeStorageAdapter
    readonly env?: Record<string, string | undefined>
  },
): void {
  const filePath = options?.sessionFilePath ?? resolveMaiSessionFilePath(options?.env)
  const dirPath = path.dirname(filePath)
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  try {
    fs.chmodSync(dirPath, 0o700)
  } catch {
    // Plateformes sans chmod POSIX (Windows)
  }

  const record = {
    token: protectToken(session.token, options?.safeStorage),
    email: session.email,
    username: session.username,
    avatarUrl: session.avatarUrl,
    tier: session.tier,
    updatedAt: session.updatedAt,
  }
  fs.writeFileSync(filePath, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  })
  try {
    fs.chmodSync(filePath, 0o600)
  } catch {
    // Windows NTFS
  }
}

export function readStoredMaiSession(options?: {
  readonly sessionFilePath?: string
  readonly safeStorage?: SafeStorageAdapter
  readonly env?: Record<string, string | undefined>
  readonly now?: number
}): StoredMaiSession | null {
  const filePath = options?.sessionFilePath ?? resolveMaiSessionFilePath(options?.env)
  if (!fs.existsSync(filePath)) return null
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>
    const token = unprotectToken(typeof raw.token === "string" ? raw.token : undefined, options?.safeStorage)
    const validated = validateMaiSessionToken(token, options?.now ?? Date.now())
    if (!validated.valid || !validated.token) return null
    const claims = decodeMaiJwtPayload(validated.token) ?? {}
    return {
      token: validated.token,
      email: typeof raw.email === "string" ? raw.email : typeof claims.email === "string" ? claims.email : undefined,
      username:
        typeof raw.username === "string"
          ? raw.username
          : typeof claims.username === "string"
            ? claims.username
            : undefined,
      avatarUrl: typeof raw.avatarUrl === "string" ? raw.avatarUrl : undefined,
      tier: typeof raw.tier === "string" ? raw.tier : typeof claims.tier === "string" ? claims.tier : undefined,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

export function clearStoredMaiSession(options?: {
  readonly sessionFilePath?: string
  readonly env?: Record<string, string | undefined>
}): void {
  const filePath = options?.sessionFilePath ?? resolveMaiSessionFilePath(options?.env)
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true })
  }
  clearAllMaiCaches({ sessionFilePath: filePath, env: options?.env })
}

export interface MaiClientOptions {
  readonly apiBase?: string
  readonly sessionFilePath?: string
  readonly safeStorage?: SafeStorageAdapter
  readonly fetchImpl?: FetchLike
  readonly timeoutMs?: number
  readonly env?: Record<string, string | undefined>
}

export class MaiAuthClient {
  private readonly apiBase: string
  private readonly sessionFilePath: string
  private readonly safeStorage?: SafeStorageAdapter
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number
  private readonly env: Record<string, string | undefined>

  constructor(options: MaiClientOptions = {}) {
    const env = options.env ?? process.env
    this.env = env
    this.apiBase = (options.apiBase || getMaiCodeApiBase(env)).replace(/\/+$/, "")
    this.sessionFilePath = options.sessionFilePath ?? resolveMaiSessionFilePath(env)
    this.safeStorage = options.safeStorage
    this.fetchImpl = options.fetchImpl ?? fetch
    this.timeoutMs = options.timeoutMs ?? 15_000
  }

  get baseUrl(): string {
    return this.apiBase
  }

  get fetcher(): FetchLike {
    return this.fetchImpl
  }

  get sessionPath(): string {
    return this.sessionFilePath
  }

  readSession(now = Date.now()): StoredMaiSession | null {
    return readStoredMaiSession({
      sessionFilePath: this.sessionFilePath,
      safeStorage: this.safeStorage,
      now,
    })
  }

  saveSession(session: StoredMaiSession): void {
    writeStoredMaiSession(session, {
      sessionFilePath: this.sessionFilePath,
      safeStorage: this.safeStorage,
    })
  }

  clearSession(): void {
    clearStoredMaiSession({ sessionFilePath: this.sessionFilePath })
  }

  private async requestJson(
    endpointPath: string,
    init: RequestInit,
  ): Promise<{
    readonly status: number
    readonly ok: boolean
    readonly validJson: boolean
    readonly data: Record<string, unknown>
  }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(`${this.apiBase}${endpointPath}`, {
        ...init,
        signal: controller.signal,
      })
      let parsed: Record<string, unknown> = {}
      let validJson = false
      try {
        const json = await response.json()
        if (json && typeof json === "object" && !Array.isArray(json)) {
          parsed = json as Record<string, unknown>
          validJson = true
        }
      } catch {
        parsed = {}
      }
      return { status: response.status, ok: response.ok, validJson, data: parsed }
    } finally {
      clearTimeout(timer)
    }
  }

  private handleAuthenticatedPayload(data: Record<string, unknown>, fallbackEmail?: string): MaiAuthStepResult {
    const token = typeof data.token === "string" ? data.token.trim() : ""
    const tier = typeof data.tier === "string" && data.tier.trim() ? data.tier.trim() : "Free"
    const validation = validateMaiSessionToken(token)
    if (!validation.valid || !validation.token) {
      return {
        ok: false,
        status: 500,
        code: "invalid_token",
        message: "Le serveur mAI a renvoyé un jeton de session invalide.",
      }
    }
    const claims = validation.payload ?? {}
    const email =
      (typeof data.email === "string" ? data.email : undefined) ??
      (typeof claims.email === "string" ? claims.email : undefined) ??
      fallbackEmail
    const username =
      (typeof data.username === "string" ? data.username : undefined) ??
      (typeof claims.username === "string" ? claims.username : undefined)
    this.saveSession({
      token: validation.token,
      email,
      username,
      tier,
      updatedAt: new Date().toISOString(),
    })
    return {
      ok: true,
      status: "authenticated",
      token: validation.token,
      tier,
      email,
      username,
    }
  }

  async login(identifier: string, password: string): Promise<MaiAuthStepResult> {
    try {
      const res = await this.requestJson("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Identifiants mAI invalides.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      if (!res.validJson) {
        return {
          ok: false,
          status: 502,
          code: "invalid_response",
          message: "Réponse invalide du serveur d'authentification mAI.",
        }
      }
      if (res.data.status === "totp_required" && typeof res.data.totpChallengeToken === "string") {
        return {
          ok: true,
          status: "totp_required",
          email: typeof res.data.email === "string" ? res.data.email : identifier.trim(),
          totpChallengeToken: res.data.totpChallengeToken,
        }
      }
      if (typeof res.data.token === "string") {
        return this.handleAuthenticatedPayload(res.data, identifier.trim())
      }
      return {
        ok: true,
        status: "verification_required",
        email: typeof res.data.email === "string" ? res.data.email : identifier.trim(),
        challengeToken: typeof res.data.challengeToken === "string" ? res.data.challengeToken : undefined,
      }
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour initialiser la connexion.",
      }
    }
  }

  async verifyLogin(email: string, code: string): Promise<MaiAuthStepResult> {
    try {
      const res = await this.requestJson("/auth/verify-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), code: code.trim() }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Code OTP invalide ou expiré.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      if (res.data.status === "totp_required" && typeof res.data.totpChallengeToken === "string") {
        return {
          ok: true,
          status: "totp_required",
          email: typeof res.data.email === "string" ? res.data.email : email.trim(),
          totpChallengeToken: res.data.totpChallengeToken,
        }
      }
      return this.handleAuthenticatedPayload(res.data, email.trim())
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour vérifier le code OTP.",
      }
    }
  }

  async verifyTotp(totpChallengeToken: string, code: string): Promise<MaiAuthStepResult> {
    try {
      const res = await this.requestJson("/auth/verify-totp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ totpChallengeToken, code: code.trim() }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Code 2FA invalide ou expiré.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      return this.handleAuthenticatedPayload(res.data)
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour la vérification 2FA.",
      }
    }
  }

  async register(email: string, username: string, password: string): Promise<MaiAuthStepResult> {
    try {
      const res = await this.requestJson("/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          username: username.trim(),
          password,
        }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Impossible de créer le compte mAI.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      if (!res.validJson) {
        return {
          ok: false,
          status: 502,
          code: "invalid_response",
          message: "Réponse invalide du serveur d'inscription mAI.",
        }
      }
      return {
        ok: true,
        status: "verification_required",
        email: typeof res.data.email === "string" ? res.data.email : email.trim(),
      }
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour l'inscription.",
      }
    }
  }

  async verifyRegister(email: string, username: string, password: string, code: string): Promise<MaiAuthStepResult> {
    try {
      const res = await this.requestJson("/auth/verify-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          username: username.trim(),
          password,
          code: code.trim(),
        }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Code de validation invalide.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      return this.handleAuthenticatedPayload(res.data, email.trim())
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour finaliser l'inscription.",
      }
    }
  }

  async resendCode(
    email: string,
    action: "login" | "register" = "login",
  ): Promise<{ readonly ok: boolean; readonly status?: number; readonly code?: string; readonly message: string }> {
    try {
      const res = await this.requestJson("/auth/resend-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), action }),
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Échec du renvoi du code OTP.", { context: "auth" })
        return { ok: false, status: info.status, code: info.code, message: info.message }
      }
      return { ok: true, status: 200, message: "Un nouveau code de vérification a été envoyé par e-mail." }
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour renvoyer le code.",
      }
    }
  }

  async logout(explicitToken?: string): Promise<void> {
    const token = explicitToken?.trim() || this.readSession()?.token || ""
    this.clearSession()
    if (!token) return
    try {
      await this.requestJson("/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch {
      // Déconnexion locale déjà effectuée même hors-ligne
    }
  }

  async fetchUsage(explicitToken?: string): Promise<MaiUsageResult> {
    const token = explicitToken?.trim() || this.readSession()?.token || ""
    if (!token) {
      return {
        ok: false,
        status: 401,
        code: "authentication_required",
        message: "Aucune session mAI active. Veuillez vous connecter à votre compte mAI.",
        requiresRelogin: true,
      }
    }
    if (isMaiOffline(this.env)) {
      return {
        ok: false,
        status: 503,
        code: "offline",
        message: "Mode hors ligne activé (MAI_CODE_OFFLINE).",
        requiresRelogin: false,
      }
    }

    try {
      const res = await this.requestJson("/usage", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      })
      if (!res.ok) {
        const info = formatMaiHttpError(res.status, res.data, "Impossible de récupérer votre quota mAI.")
        return {
          ok: false,
          status: info.status,
          code: info.code,
          message: info.message,
          requiresRelogin: info.requiresRelogin,
        }
      }
      const tokensUsed = typeof res.data.tokensUsed === "number" ? res.data.tokensUsed : 0
      const limit = typeof res.data.limit === "number" ? res.data.limit : 0
      const rawAi = res.data.ai && typeof res.data.ai === "object" ? (res.data.ai as Record<string, unknown>) : null
      const rawImages =
        res.data.images && typeof res.data.images === "object" ? (res.data.images as Record<string, unknown>) : null
      const rawSpeech =
        res.data.speech && typeof res.data.speech === "object" ? (res.data.speech as Record<string, unknown>) : null
      const rawStorage =
        res.data.storage && typeof res.data.storage === "object" ? (res.data.storage as Record<string, unknown>) : null
      const computePct = (used: number, cap: number) => (cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0)

      const snapshot: MaiUsageSnapshot = {
        ok: true,
        id: typeof res.data.id === "string" ? res.data.id : undefined,
        email: typeof res.data.email === "string" ? res.data.email : undefined,
        username: typeof res.data.username === "string" ? res.data.username : undefined,
        avatarUrl: typeof res.data.avatarUrl === "string" ? res.data.avatarUrl : undefined,
        tier: typeof res.data.tier === "string" ? res.data.tier : "Free",
        tokensUsed,
        limit,
        resetAt: typeof res.data.resetAt === "string" ? res.data.resetAt : undefined,
        weekStart: typeof res.data.weekStart === "string" ? res.data.weekStart : undefined,
        usageUrl: typeof res.data.usageUrl === "string" ? res.data.usageUrl : undefined,
        ai: rawAi
          ? (() => {
              const aiUsed = typeof rawAi.tokensUsed === "number" ? rawAi.tokensUsed : tokensUsed
              const aiCap = typeof rawAi.limit === "number" ? rawAi.limit : limit
              // Si tokensUsed et limit sont fournis et valides, recalculer le % pour
              // garantir la parité exacte avec la barre Web (évite un pourcentage figé ou périmé).
              const aiPct =
                aiCap > 0 && Number.isFinite(aiUsed)
                  ? computePct(aiUsed, aiCap)
                  : typeof rawAi.percent === "number"
                    ? rawAi.percent
                    : 0
              return {
                tokensUsed: aiUsed,
                limit: aiCap,
                percent: aiPct,
                resetAt: typeof rawAi.resetAt === "string" ? rawAi.resetAt : null,
                weekStart: typeof rawAi.weekStart === "string" ? rawAi.weekStart : null,
              }
            })()
          : {
              tokensUsed,
              limit,
              percent: computePct(tokensUsed, limit),
              resetAt: typeof res.data.resetAt === "string" ? res.data.resetAt : null,
              weekStart: typeof res.data.weekStart === "string" ? res.data.weekStart : null,
            },
        images: rawImages
          ? {
              usedToday: typeof rawImages.usedToday === "number" ? rawImages.usedToday : 0,
              dailyLimit: typeof rawImages.dailyLimit === "number" ? rawImages.dailyLimit : 0,
              percent:
                typeof rawImages.percent === "number"
                  ? rawImages.percent
                  : computePct(
                      typeof rawImages.usedToday === "number" ? rawImages.usedToday : 0,
                      typeof rawImages.dailyLimit === "number" ? rawImages.dailyLimit : 0,
                    ),
              resetAt: typeof rawImages.resetAt === "string" ? rawImages.resetAt : null,
            }
          : null,
        speech: rawSpeech
          ? {
              tokensUsed: typeof rawSpeech.tokensUsed === "number" ? rawSpeech.tokensUsed : 0,
              limit: typeof rawSpeech.limit === "number" ? rawSpeech.limit : 0,
              ...(typeof rawSpeech.requestsCount === "number" ? { requestsCount: rawSpeech.requestsCount } : {}),
              ...(typeof rawSpeech.transcriptionDailyMinutesLimit === "number"
                ? { transcriptionDailyMinutesLimit: rawSpeech.transcriptionDailyMinutesLimit }
                : {}),
              percent:
                typeof rawSpeech.percent === "number"
                  ? rawSpeech.percent
                  : computePct(
                      typeof rawSpeech.tokensUsed === "number" ? rawSpeech.tokensUsed : 0,
                      typeof rawSpeech.limit === "number" ? rawSpeech.limit : 0,
                    ),
              resetAt: typeof rawSpeech.resetAt === "string" ? rawSpeech.resetAt : null,
            }
          : null,
        storage: rawStorage
          ? {
              bytesUsed: typeof rawStorage.bytesUsed === "number" ? rawStorage.bytesUsed : 0,
              bytesLimit: typeof rawStorage.bytesLimit === "number" ? rawStorage.bytesLimit : 0,
              percent:
                typeof rawStorage.percent === "number"
                  ? rawStorage.percent
                  : computePct(
                      typeof rawStorage.bytesUsed === "number" ? rawStorage.bytesUsed : 0,
                      typeof rawStorage.bytesLimit === "number" ? rawStorage.bytesLimit : 0,
                    ),
              filesCount: typeof rawStorage.filesCount === "number" ? rawStorage.filesCount : 0,
              overLimit: rawStorage.overLimit === true,
            }
          : null,
      }
      const existing = this.readSession()
      if (existing && existing.token === token) {
        this.saveSession({
          ...existing,
          email: snapshot.email ?? existing.email,
          username: snapshot.username ?? existing.username,
          avatarUrl: snapshot.avatarUrl ?? existing.avatarUrl,
          tier: snapshot.tier ?? existing.tier,
          updatedAt: new Date().toISOString(),
        })
      }
      return snapshot
    } catch {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: "Impossible de joindre le serveur mAI pour consulter le quota.",
        requiresRelogin: false,
      }
    }
  }
}

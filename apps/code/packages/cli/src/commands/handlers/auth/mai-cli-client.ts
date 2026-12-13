/**
 * Socle partagé des commandes d'authentification, de garde de connexion obligatoire
 * et de compte mAI dans la CLI (handoff Desktop ou session locale 0600).
 */

import { confirm, intro, log, outro, spinner, text, password } from "@clack/prompts"
import {
  DEFAULT_MAI_MODEL_ID,
  DEFAULT_MAI_MODELS,
  MaiAuthClient,
  decodeMaiJwtPayload,
  fetchMaiModels,
  getMaiCodeApiBase,
  getMaiCodeApiV1Base,
  readSessionTokenFromHandoff,
  readStoredMaiSession,
  sanitizeThirdPartyProviderEnv,
  validateMaiSessionToken,
  type MaiAuthStepResult,
  type MaiModelEntry,
  type MaiUsageSnapshot,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import { prompt, requireInteractive } from "../../../ui/prompt"

export interface ActiveCliSession {
  readonly token: string
  readonly source: "handoff" | "session"
  readonly email?: string
  readonly username?: string
  readonly tier?: string
}

const USERNAME_PATTERN = /^(?=.*[a-z_])[a-z0-9_]{2,30}$/

const VALUE_FLAGS = new Set([
  "--server",
  "--session",
  "-s",
  "--prompt",
  "-p",
  "--workspace",
  "--mai-session-token-file",
])

export function requiresCliMaiAuthentication(args: readonly string[]): boolean {
  const beforeDoubleDash: string[] = []
  for (const arg of args) {
    if (arg === "--") break
    beforeDoubleDash.push(arg)
  }

  for (const arg of beforeDoubleDash) {
    if (
      arg === "-h" ||
      arg === "--help" ||
      arg === "-v" ||
      arg === "--version" ||
      arg === "--completions" ||
      arg === "--get-yargs-completions"
    ) {
      return false
    }
  }

  let firstPositional: string | undefined
  for (let i = 0; i < beforeDoubleDash.length; i += 1) {
    const arg = beforeDoubleDash[i] ?? ""
    if (!arg) continue
    if (arg.startsWith("-")) {
      if (VALUE_FLAGS.has(arg) && !arg.includes("=")) {
        i += 1
      }
      continue
    }
    firstPositional = arg
    break
  }

  if (!firstPositional) {
    return false
  }

  // L'accès aux interfaces (TUI, mini, serve, attach, acp) reste ouvert hors connexion ;
  // seule l'exécution headless non interactive (`mai run`) exige une session mAI préalable.
  return firstPositional === "run"
}

export function createCliAuthClient(env: Record<string, string | undefined> = process.env): MaiAuthClient {
  sanitizeThirdPartyProviderEnv(env)
  return new MaiAuthClient({
    apiBase: getMaiCodeApiBase(env),
    env,
  })
}

export function resolveActiveCliSession(
  env: Record<string, string | undefined> = process.env,
): ActiveCliSession | null {
  const handoff = readSessionTokenFromHandoff({ argv: process.argv.slice(2), env })
  if (handoff.valid && handoff.token && validateMaiSessionToken(handoff.token).valid) {
    const claims = handoff.payload ?? decodeMaiJwtPayload(handoff.token) ?? {}
    return {
      token: handoff.token,
      source: "handoff",
      email: typeof claims.email === "string" ? claims.email : undefined,
      username: typeof claims.username === "string" ? claims.username : undefined,
      tier: typeof claims.tier === "string" ? claims.tier : undefined,
    }
  }

  const stored = readStoredMaiSession({ env })
  if (!stored || !validateMaiSessionToken(stored.token).valid) return null
  return {
    token: stored.token,
    source: "session",
    email: stored.email,
    username: stored.username,
    tier: stored.tier,
  }
}

export function formatTierLabel(tier: string | undefined): string {
  const normalized = (tier ?? "free").trim().toLowerCase()
  switch (normalized) {
    case "max":
      return "Max"
    case "pro":
      return "Pro"
    case "plus":
      return "Plus"
    default:
      return "Free"
  }
}

export function formatTokensCount(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString("fr-FR")
}

function computePercent(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0
  if (!Number.isFinite(used) || used <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)))
}

export function formatUsageReport(usage: MaiUsageSnapshot): string {
  const aiPercent =
    typeof usage.ai?.percent === "number"
      ? Math.min(100, Math.max(0, Math.round(usage.ai.percent)))
      : computePercent(usage.tokensUsed, usage.limit)
  const tierLabel = formatTierLabel(usage.tier)
  const lines = [
    `Compte mAI : ${usage.email || usage.username || "Connecté"}`,
    ...(usage.username ? [`Nom d’utilisateur : @${usage.username}`] : []),
    `Forfait : ${tierLabel}`,
    `Utilisation de l’IA (Forfait ${tierLabel}) : ${aiPercent} % consommé`,
  ]
  const aiReset = usage.ai?.resetAt ?? usage.resetAt
  if (aiReset) lines.push(`  Réinitialisation hebdomadaire : ${aiReset}`)

  if (usage.images && usage.images.dailyLimit > 0) {
    const imgPct = Math.min(100, Math.max(0, Math.round(usage.images.percent)))
    lines.push(`Génération d’images (Forfait ${tierLabel}) : ${imgPct} % consommé`)
    if (usage.images.resetAt) lines.push(`  Réinitialisation automatique : ${usage.images.resetAt}`)
  }

  if (usage.speech && usage.speech.limit > 0) {
    const speechPct = Math.min(100, Math.max(0, Math.round(usage.speech.percent)))
    lines.push(`Création d’audio (Forfait ${tierLabel}) : ${speechPct} % consommé`)
    if (usage.speech.resetAt) lines.push(`  Réinitialisation hebdomadaire : ${usage.speech.resetAt}`)
  }

  if (usage.storage && usage.storage.bytesLimit > 0) {
    const storagePct = Math.min(100, Math.max(0, Math.round(usage.storage.percent)))
    const files = `${usage.storage.filesCount} fichier${usage.storage.filesCount > 1 ? "s" : ""}`
    lines.push(`Stockage cloud (${files}) : ${storagePct} % consommé`)
  }

  if (aiPercent >= 100) {
    lines.push("Avertissement : quota hebdomadaire mAI atteint. Aucun fournisseur de repli tiers n’est utilisé.")
  }
  return lines.join("\n")
}

export function formatCliReloginMessage(message: string, requiresRelogin: boolean): string {
  if (!requiresRelogin) return message
  if (message.includes("mai login")) return message
  return `${message} Exécutez « mai login » pour vous reconnecter (OTP).`
}

export const runInteractiveCliLogin = Effect.fn("cli.auth.interactive-login")(function* (
  input: { readonly identifier?: string; readonly code?: string } = {},
) {
  yield* requireInteractive(
    "La connexion mAI requiert un terminal interactif pour saisir votre mot de passe et votre code OTP.",
  )

  intro("Connexion à votre compte mAI")
  const client = createCliAuthClient()

  const identifier = input.identifier?.trim()
    ? input.identifier.trim()
    : yield* prompt(() =>
        text({
          message: "E-mail ou nom d’utilisateur mAI",
          placeholder: "vous@exemple.com",
          validate: (value) => ((value ?? "").trim().length > 0 ? undefined : "Champ requis."),
        }),
      ).pipe(Effect.map((v) => v.trim()))

  const secret = yield* promptHiddenPassword("Mot de passe mAI")

  const progress = spinner()
  progress.start("Connexion à mAI…")
  const initialStep = yield* Effect.tryPromise(() => client.login(identifier, secret))
  if (!initialStep.ok) {
    progress.stop(initialStep.message)
    return yield* Effect.fail(new Error(initialStep.message))
  }
  progress.stop(
    initialStep.status === "verification_required"
      ? `Code OTP envoyé à ${initialStep.email}.`
      : "Identifiants vérifiés.",
  )

  const completed = yield* completeOtpAndTotp({
    client,
    initialStep,
    action: "login",
    initialCode: input.code,
    verifyCode: (email, code) => client.verifyLogin(email, code),
  })

  process.env.MAI_SESSION_TOKEN = completed.step.token
  if (completed.usage) {
    log.success(formatUsageReport(completed.usage))
  } else {
    log.success(
      `Connecté en tant que ${completed.step.email || completed.step.username || identifier} (forfait ${completed.step.tier}).`,
    )
  }
  outro("Session mAI enregistrée localement (0600).")
  return completed
})

export const ensureCliMaiAuthenticated = Effect.fn("cli.auth.require-session")(function* () {
  const active = resolveActiveCliSession()
  if (active && validateMaiSessionToken(active.token).valid) {
    process.env.MAI_SESSION_TOKEN = active.token
    return active
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return yield* Effect.fail(
      new Error(
        "Authentification mAI requise pour lancer mAI Code CLI. Exécutez d’abord « mai login » ou connectez-vous via mAI Desktop.",
      ),
    )
  }

  log.info("Authentification requise. Connectez-vous avec votre compte mAI avant de lancer mAI Code.")
  const completed = yield* runInteractiveCliLogin({})
  return {
    token: completed.step.token,
    source: "session" as const,
    email: completed.step.email,
    username: completed.step.username,
    tier: completed.step.tier,
  }
})

export const completeOtpAndTotp = Effect.fn("cli.auth.complete-otp")(function* (input: {
  readonly client: MaiAuthClient
  readonly initialStep: MaiAuthStepResult
  readonly action: "login" | "register"
  readonly initialCode?: string
  readonly verifyCode: (email: string, code: string) => Promise<MaiAuthStepResult>
}) {
  let step: MaiAuthStepResult = input.initialStep
  if (!step.ok) {
    return yield* Effect.fail(new Error(step.message))
  }

  let suppliedCode = input.initialCode?.trim()

  while (step.ok && step.status === "verification_required") {
    const email: string = step.email
    let code = suppliedCode
    suppliedCode = undefined

    if (!code) {
      yield* requireInteractive("Un code de vérification OTP est requis (--code <OTP> en mode non interactif).")
      log.info(`Un code de vérification à 6 chiffres a été envoyé à ${email}.`)
      const entered: string = yield* prompt(() =>
        text({
          message: "Code OTP (ou tapez « resend » pour recevoir un nouveau code)",
          placeholder: "123456",
          validate: (value) => {
            const cleaned = (value ?? "").trim().toLowerCase()
            if (!cleaned) return "Veuillez saisir le code envoyé par e-mail."
            if (cleaned === "resend" || cleaned === "renvoyer" || cleaned === "r") return undefined
            if (!/^[a-zA-Z0-9]{4,12}$/.test(cleaned)) return "Format de code invalide."
            return undefined
          },
        }),
      )
      const normalized = entered.trim()
      const lower = normalized.toLowerCase()
      if (lower === "resend" || lower === "renvoyer" || lower === "r") {
        const resendSpinner = spinner()
        resendSpinner.start("Renvoi du code de vérification…")
        const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
        resendSpinner.stop(resend.message)
        if (!resend.ok) {
          const retry: boolean = yield* prompt(() =>
            confirm({ message: "Réessayer de saisir un code OTP ?", initialValue: true }),
          )
          if (!retry) return yield* Effect.fail(new Error("Vérification OTP annulée."))
        }
        continue
      }
      code = normalized
    }

    const otpCode: string = code
    const progress = spinner()
    progress.start("Vérification du code OTP…")
    const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.verifyCode(email, otpCode))
    if (!next.ok) {
      progress.stop(next.message)
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return yield* Effect.fail(new Error(next.message))
      }
      const wantsResend: boolean = yield* prompt(() =>
        confirm({ message: "Envoyer un nouveau code OTP par e-mail ?", initialValue: false }),
      )
      if (wantsResend) {
        const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
        log[resend.ok ? "info" : "warn"](resend.message)
      }
      continue
    }
    progress.stop("Code OTP vérifié.")
    step = next
  }

  while (step.ok && step.status === "totp_required") {
    const challengeToken: string = step.totpChallengeToken
    let totpCode = suppliedCode
    suppliedCode = undefined

    if (!totpCode) {
      yield* requireInteractive("Un code 2FA TOTP est requis (--code <TOTP>).")
      const entered: string = yield* prompt(() =>
        text({
          message: "Code d’authentification à deux facteurs (2FA / TOTP)",
          placeholder: "123456",
          validate: (value) => ((value ?? "").trim().length >= 6 ? undefined : "Saisissez le code à 6 chiffres."),
        }),
      )
      totpCode = entered.trim()
    }

    const codeValue: string = totpCode
    const progress = spinner()
    progress.start("Vérification du code 2FA…")
    const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.client.verifyTotp(challengeToken, codeValue))
    if (!next.ok) {
      progress.stop(next.message)
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return yield* Effect.fail(new Error(next.message))
      }
      continue
    }
    progress.stop("Vérification 2FA terminée.")
    step = next
  }

  if (!step.ok || step.status !== "authenticated") {
    return yield* Effect.fail(new Error("Échec de l’authentification mAI."))
  }

  return {
    step,
    usage: undefined as MaiUsageSnapshot | undefined,
  }
})

export async function loadCliModels(
  env: Record<string, string | undefined> = process.env,
  options?: { readonly refresh?: boolean },
): Promise<{
  readonly models: readonly MaiModelEntry[]
  readonly fromFallback: boolean
  readonly fromCache?: boolean
  readonly requiresRelogin: boolean
  readonly warning?: string
}> {
  const session = resolveActiveCliSession(env)
  if (!session) {
    return {
      models: [],
      fromFallback: false,
      requiresRelogin: false,
      warning: "Aucun compte mAI connecté (`mai login`). Aucun modèle disponible hors connexion.",
    }
  }

  const fetched = await fetchMaiModels(session.token, {
    apiV1Base: getMaiCodeApiV1Base(env),
    cache: true,
    env,
    refresh: options?.refresh,
  })
  if (fetched.requiresRelogin) {
    return {
      models: [],
      fromFallback: false,
      requiresRelogin: true,
      warning: fetched.error,
    }
  }
  return {
    models: fetched.models.length > 0 ? fetched.models : [...DEFAULT_MAI_MODELS],
    fromFallback: fetched.fromFallback,
    fromCache: fetched.fromCache,
    requiresRelogin: false,
    warning: fetched.error,
  }
}

export function formatDefaultModelLine(model: MaiModelEntry, verbose: boolean): string {
  const base = `mai/${model.id}${model.id === DEFAULT_MAI_MODEL_ID ? " (par défaut)" : ""}`
  if (!verbose) return base
  const capabilities = [
    model.reasoning ? "raisonnement" : undefined,
    model.toolcall ? "outils" : undefined,
    model.vision ? "vision" : undefined,
  ]
    .filter(Boolean)
    .join(", ")
  const tier = model.minTier ? ` · forfait >= ${formatTierLabel(model.minTier)}` : ""
  return `${base} — ${model.name} (contexte ${formatTokensCount(model.maxContext)}${tier}${capabilities ? ` · ${capabilities}` : ""})`
}

export function promptHiddenPassword(message: string) {
  return prompt(() =>
    password({
      message,
      mask: "•",
      validate: (value) => ((value ?? "").length >= 1 ? undefined : "Mot de passe requis."),
    }),
  )
}

export function validateUsernameInput(value: string | undefined): string | undefined {
  const cleaned = (value ?? "").trim().toLowerCase()
  if (!USERNAME_PATTERN.test(cleaned)) {
    return "Doit contenir 2 à 30 caractères [a-z0-9_], avec au moins une lettre ou « _ » (uniquement des chiffres interdit)."
  }
  return undefined
}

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

export function resolveActiveCliSession(env: Record<string, string | undefined> = process.env): ActiveCliSession | null {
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
      return "Gratuit"
  }
}

export function formatTokensCount(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString("fr-FR")
}

export function formatUsageReport(usage: MaiUsageSnapshot): string {
  const limit = Math.max(0, usage.limit)
  const used = Math.max(0, usage.tokensUsed)
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 0
  const lines = [
    `Compte mAI : ${usage.email || usage.username || "Connecté"}`,
    ...(usage.username ? [`Nom d’utilisateur : @${usage.username}`] : []),
    `Forfait : ${formatTierLabel(usage.tier)}`,
    `Utilisation hebdomadaire : ${formatTokensCount(used)} / ${formatTokensCount(limit)} jetons (${percent.toLocaleString("fr-FR")} %)`,
  ]
  if (usage.weekStart) lines.push(`Début de semaine : ${usage.weekStart}`)
  if (usage.resetAt) lines.push(`Réinitialisation du quota : ${usage.resetAt}`)
  if (limit > 0 && used >= limit) {
    lines.push("Avertissement : quota hebdomadaire mAI atteint. Aucun fournisseur de repli tiers n’est utilisé.")
  }
  return lines.join("\n")
}

export function formatCliReloginMessage(message: string, requiresRelogin: boolean): string {
  if (!requiresRelogin) return message
  if (message.includes("mai login")) return message
  return `${message} Exécutez « mai login » pour vous reconnecter (OTP).`
}

export const runInteractiveCliLogin = Effect.fn("cli.auth.interactive-login")(function* (input: {
  readonly identifier?: string
  readonly code?: string
} = {}) {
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
    progress.stop(initialStep.message, 1)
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
      new Error("Authentification mAI requise pour lancer mAI Code CLI. Exécutez d’abord « mai login » ou connectez-vous via mAI Desktop."),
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
      yield* requireInteractive("An OTP verification code is required (--code <OTP> in non-interactive mode).")
      log.info(`A 6-digit verification code has been sent to ${email}.`)
      const entered: string = yield* prompt(() =>
        text({
          message: "OTP code (or type 'resend' for a new code)",
          placeholder: "123456",
          validate: (value) => {
            const cleaned = (value ?? "").trim().toLowerCase()
            if (!cleaned) return "Please enter the code sent to your email."
            if (cleaned === "resend" || cleaned === "r") return undefined
            if (!/^[a-zA-Z0-9]{4,12}$/.test(cleaned)) return "Invalid code format."
            return undefined
          },
        }),
      )
      const normalized = entered.trim()
      if (normalized.toLowerCase() === "resend" || normalized.toLowerCase() === "r") {
        const resendSpinner = spinner()
        resendSpinner.start("Resending verification code...")
        const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
        resendSpinner.stop(resend.message, resend.ok ? 0 : 1)
        if (!resend.ok) {
          const retry: boolean = yield* prompt(() =>
            confirm({ message: "Try entering an OTP code again?", initialValue: true }),
          )
          if (!retry) return yield* Effect.fail(new Error("OTP verification cancelled."))
        }
        continue
      }
      code = normalized
    }

    const otpCode: string = code
    const progress = spinner()
    progress.start("Verifying OTP code...")
    const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.verifyCode(email, otpCode))
    if (!next.ok) {
      progress.stop(next.message, 1)
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return yield* Effect.fail(new Error(next.message))
      }
      const wantsResend: boolean = yield* prompt(() =>
        confirm({ message: "Send a new OTP code by email?", initialValue: false }),
      )
      if (wantsResend) {
        const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
        log[resend.ok ? "info" : "warn"](resend.message)
      }
      continue
    }
    progress.stop("OTP code verified.")
    step = next
  }

  while (step.ok && step.status === "totp_required") {
    const challengeToken: string = step.totpChallengeToken
    let totpCode = suppliedCode
    suppliedCode = undefined

    if (!totpCode) {
      yield* requireInteractive("A 2FA TOTP code is required (--code <TOTP>).")
      const entered: string = yield* prompt(() =>
        text({
          message: "Two-factor authentication code (2FA / TOTP)",
          placeholder: "123456",
          validate: (value) => ((value ?? "").trim().length >= 6 ? undefined : "Enter the 6-digit code."),
        }),
      )
      totpCode = entered.trim()
    }

    const codeValue: string = totpCode
    const progress = spinner()
    progress.start("Vérification du code 2FA…")
    const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.client.verifyTotp(challengeToken, codeValue))
    if (!next.ok) {
      progress.stop(next.message, 1)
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

  const usage = yield* Effect.tryPromise(() => input.client.fetchUsage(step.token))
  return {
    step,
    usage: "ok" in usage && !usage.ok ? undefined : usage,
  }
})

export async function loadCliModels(
  env: Record<string, string | undefined> = process.env,
): Promise<{
  readonly models: readonly MaiModelEntry[]
  readonly fromFallback: boolean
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

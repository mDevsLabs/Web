/**
 * Socle partagé des commandes d'authentification, de garde de connexion obligatoire
 * et de compte mAI dans la CLI (handoff Desktop ou session locale 0600).
 */

import { CANCEL_SYMBOL, confirm, intro, log, outro, select, spinner, text, password } from "@clack/prompts"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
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
  registerLocalDeviceWithServer,
  sanitizeThirdPartyProviderEnv,
  sendLocalDeviceHeartbeat,
  setInMemoryMaiSessionToken,
  validateMaiSessionToken,
  type MaiAuthStepResult,
  type MaiModelEntry,
  type MaiUsageSnapshot,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import { prompt, requireInteractive } from "../../../ui/prompt"
import { MAI_CODE_VERSION } from "../../../version"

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

  // L'accès à l'interface CLI et aux ponts headless (acp) reste ouvert hors connexion ;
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

function formatCliBar(percent: number): string {
  const pct = Math.min(100, Math.max(0, Math.round(percent)))
  const width = 12
  const filled = Math.round((pct / 100) * width)
  return `[${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}] ${pct} %`
}

export function formatUsageReport(usage: MaiUsageSnapshot): string {
  const aiUsed = usage.ai?.tokensUsed ?? usage.tokensUsed
  const aiLimit = usage.ai?.limit ?? usage.limit
  const aiPercent =
    aiLimit > 0 && Number.isFinite(aiUsed)
      ? computePercent(aiUsed, aiLimit)
      : typeof usage.ai?.percent === "number"
        ? Math.min(100, Math.max(0, Math.round(usage.ai.percent)))
        : computePercent(usage.tokensUsed, usage.limit)
  const tierLabel = formatTierLabel(usage.tier)
  const imgPct = usage.images ? Math.min(100, Math.max(0, Math.round(usage.images.percent))) : 0
  const speechPct = usage.speech ? Math.min(100, Math.max(0, Math.round(usage.speech.percent))) : 0
  const storagePct = usage.storage ? Math.min(100, Math.max(0, Math.round(usage.storage.percent))) : 0

  const lines = [
    `Compte mAI : ${usage.email || usage.username || "Connecté"}`,
    ...(usage.username ? [`Nom d’utilisateur : @${usage.username}`] : []),
    `Forfait : ${tierLabel}`,
    `Utilisation de l’IA (Forfait ${tierLabel}) : ${formatCliBar(aiPercent)}`,
  ]
  const aiReset = usage.ai?.resetAt ?? usage.resetAt
  if (aiReset) lines.push(`  Réinitialisation hebdomadaire : ${aiReset}`)

  lines.push(`Génération d’images (Forfait ${tierLabel}) : ${formatCliBar(imgPct)}`)
  if (usage.images?.resetAt) lines.push(`  Réinitialisation automatique : ${usage.images.resetAt}`)

  lines.push(`Audio & Synthèse vocale (Forfait ${tierLabel}) : ${formatCliBar(speechPct)}`)
  if (usage.speech?.resetAt) lines.push(`  Réinitialisation hebdomadaire : ${usage.speech.resetAt}`)

  lines.push(`Stockage cloud : ${formatCliBar(storagePct)}`)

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

const runBrowserCliLogin = Effect.fn("cli.auth.browser-login")(function* (client: MaiAuthClient) {
  const startSpinner = spinner()
  startSpinner.start("Initialisation de la connexion via le navigateur…")
  const started = yield* Effect.tryPromise(() =>
    client.startBrowserLogin({
      deviceName: os.hostname(),
      platform: process.platform,
    }),
  )
  if (!started.ok) {
    startSpinner.stop(started.message)
    return yield* Effect.fail(new Error(started.message))
  }
  startSpinner.stop(`Code d'appareil : ${started.userCode}`)
  log.info(`Ouvrez cette URL dans votre navigateur (Google, GitHub, Passkey ou e-mail) :\n${started.verificationUrl}`)

  const waitSpinner = spinner()
  waitSpinner.start("En attente de validation dans votre navigateur…")
  const deadline = Date.now() + 5 * 60_000
  while (Date.now() < deadline) {
    yield* Effect.sleep("2 seconds")
    const polled = yield* Effect.tryPromise(() => client.pollBrowserLogin(started.pollCode))
    if (!polled.ok) {
      waitSpinner.stop(polled.message)
      return yield* Effect.fail(new Error(polled.message))
    }
    if (polled.status === "authenticated") {
      waitSpinner.stop("Connexion approuvée dans le navigateur.")
      return polled
    }
    if (polled.status === "denied") {
      waitSpinner.stop("Connexion refusée dans le navigateur.")
      return yield* Effect.fail(new Error("Connexion refusée dans le navigateur."))
    }
    if (polled.status === "expired") {
      waitSpinner.stop("La demande de connexion navigateur a expiré.")
      return yield* Effect.fail(new Error("La demande de connexion navigateur a expiré."))
    }
  }
  waitSpinner.stop("Délai d'attente dépassé.")
  return yield* Effect.fail(new Error("Délai d'attente de la connexion navigateur dépassé."))
})

export const runInteractiveCliLogin = Effect.fn("cli.auth.interactive-login")(function* (
  input: { readonly identifier?: string; readonly code?: string } = {},
) {
  yield* requireInteractive(
    "La connexion mAI requiert un terminal interactif pour saisir votre mot de passe et votre code OTP.",
  )

  intro("Connexion à votre compte mAI")
  const client = createCliAuthClient()
  const rememberedIdentifier = readLastIdentifier()

  if (!input.identifier?.trim()) {
    const loginMode = yield* prompt(() =>
      select({
        message: "Choisissez votre méthode de connexion mAI",
        options: [
          {
            value: "email" as const,
            label: "E-mail ou nom d’utilisateur",
            hint: "Mot de passe + OTP / 2FA (avec autres méthodes)",
          },
          {
            value: "browser" as const,
            label: "Navigateur (OAuth / Passkey / Web)",
            hint: "Google, GitHub, clé d’accès ou session Web existante",
          },
        ],
      }),
    )
    if (loginMode === "browser") {
      const browserAuth = yield* runBrowserCliLogin(client)
      setInMemoryMaiSessionToken(browserAuth.token)
      delete process.env.MAI_SESSION_TOKEN
      const deviceSpinner = spinner()
      deviceSpinner.start("Enregistrement de cet appareil sur votre compte mAI…")
      const deviceRegistration = yield* Effect.promise(() =>
        registerLocalDeviceWithServer({
          apiBase: client.baseUrl,
          cliVersion: MAI_CODE_VERSION,
          fetchImpl: client.fetcher,
          token: browserAuth.token,
        }),
      )
      if (deviceRegistration.ok) {
        deviceSpinner.stop(
          deviceRegistration.reassociated
            ? `Appareil synchronisé : ${deviceRegistration.device.name} (${deviceRegistration.device.id}).`
            : `Appareil enregistré : ${deviceRegistration.device.name} (${deviceRegistration.device.id}).`,
        )
      } else {
        deviceSpinner.stop(`Enregistrement d'appareil ignoré : ${deviceRegistration.message}`)
      }
      log.success(
        `Connecté en tant que ${browserAuth.email || browserAuth.username || "compte mAI"} (forfait ${browserAuth.tier}).`,
      )
      outro("Session mAI enregistrée localement (0600).")
      return {
        step: browserAuth,
        usage: undefined as MaiUsageSnapshot | undefined,
      }
    }
  }

  const identifier = input.identifier?.trim()
    ? input.identifier.trim()
    : yield* prompt(() =>
        text({
          message: "[1/2] E-mail ou nom d’utilisateur mAI",
          placeholder: "vous@exemple.com",
          initialValue: rememberedIdentifier || undefined,
          validate: (value) => ((value ?? "").trim().length > 0 ? undefined : "Champ requis."),
        }),
      ).pipe(Effect.map((v) => v.trim()))

  writeLastIdentifier(identifier)
  const secret = yield* promptHiddenPassword("[2/2] Mot de passe mAI")

  const progress = spinner()
  progress.start("Connexion à mAI…")
  const initialStep = yield* Effect.tryPromise(() => client.login(identifier, secret))
  if (!initialStep.ok) {
    progress.stop(initialStep.message)
    log.info("Mot de passe oublié ? Réinitialisez-le sur https://mai-officiel.vercel.app/login")
    return yield* Effect.fail(new Error(initialStep.message))
  }
  progress.stop(
    initialStep.status === "verification_required"
      ? `Identifiants vérifiés — Code OTP envoyé par e-mail à ${initialStep.email}.`
      : initialStep.status === "totp_required"
        ? "Identifiants vérifiés — Double authentification (2FA TOTP) requise."
        : "Identifiants vérifiés.",
  )

  const completed = yield* completeOtpAndTotp({
    client,
    initialStep,
    action: "login",
    initialCode: input.code,
    verifyCode: (email, code) => client.verifyLogin(email, code),
  })

  setInMemoryMaiSessionToken(completed.step.token)
  delete process.env.MAI_SESSION_TOKEN

  const deviceSpinner = spinner()
  deviceSpinner.start("Enregistrement de cet appareil sur votre compte mAI…")
  const deviceRegistration = yield* Effect.promise(() =>
    registerLocalDeviceWithServer({
      apiBase: client.baseUrl,
      cliVersion: MAI_CODE_VERSION,
      fetchImpl: client.fetcher,
      token: completed.step.token,
    }),
  )
  if (deviceRegistration.ok) {
    deviceSpinner.stop(
      deviceRegistration.reassociated
        ? `Appareil synchronisé : ${deviceRegistration.device.name} (${deviceRegistration.device.id}).`
        : `Appareil enregistré : ${deviceRegistration.device.name} (${deviceRegistration.device.id}).`,
    )
  } else {
    deviceSpinner.stop(`Enregistrement d'appareil ignoré : ${deviceRegistration.message}`)
  }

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
    setInMemoryMaiSessionToken(active.token)
    delete process.env.MAI_SESSION_TOKEN
    const apiBase = getMaiCodeApiBase()
    // Rafraîchit systématiquement la présence (et ré-enregistre l'appareil si
    // l'URL apiBase a changé vers une Preview ou Local) afin que mAI Web et
    // l'écran Appareils affichent immédiatement le CLI en ligne.
    void sendLocalDeviceHeartbeat({
      apiBase,
      cliVersion: MAI_CODE_VERSION,
      status: "cli_open_only",
      token: active.token,
    }).catch(() => undefined)
    return active
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return yield* Effect.fail(
      new Error(
        "Authentification mAI requise pour lancer mAICLI. Exécutez d’abord « mai login » ou connectez-vous via mAI Desktop.",
      ),
    )
  }

  log.info("Authentification requise. Connectez-vous avec votre compte mAI avant de lancer mAICLI.")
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
  const RESEND_COOLDOWN_MS = 30_000
  let lastResendAt: number | null = null

  while (step.ok && step.status === "verification_required") {
    const email: string = step.email
    let code = suppliedCode
    suppliedCode = undefined

    if (!code) {
      yield* requireInteractive(
        "Un code de vérification par e-mail (OTP) est requis (--code <OTP> en mode non interactif).",
      )
      log.info(
        `Un code de vérification à 6 chiffres a été envoyé par e-mail à ${email}. Vérifiez votre boîte de réception (et vos spams) ou tapez « renvoyer ».`,
      )
      const entered: string = yield* prompt(() =>
        text({
          message: "Code de vérification reçu par e-mail (6 chiffres, ou « renvoyer »)",
          placeholder: "123456",
          validate: (value) => {
            const cleaned = (value ?? "").replace(/[\s-]+/g, "").trim()
            const lower = cleaned.toLowerCase()
            if (!cleaned) return "Veuillez saisir le code envoyé par e-mail."
            if (lower === "resend" || lower === "renvoyer" || lower === "r") return undefined
            if (/^\d+$/.test(cleaned)) {
              return cleaned.length === 6 ? undefined : "Le code OTP doit contenir exactement 6 chiffres."
            }
            if (!/^[a-zA-Z0-9]{4,12}$/.test(cleaned)) return "Format de code invalide."
            return undefined
          },
        }),
      )
      const normalized = entered.replace(/[\s-]+/g, "").trim()
      const lower = normalized.toLowerCase()
      if (lower === "resend" || lower === "renvoyer" || lower === "r") {
        const now = Date.now()
        if (lastResendAt !== null && now - lastResendAt < RESEND_COOLDOWN_MS) {
          const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - lastResendAt)) / 1000))
          log.warn(`Veuillez patienter ${waitSec} s avant de renvoyer un nouveau code.`)
          continue
        }
        const resendSpinner = spinner()
        resendSpinner.start("Renvoi du code de vérification…")
        const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
        resendSpinner.stop(resend.message)
        if (resend.ok) {
          lastResendAt = Date.now()
        } else {
          const retry: boolean = yield* prompt(() =>
            confirm({ message: "Réessayer de saisir un code OTP ?", initialValue: true }),
          )
          if (!retry) return yield* Effect.fail(new Error("Vérification OTP annulée."))
        }
        continue
      }
      code = normalized
    }

    const otpCode: string = code.replace(/[\s-]+/g, "").trim()
    const progress = spinner()
    progress.start("Vérification du code OTP…")
    const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.verifyCode(email, otpCode))
    if (!next.ok) {
      progress.stop(next.message)
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return yield* Effect.fail(new Error(next.message))
      }
      const now = Date.now()
      if (lastResendAt === null || now - lastResendAt >= RESEND_COOLDOWN_MS) {
        const wantsResend: boolean = yield* prompt(() =>
          confirm({ message: "Envoyer un nouveau code OTP par e-mail ?", initialValue: false }),
        )
        if (wantsResend) {
          const resend = yield* Effect.tryPromise(() => input.client.resendCode(email, input.action))
          if (resend.ok) lastResendAt = Date.now()
          log[resend.ok ? "info" : "warn"](resend.message)
        }
      } else {
        const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - lastResendAt)) / 1000))
        log.warn(`Nouvel envoi disponible dans ${waitSec} s.`)
      }
      continue
    }
    progress.stop("Code OTP vérifié.")
    step = next
  }

  while (step.ok && step.status === "totp_required") {
    const challengeToken: string = step.totpChallengeToken
    const challengeEmail: string = step.email
    let totpCode = suppliedCode
    suppliedCode = undefined

    let secondFactorMode: "totp" | "email_otp" | "recovery" | "browser" = "totp"
    let challengeEmailSent = false
    let challengeEmailMasked = challengeEmail

    if (!totpCode) {
      yield* requireInteractive("Un code 2FA TOTP est requis (--code <TOTP>).")
      log.info(
        "Double authentification (2FA) requise. Saisissez le code à 6 chiffres de votre application, un code de secours, ou tapez « autres » pour utiliser d’autres méthodes (e-mail, navigateur OAuth / Passkey).",
      )
    }

    while (step.ok && step.status === "totp_required") {
      if (secondFactorMode === "browser") {
        step = yield* runBrowserCliLogin(input.client)
        break
      }

      if (secondFactorMode === "email_otp") {
        if (!challengeEmailSent) {
          const sendSpinner = spinner()
          sendSpinner.start("Envoi d’un code de vérification par e-mail…")
          const sent = yield* Effect.tryPromise(() => input.client.sendChallengeEmailOtp(challengeToken))
          sendSpinner.stop(sent.message)
          if (sent.ok) {
            challengeEmailSent = true
            challengeEmailMasked = sent.emailMasked
          } else {
            secondFactorMode = "totp"
            continue
          }
        }

        const enteredEmailCode: string = yield* prompt(() =>
          text({
            message: `Code reçu par e-mail à ${challengeEmailMasked} (6 chiffres, « renvoyer » ou « autres »)`,
            placeholder: "123456",
            validate: (value) => {
              const cleaned = (value ?? "").replace(/[\s-]+/g, "").trim()
              const lower = cleaned.toLowerCase()
              if (!cleaned) return "Veuillez saisir le code reçu par e-mail."
              if (
                lower === "renvoyer" ||
                lower === "resend" ||
                lower === "r" ||
                lower === "autres" ||
                lower === "autre"
              ) {
                return undefined
              }
              return /^\d{6}$/.test(cleaned) ? undefined : "Le code doit contenir exactement 6 chiffres."
            },
          }),
        )

        const normalizedEmailCode = enteredEmailCode.replace(/[\s-]+/g, "").trim()
        const lowerEmail = normalizedEmailCode.toLowerCase()
        if (lowerEmail === "autres" || lowerEmail === "autre") {
          secondFactorMode = yield* prompt(() =>
            select({
              message: "Autres méthodes de connexion",
              options: [
                { value: "email_otp" as const, label: "Code par e-mail", hint: challengeEmailMasked },
                { value: "totp" as const, label: "Application d’authentification (TOTP)", hint: "6 chiffres" },
                { value: "recovery" as const, label: "Code de récupération à usage unique" },
                { value: "browser" as const, label: "Navigateur (OAuth / Passkey / Web)" },
              ],
            }),
          )
          continue
        }
        if (lowerEmail === "renvoyer" || lowerEmail === "resend" || lowerEmail === "r") {
          const sendSpinner = spinner()
          sendSpinner.start("Renvoi du code par e-mail…")
          const resent = yield* Effect.tryPromise(() => input.client.sendChallengeEmailOtp(challengeToken))
          sendSpinner.stop(resent.message)
          continue
        }

        const verifySpinner = spinner()
        verifySpinner.start("Vérification du code par e-mail…")
        const nextEmail: MaiAuthStepResult = yield* Effect.tryPromise(() =>
          input.client.verifyChallengeEmailOtp(challengeToken, normalizedEmailCode),
        )
        if (!nextEmail.ok) {
          verifySpinner.stop(nextEmail.message)
          continue
        }
        verifySpinner.stop("Connexion confirmée par e-mail.")
        step = nextEmail
        break
      }

      let codeValue = totpCode
      totpCode = undefined
      if (!codeValue) {
        const entered: string = yield* prompt(() =>
          text({
            message:
              secondFactorMode === "recovery"
                ? "Code de récupération à usage unique (ou « autres »)"
                : "Code TOTP à 6 chiffres, code de secours, ou « autres »",
            placeholder: secondFactorMode === "recovery" ? "XXXXX-XXXXX-XXXXX-..." : "123456",
            validate: (value) => {
              const trimmed = (value ?? "").trim()
              const lower = trimmed.toLowerCase()
              if (lower === "autres" || lower === "autre" || lower === "email") return undefined
              const compact = trimmed.replace(/[\s-]+/g, "")
              return compact.length >= 6
                ? undefined
                : "Saisissez le code à 6 chiffres (TOTP), un code de secours, ou « autres »."
            },
          }),
        )
        const lower = entered.trim().toLowerCase()
        if (lower === "autres" || lower === "autre" || lower === "email") {
          secondFactorMode =
            lower === "email"
              ? "email_otp"
              : yield* prompt(() =>
                  select({
                    message: "Autres méthodes de connexion",
                    options: [
                      {
                        value: "email_otp" as const,
                        label: "Recevoir un code par e-mail",
                        hint: challengeEmailMasked,
                      },
                      {
                        value: "totp" as const,
                        label: "Application d’authentification (TOTP)",
                        hint: "Code à 6 chiffres",
                      },
                      { value: "recovery" as const, label: "Code de récupération à usage unique" },
                      {
                        value: "browser" as const,
                        label: "Se connecter via le navigateur (OAuth / Passkey)",
                      },
                    ],
                  }),
                )
          continue
        }
        codeValue = entered.replace(/[\s-]+/g, "").trim()
      }

      const progress = spinner()
      progress.start("Vérification du code 2FA…")
      const next: MaiAuthStepResult = yield* Effect.tryPromise(() => input.client.verifyTotp(challengeToken, codeValue))
      if (!next.ok) {
        progress.stop(next.message)
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
          return yield* Effect.fail(new Error(next.message))
        }
        const wantsOther: boolean = yield* prompt(() =>
          confirm({
            message: "Utiliser une autre méthode de connexion (code par e-mail, navigateur…)?",
            initialValue: false,
          }),
        )
        if (wantsOther) {
          secondFactorMode = yield* prompt(() =>
            select({
              message: "Autres méthodes de connexion",
              options: [
                {
                  value: "email_otp" as const,
                  label: "Recevoir un code par e-mail",
                  hint: challengeEmailMasked,
                },
                { value: "totp" as const, label: "Réessayer le code TOTP (6 chiffres)" },
                { value: "recovery" as const, label: "Code de récupération à usage unique" },
                { value: "browser" as const, label: "Se connecter via le navigateur (OAuth / Passkey)" },
              ],
            }),
          )
        }
        continue
      }
      progress.stop("Vérification 2FA terminée.")
      step = next
      break
    }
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

function resolveIdentifierCacheFile(): string {
  const dir = process.env.MAI_SESSION_FILE?.trim()
    ? path.dirname(path.resolve(process.env.MAI_SESSION_FILE.trim()))
    : path.join(
        process.env.XDG_DATA_HOME?.trim() || path.join(process.env.HOME?.trim() || os.homedir(), ".local", "share"),
        "mai",
      )
  return path.join(dir, "last-identifier.txt")
}

function readLastIdentifier(): string {
  try {
    return readFileSync(resolveIdentifierCacheFile(), "utf8").trim()
  } catch {
    return ""
  }
}

function writeLastIdentifier(identifier: string): void {
  const cleaned = identifier.trim()
  if (!cleaned) return
  try {
    const file = resolveIdentifierCacheFile()
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, cleaned, "utf8")
  } catch {
    // Écriture non bloquante : l'absence de cache d'identifiant n'empêche pas la connexion.
  }
}

async function readPasswordWithToggle(message: string): Promise<string | typeof CANCEL_SYMBOL> {
  if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== "function") {
    return password({
      message,
      mask: "•",
      validate: (value) => ((value ?? "").length >= 1 ? undefined : "Mot de passe requis."),
    })
  }

  return new Promise<string | typeof CANCEL_SYMBOL>((resolve) => {
    let buffer = ""
    let revealed = false
    let errMsg = ""
    const stdin = process.stdin
    const stdout = process.stdout
    const wasRaw = stdin.isRaw ?? false

    const renderLine = () => {
      const display =
        buffer.length === 0
          ? "\x1b[2m(Tab ou Ctrl+R pour afficher/masquer)\x1b[0m"
          : revealed
            ? buffer
            : "•".repeat(Array.from(buffer).length)
      const badge = revealed ? "\x1b[36m[visible]\x1b[0m" : "\x1b[2m[masqué]\x1b[0m"
      const errSuffix = errMsg ? ` \x1b[31m(${errMsg})\x1b[0m` : ""
      stdout.write(`\r\x1b[K◆  ${message} ${badge} : ${display}${errSuffix}`)
    }

    const cleanup = () => {
      stdin.off("data", onData)
      try {
        stdin.setRawMode(wasRaw)
      } catch {
        // Ignore si le flux est déjà fermé.
      }
      stdin.pause()
    }

    const finish = (result: string | typeof CANCEL_SYMBOL, finalPreview: string) => {
      cleanup()
      stdout.write(`\r\x1b[K◇  ${message} : ${finalPreview}\n`)
      resolve(result)
    }

    const onData = (chunk: Buffer | string) => {
      const raw = typeof chunk === "string" ? chunk : chunk.toString("utf8")
      // Annulation explicite sur Ctrl+C ou touche Échap isolée (hors séquences ANSI/paste).
      if (raw === "\u001b") {
        finish(CANCEL_SYMBOL, "\x1b[2mAnnulé\x1b[0m")
        return
      }
      const cleaned = raw.replace(/\u001b\[200~|\u001b\[201~/g, "")
      if (cleaned.startsWith("\u001b")) return

      for (const ch of cleaned) {
        if (ch === "\u0003") {
          finish(CANCEL_SYMBOL, "\x1b[2mAnnulé\x1b[0m")
          return
        }
        if (ch === "\r" || ch === "\n") {
          if (buffer.length === 0) {
            errMsg = "Mot de passe requis."
            renderLine()
            return
          }
          finish(buffer, "•".repeat(Math.min(16, Array.from(buffer).length)))
          return
        }
        if (ch === "\t" || ch === "\u0012") {
          revealed = !revealed
          renderLine()
          continue
        }
        if (ch === "\u007f" || ch === "\b") {
          const chars = Array.from(buffer)
          if (chars.length > 0) {
            chars.pop()
            buffer = chars.join("")
          }
          errMsg = ""
          renderLine()
          continue
        }
        if (ch.charCodeAt(0) < 32) continue
        errMsg = ""
        buffer += ch
        renderLine()
      }
    }

    stdin.resume()
    stdin.setRawMode(true)
    renderLine()
    stdin.on("data", onData)
  })
}

export function promptHiddenPassword(message: string) {
  return prompt(() => readPasswordWithToggle(message))
}

export function validateUsernameInput(value: string | undefined): string | undefined {
  const cleaned = (value ?? "").trim().toLowerCase()
  if (!USERNAME_PATTERN.test(cleaned)) {
    return "Doit contenir 2 à 30 caractères [a-z0-9_], avec au moins une lettre ou « _ » (uniquement des chiffres interdit)."
  }
  return undefined
}

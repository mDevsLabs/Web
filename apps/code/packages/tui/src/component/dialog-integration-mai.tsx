import { createMemo, createSignal, onMount, Show } from "solid-js"
import { useData } from "../context/data"
import { useClient } from "../context/client"
import { useLocation } from "../context/location"
import { useStorageOptional } from "../context/storage"
import { useTheme } from "../context/theme"
import { useDialog } from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"

import { CANCELLED, type OnIntegrationConnected } from "./dialog-integration-form"

export type MaiServerStatus = {
  authenticated: boolean
  email: string | null
  username: string | null
  tier: string | null
  apiBase: string
  source: "handoff" | "session" | "none"
}

export type MaiServerUsage = {
  ok: boolean
  tier?: string
  tokensUsed?: number
  limit?: number
  resetAt?: string
  message?: string
  ai?: { percent?: number; resetAt?: string | null }
  images?: { dailyLimit?: number; percent?: number; resetAt?: string | null } | null
  speech?: { limit?: number; percent?: number; resetAt?: string | null } | null
}

export function DialogMaiAccount(props: {
  onConnected?: OnIntegrationConnected
  onAuthChange?: (authenticated: boolean) => void
}) {
  const client = useClient()
  const data = useData()
  const currentLocation = useLocation()
  const storage = useStorageOptional()
  const dialog = useDialog()
  const toast = useToast()
  const location = currentLocation.ref ?? data.location.default()
  const authCache = storage?.store<{ lastIdentifier: string }>("mai-auth", {
    initial: { lastIdentifier: "" },
  })

  const [status, setStatus] = createSignal<MaiServerStatus | null>(null)
  const [usage, setUsage] = createSignal<MaiServerUsage | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [statusError, setStatusError] = createSignal<string | undefined>()
  const [usageError, setUsageError] = createSignal<string | undefined>()
  const dialogTheme = useTheme().surface("dialog")

  const request = async <T extends Record<string, unknown>>(
    pathname: string,
    init: RequestInit = {},
  ): Promise<T & { ok?: boolean; status?: number; code?: string; message?: string }> => {
    const base = (client.url ?? "").replace(/\/+$/, "")
    if (!base) {
      return {
        ok: false,
        status: 503,
        code: "server_unavailable",
        message: "Serveur local mAI indisponible. Vérifiez qu'il est démarré.",
      } as T & { ok: false; status: number; code: string; message: string }
    }
    const headers = new Headers(client.headers)
    headers.set("Accept", "application/json")
    if (init.body) headers.set("Content-Type", "application/json")

    let res: Response
    try {
      res = await fetch(`${base}${pathname}`, { ...init, headers })
    } catch (err) {
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: `Impossible de joindre le serveur local mAI : ${errorMessage(err)}`,
      } as T & { ok: false; status: number; code: string; message: string }
    }

    const raw = await res.text().catch(() => "")
    let parsed: Record<string, unknown> = {}
    let invalidJson = false
    if (raw.trim()) {
      try {
        const json = JSON.parse(raw) as unknown
        if (json && typeof json === "object" && !Array.isArray(json)) {
          parsed = json as Record<string, unknown>
        } else {
          invalidJson = true
        }
      } catch {
        parsed = {}
        invalidJson = true
      }
    }

    const ok = res.ok && !invalidJson && parsed.ok !== false
    if (!ok && (typeof parsed.message !== "string" || !parsed.message.trim())) {
      parsed = {
        ...parsed,
        ok: false,
        status: typeof parsed.status === "number" ? parsed.status : res.status,
        message:
          res.ok && invalidJson
            ? "Réponse invalide du serveur mAI local (contenu non JSON). Redémarrez le CLI si le problème persiste."
            : `Erreur du serveur mAI (HTTP ${res.status}). Réessayez ou vérifiez votre connexion.`,
      }
    } else if (parsed.ok === undefined) {
      parsed = { ...parsed, ok, status: res.status }
    }

    return parsed as T & { ok?: boolean; status?: number; code?: string; message?: string }
  }

  const reopenAccountMenu = (err?: string) => {
    dialog.replace(() => <DialogMaiAccount onConnected={props.onConnected} onAuthChange={props.onAuthChange} />)
    if (err) toast.show({ variant: "error", message: err })
  }

  const refresh = async () => {
    setLoading(true)
    setStatusError(undefined)
    setUsageError(undefined)
    try {
      const current = await request<MaiServerStatus & Record<string, unknown>>("/mai-auth/status")
      if (current.ok === false || typeof current.authenticated !== "boolean") {
        setStatus(null)
        setUsage(null)
        setStatusError(current.message ?? "Impossible de vérifier l'état du compte mAI.")
        return
      }
      setStatus(current)
      props.onAuthChange?.(current.authenticated)
      if (current.authenticated) {
        const currentUsage = await request<MaiServerUsage & Record<string, unknown>>("/mai-auth/usage")
        if (currentUsage.ok) {
          setUsage(currentUsage)
          setUsageError(undefined)
        } else if (currentUsage.requiresRelogin) {
          setUsage(currentUsage)
          setUsageError(currentUsage.message ?? "Votre session mAI a expiré. Veuillez vous reconnecter.")
        } else {
          // Ne pas bloquer ou alarmer l'utilisateur hors ligne tant que la session locale est valide.
          setUsage({ ...currentUsage, message: "Quota indisponible hors ligne" })
          setUsageError(undefined)
        }
      } else {
        setUsage(null)
      }
    } catch (err) {
      setStatus(null)
      setUsage(null)
      setStatusError(`Erreur lors du chargement du compte mAI : ${errorMessage(err)}`)
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
  })

  // Maintient la boîte de dialogue ouverte pendant la requête réseau et affiche toute erreur inline.
  const openStepPrompt = <T,>(opts: {
    title: string
    subtitle?: string
    description?: () => string | undefined
    placeholder: string
    value?: string
    secret?: boolean
    busyText?: string
    secondaryButton?: {
      label: string
      bind?: string
      resolveValue: T
    }
    validate?: (value: string) => string | undefined
    onSubmit: (
      value: string,
      controls: { setError: (message: string) => void; setNotice: (message: string | undefined) => void },
    ) => Promise<{ done: true; value: T } | { done: false }>
  }) =>
    new Promise<T | typeof CANCELLED>((resolve) => {
      let settled = false
      dialog.replace(
        () => {
          const promptTheme = useTheme().surface("dialog")
          const [busy, setBusy] = createSignal(false)
          const [stepError, setStepError] = createSignal<string | undefined>()
          const [notice, setNotice] = createSignal<string | undefined>()

          return (
            <DialogPrompt
              title={opts.title}
              subtitle={opts.subtitle}
              placeholder={opts.placeholder}
              value={opts.value}
              secret={opts.secret}
              busy={busy()}
              busyText={opts.busyText}
              error={stepError()}
              validate={opts.validate}
              secondaryButton={(() => {
                const secondary = opts.secondaryButton
                if (!secondary) return undefined
                return {
                  label: secondary.label,
                  bind: secondary.bind,
                  onTrigger: () => {
                    if (busy() || settled) return
                    settled = true
                    resolve(secondary.resolveValue)
                  },
                }
              })()}
              description={() => {
                const desc = opts.description?.()
                const info = notice()
                if (!desc && !info) return undefined
                return (
                  <box gap={1}>
                    <Show when={desc}>
                      {(text) => (
                        <text fg={promptTheme.text.muted} wrapMode="word">
                          {text()}
                        </text>
                      )}
                    </Show>
                    <Show when={info}>
                      {(text) => (
                        <text fg={promptTheme.text.feedback.success.base} wrapMode="word">
                          {text()}
                        </text>
                      )}
                    </Show>
                  </box>
                )
              }}
              onConfirm={(raw) => {
                if (busy()) return
                setBusy(true)
                setStepError(undefined)
                void opts
                  .onSubmit(raw, {
                    setError: (msg) => setStepError(msg),
                    setNotice: (msg) => setNotice(msg),
                  })
                  .then((outcome) => {
                    if (outcome.done) {
                      settled = true
                      resolve(outcome.value)
                    }
                  })
                  .catch((err) => {
                    setStepError(errorMessage(err))
                  })
                  .finally(() => {
                    setBusy(false)
                  })
              }}
              onCancel={() => {
                if (busy() || settled) return
                settled = true
                resolve(CANCELLED)
              }}
            />
          )
        },
        () => {
          if (!settled) resolve(CANCELLED)
        },
      )
    })

  type AuthStepPayload = {
    ok?: boolean
    status?: string
    email?: string
    totpChallengeToken?: string
    message?: string
  }

  type VerificationMethodsResponse = {
    ok?: boolean
    email?: string
    emailMasked?: string
    methods?: {
      browser?: { available?: boolean }
      emailOtp?: { available?: boolean }
      recoveryCode?: { available?: boolean; remainingCount?: number }
      totp?: { available?: boolean }
    }
    message?: string
  }

  type BrowserLoginStartPayload = {
    ok?: boolean
    pollCode?: string
    userCode?: string
    verificationUrl?: string
    expiresAt?: string
    message?: string
  }

  const startBrowserLoginFlow = async (): Promise<boolean> => {
    const started = await request<BrowserLoginStartPayload>("/mai-auth/browser/start", {
      method: "POST",
      body: JSON.stringify({}),
    })
    if (!started.ok || !started.pollCode || !started.verificationUrl) {
      reopenAccountMenu(started.message ?? "Impossible de démarrer la connexion par navigateur.")
      return false
    }

    const verificationUrl = started.verificationUrl
    const userCode = started.userCode ?? ""
    const pollCode = started.pollCode

    const outcome = await new Promise<AuthStepPayload | typeof CANCELLED>((resolve) => {
      let settled = false
      let stopped = false

      const finish = (value: AuthStepPayload | typeof CANCELLED) => {
        if (settled) return
        settled = true
        stopped = true
        resolve(value)
      }

      const pollLoop = async () => {
        while (!stopped) {
          await new Promise((r) => setTimeout(r, 2000))
          if (stopped) return
          const res = await request<AuthStepPayload>("/mai-auth/browser/poll", {
            method: "POST",
            body: JSON.stringify({ pollCode }),
          })
          if (stopped) return
          if (res.ok && res.status === "authenticated") {
            finish(res)
            return
          }
          if (res.status === "expired" || res.status === "denied") {
            finish({
              ok: false,
              message:
                res.status === "denied"
                  ? "Connexion refusée dans le navigateur."
                  : "Le délai de connexion par navigateur a expiré.",
            })
            return
          }
        }
      }

      void pollLoop()

      dialog.replace(
        () => (
          <DialogSelect
            title="Connexion via le navigateur (OAuth / Passkey)"
            description={`Ouvrez cette page dans votre navigateur pour vous connecter (Google, GitHub, Passkey, e-mail) et approuver le code ${userCode} :\n${verificationUrl}`}
            options={[
              {
                title: "En attente de validation dans le navigateur…",
                value: "waiting",
                description: `Code d'appareil : ${userCode}`,
                disabled: true,
              },
              {
                title: "Annuler et revenir au menu",
                value: "cancel",
                onSelect: () => finish(CANCELLED),
              },
            ]}
          />
        ),
        () => finish(CANCELLED),
      )
    })

    if (outcome === CANCELLED) {
      reopenAccountMenu()
      return false
    }
    if (!outcome.ok || outcome.status !== "authenticated") {
      reopenAccountMenu(outcome.message ?? "La connexion par navigateur n'a pas abouti.")
      return false
    }
    props.onAuthChange?.(true)
    finishAuthentication()
    return true
  }

  type SecondFactorMode = "totp" | "email_otp" | "recovery" | "browser"

  const openVerificationMethodChooser = async (input: {
    challengeToken: string
    fallbackEmail: string
    currentMode: SecondFactorMode
  }): Promise<SecondFactorMode | typeof CANCELLED> => {
    const methodsRes = await request<VerificationMethodsResponse>("/mai-auth/verification/methods", {
      method: "POST",
      body: JSON.stringify({ totpChallengeToken: input.challengeToken }),
    })
    const maskedEmail = methodsRes.emailMasked || methodsRes.email || input.fallbackEmail
    const recoveryCount = methodsRes.methods?.recoveryCode?.remainingCount ?? 0

    return await new Promise<SecondFactorMode | typeof CANCELLED>((resolve) => {
      let settled = false
      const pick = (mode: SecondFactorMode | typeof CANCELLED) => {
        if (settled) return
        settled = true
        resolve(mode)
      }

      dialog.replace(
        () => (
          <DialogSelect
            title="Autres méthodes de connexion"
            description={`Choisissez comment confirmer votre identité pour ${maskedEmail}`}
            options={[
              {
                title: "Recevoir un code par e-mail",
                value: "email_otp",
                description: `Envoyer un code à 6 chiffres à ${maskedEmail}`,
                onSelect: () => pick("email_otp"),
              },
              {
                title: "Application d'authentification (2FA TOTP)",
                value: "totp",
                description: "Saisir le code à 6 chiffres (Google Authenticator, Authy, 1Password…)",
                onSelect: () => pick("totp"),
              },
              {
                title: "Code de récupération à usage unique",
                value: "recovery",
                description:
                  recoveryCount > 0
                    ? `${recoveryCount} code(s) de secours disponible(s)`
                    : "Saisir l'un de vos codes de secours",
                onSelect: () => pick("recovery"),
              },
              {
                title: "Se connecter via le navigateur (OAuth / Passkey)",
                value: "browser",
                description: "Google, GitHub, clé d'accès (Passkey) ou vérification Web",
                onSelect: () => pick("browser"),
              },
              {
                title: "Retour",
                value: "back",
                onSelect: () => pick(input.currentMode),
              },
            ]}
          />
        ),
        () => pick(input.currentMode),
      )
    })
  }

  const finishAuthentication = () => {
    toast.show({ variant: "success", message: "Compte mAI connecté" })
    // Fermer immédiatement la fenêtre de connexion sans bloquer sur le rechargement du catalogue.
    if (props.onConnected) props.onConnected("mai")
    else dialog.clear()
    void client.api.location
      .reload()
      .then(() => {
        data.location.model.invalidate(location)
        data.location.provider.invalidate(location)
        data.location.mcp.server.invalidate(location)
        data.location.mcp.resource.invalidate(location)
        data.location.skill.invalidate(location)
        return Promise.all([
          data.location.model.sync(location),
          data.location.provider.sync(location),
          data.location.mcp.server.sync(location),
          data.location.mcp.resource.sync(location),
          data.location.skill.sync(location),
        ])
      })
      .catch(() => undefined)
  }

  const completeOtpAndTotpFlow = async (input: {
    initialStep: AuthStepPayload
    fallbackEmail: string
    action: "login" | "register"
    verifyOtp: (email: string, code: string) => Promise<AuthStepPayload>
  }): Promise<boolean> => {
    let step = input.initialStep
    const RESEND_COOLDOWN_MS = 30_000
    let lastResendAt: number | null = null

    if (step.status === "verification_required") {
      const targetEmail = step.email ?? input.fallbackEmail
      const nextStep = await openStepPrompt<AuthStepPayload>({
        title: "Code de vérification par e-mail (3/3)",
        subtitle: `Code envoyé par e-mail à ${targetEmail}`,
        description: () =>
          "Consultez votre boîte de réception (et vos spams), saisissez le code à 6 chiffres (espaces acceptés) ou tapez « renvoyer ».",
        placeholder: "123456",
        busyText: "Vérification du code OTP…",
        validate: (raw) => {
          const lower = raw.trim().toLowerCase()
          if (!lower) return "Veuillez saisir le code reçu par e-mail."
          if (lower === "renvoyer" || lower === "resend" || lower === "r") return undefined
          const compact = raw.replace(/\s+/g, "").trim()
          if (!/^\d{6}$/.test(compact)) {
            return "Le code OTP doit contenir exactement 6 chiffres (ou « renvoyer »)."
          }
          return undefined
        },
        onSubmit: async (raw, { setError, setNotice }) => {
          const compact = raw.replace(/[\s-]+/g, "").trim()
          const lower = compact.toLowerCase()
          if (lower === "renvoyer" || lower === "resend" || lower === "r") {
            setNotice(undefined)
            const now = Date.now()
            if (lastResendAt !== null && now - lastResendAt < RESEND_COOLDOWN_MS) {
              const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - lastResendAt)) / 1000))
              setError(`Veuillez patienter ${waitSec} s avant de renvoyer un nouveau code.`)
              return { done: false }
            }
            const resend = await request<{ ok?: boolean; message?: string }>("/mai-auth/resend-code", {
              method: "POST",
              body: JSON.stringify({ email: targetEmail, action: input.action }),
            })
            if (!resend.ok) {
              setError(resend.message ?? "Impossible de renvoyer le code OTP.")
              return { done: false }
            }
            lastResendAt = Date.now()
            setNotice(resend.message ?? `Un nouveau code a été envoyé à ${targetEmail}.`)
            return { done: false }
          }

          const verified = await input.verifyOtp(targetEmail, compact)
          if (!verified.ok) {
            setError(verified.message ?? "Code OTP invalide ou expiré. Vérifiez le code ou tapez « renvoyer ».")
            return { done: false }
          }
          return { done: true, value: verified }
        },
      })

      if (nextStep === CANCELLED) {
        reopenAccountMenu()
        return false
      }
      step = nextStep
    }

    if (step.status === "totp_required" && step.totpChallengeToken) {
      const challengeToken = step.totpChallengeToken
      const SWITCH_METHODS = { __switchMethods: true as const }
      type TotpStepOutcome = AuthStepPayload | typeof SWITCH_METHODS

      let mode: SecondFactorMode = "totp"
      let emailOtpSent = false
      let emailMaskedLabel = step.email ?? input.fallbackEmail
      let lastChallengeEmailResendAt: number | null = null

      while (true) {
        if (mode === "browser") {
          return await startBrowserLoginFlow()
        }

        if (mode === "email_otp") {
          if (!emailOtpSent) {
            const sent = await request<{
              ok?: boolean
              emailMasked?: string
              message?: string
            }>("/mai-auth/verification/email/send", {
              method: "POST",
              body: JSON.stringify({ totpChallengeToken: challengeToken }),
            })
            if (sent.ok) {
              emailOtpSent = true
              lastChallengeEmailResendAt = Date.now()
              if (sent.emailMasked) emailMaskedLabel = sent.emailMasked
              toast.show({
                variant: "success",
                message: sent.message ?? `Code envoyé par e-mail à ${emailMaskedLabel}.`,
              })
            } else {
              toast.show({
                variant: "error",
                message: sent.message ?? "Impossible d'envoyer le code par e-mail.",
              })
            }
          }

          const emailStep = await openStepPrompt<TotpStepOutcome>({
            title: "Code de vérification par e-mail",
            subtitle: `Code envoyé à ${emailMaskedLabel}`,
            description: () =>
              "Saisissez le code à 6 chiffres reçu par e-mail, tapez « renvoyer », ou appuyez sur Ctrl+O pour changer de méthode.",
            placeholder: "123456",
            busyText: "Vérification du code par e-mail…",
            secondaryButton: {
              label: "Autres méthodes",
              bind: "ctrl+o",
              resolveValue: SWITCH_METHODS,
            },
            validate: (raw) => {
              const lower = raw.trim().toLowerCase()
              if (!lower) return "Veuillez saisir le code reçu par e-mail."
              if (
                lower === "renvoyer" ||
                lower === "resend" ||
                lower === "r" ||
                lower === "autres" ||
                lower === "autre"
              ) {
                return undefined
              }
              const compact = raw.replace(/[\s-]+/g, "").trim()
              if (!/^\d{6}$/.test(compact)) {
                return "Le code doit contenir exactement 6 chiffres (ou « renvoyer »)."
              }
              return undefined
            },
            onSubmit: async (raw, { setError, setNotice }) => {
              const lower = raw.trim().toLowerCase()
              if (lower === "autres" || lower === "autre") {
                return { done: true, value: SWITCH_METHODS }
              }
              if (lower === "renvoyer" || lower === "resend" || lower === "r") {
                setNotice(undefined)
                const now = Date.now()
                if (lastChallengeEmailResendAt !== null && now - lastChallengeEmailResendAt < 60_000) {
                  const waitSec = Math.max(1, Math.ceil((60_000 - (now - lastChallengeEmailResendAt)) / 1000))
                  setError(`Veuillez patienter ${waitSec} s avant de demander un nouveau code.`)
                  return { done: false }
                }
                const resend = await request<{ ok?: boolean; message?: string }>("/mai-auth/verification/email/send", {
                  method: "POST",
                  body: JSON.stringify({ totpChallengeToken: challengeToken }),
                })
                if (!resend.ok) {
                  setError(resend.message ?? "Impossible de renvoyer le code par e-mail.")
                  return { done: false }
                }
                lastChallengeEmailResendAt = Date.now()
                emailOtpSent = true
                setNotice(resend.message ?? `Un nouveau code a été envoyé à ${emailMaskedLabel}.`)
                return { done: false }
              }

              const compact = raw.replace(/[\s-]+/g, "").trim()
              const verified = await request<AuthStepPayload>("/mai-auth/verification/email/verify", {
                method: "POST",
                body: JSON.stringify({ totpChallengeToken: challengeToken, code: compact }),
              })
              if (!verified.ok) {
                setError(verified.message ?? "Code de vérification invalide ou expiré.")
                return { done: false }
              }
              return { done: true, value: verified }
            },
          })

          if (emailStep === CANCELLED) {
            reopenAccountMenu()
            return false
          }
          if ("__switchMethods" in emailStep) {
            const chosen = await openVerificationMethodChooser({
              challengeToken,
              fallbackEmail: emailMaskedLabel,
              currentMode: mode,
            })
            if (chosen === CANCELLED) {
              reopenAccountMenu()
              return false
            }
            mode = chosen
            continue
          }
          step = emailStep
          break
        }

        const isRecovery = mode === "recovery"
        const nextStep = await openStepPrompt<TotpStepOutcome>({
          title: isRecovery ? "Code de récupération (2FA)" : "Double authentification (2FA TOTP)",
          subtitle: isRecovery
            ? "Saisissez l'un de vos codes de récupération à usage unique"
            : "Utilisez votre application d'authentification ou choisissez « Autres méthodes » (Ctrl+O)",
          description: () =>
            isRecovery
              ? "Saisissez un code de récupération (lettres, chiffres et tirets) ou appuyez sur Ctrl+O pour d'autres méthodes."
              : "Saisissez le code TOTP à 6 chiffres (Google Authenticator, Authy, 1Password…) ou un code de secours. Appuyez sur Ctrl+O (ou tapez « autres ») pour recevoir un code par e-mail.",
          placeholder: isRecovery ? "XXXXX-XXXXX-XXXXX-..." : "123456",
          busyText: "Vérification du code 2FA…",
          secondaryButton: {
            label: "Autres méthodes",
            bind: "ctrl+o",
            resolveValue: SWITCH_METHODS,
          },
          validate: (raw) => {
            const trimmed = raw.trim()
            const lower = trimmed.toLowerCase()
            if (!trimmed) {
              return isRecovery
                ? "Veuillez saisir un code de récupération."
                : "Veuillez saisir votre code 2FA ou un code de secours."
            }
            if (lower === "autres" || lower === "autre" || lower === "email") return undefined
            const compact = trimmed.replace(/[\s-]+/g, "")
            if (!isRecovery && /^\d{6}$/.test(compact)) return undefined
            if (/^[a-zA-Z0-9]{8,64}$/.test(compact) && !/^\d+$/.test(compact)) {
              return undefined
            }
            return isRecovery
              ? "Saisissez un code de récupération valide (lettres, chiffres et tirets)."
              : "Saisissez exactement 6 chiffres (TOTP), un code de récupération, ou « autres »."
          },
          onSubmit: async (raw, { setError }) => {
            const lower = raw.trim().toLowerCase()
            if (lower === "autres" || lower === "autre" || lower === "email") {
              return { done: true, value: SWITCH_METHODS }
            }
            const compact = raw.replace(/[\s-]+/g, "").trim()
            const verified = await request<AuthStepPayload>("/mai-auth/verify-totp", {
              method: "POST",
              body: JSON.stringify({ totpChallengeToken: challengeToken, code: compact }),
            })
            if (!verified.ok) {
              setError(verified.message ?? "Code 2FA invalide ou expiré.")
              return { done: false }
            }
            return { done: true, value: verified }
          },
        })

        if (nextStep === CANCELLED) {
          reopenAccountMenu()
          return false
        }
        if ("__switchMethods" in nextStep) {
          const chosen = await openVerificationMethodChooser({
            challengeToken,
            fallbackEmail: emailMaskedLabel,
            currentMode: mode,
          })
          if (chosen === CANCELLED) {
            reopenAccountMenu()
            return false
          }
          mode = chosen
          continue
        }
        step = nextStep
        break
      }
    }

    if (!step.ok || step.status !== "authenticated") {
      reopenAccountMenu(step.message ?? "L'authentification mAI n'a pas pu aboutir.")
      return false
    }

    props.onAuthChange?.(true)
    finishAuthentication()
    return true
  }

  const startLoginFlow = async () => {
    let savedIdentifier = authCache?.[0].lastIdentifier ?? ""

    while (true) {
      const enteredIdentifier = await openStepPrompt<string>({
        title: "Connexion mAI (1/3)",
        subtitle: "Saisissez votre adresse e-mail ou votre nom d'utilisateur mAI",
        description: () => (savedIdentifier ? `Dernier identifiant mémorisé : ${savedIdentifier}` : undefined),
        placeholder: "vous@exemple.com",
        value: savedIdentifier,
        validate: (raw) => (raw.trim() ? undefined : "L'identifiant ou l'adresse e-mail est requis."),
        onSubmit: async (raw) => ({ done: true, value: raw.trim() }),
      })
      if (enteredIdentifier === CANCELLED) {
        reopenAccountMenu()
        return
      }
      savedIdentifier = enteredIdentifier
      void authCache?.[1]((draft) => {
        draft.lastIdentifier = enteredIdentifier
      })

      const step1 = await openStepPrompt<AuthStepPayload>({
        title: "Mot de passe mAI (2/3)",
        subtitle: `Compte : ${savedIdentifier}`,
        description: () =>
          "Ctrl+R : afficher/masquer • Échap : modifier l'identifiant\nMot de passe oublié ? https://mai-officiel.vercel.app/login",
        placeholder: "••••••••••••",
        secret: true,
        busyText: "Vérification des identifiants mAI…",
        validate: (raw) => (raw.length > 0 ? undefined : "Le mot de passe est requis."),
        onSubmit: async (raw, { setError }) => {
          // Ne jamais modifier ni trimmer le mot de passe saisi par l'utilisateur.
          const res = await request<AuthStepPayload>("/mai-auth/login", {
            method: "POST",
            body: JSON.stringify({ identifier: savedIdentifier, password: raw }),
          })
          if (!res.ok) {
            setError(res.message ?? "Identifiants mAI incorrects.")
            return { done: false }
          }
          return { done: true, value: res }
        },
      })

      if (step1 === CANCELLED) {
        continue
      }

      await completeOtpAndTotpFlow({
        initialStep: step1,
        fallbackEmail: savedIdentifier,
        action: "login",
        verifyOtp: (email, code) =>
          request<AuthStepPayload>("/mai-auth/verify-login", {
            method: "POST",
            body: JSON.stringify({ email, code }),
          }),
      })
      return
    }
  }

  const startRegisterFlow = async () => {
    const email = await openStepPrompt<string>({
      title: "Créer un compte mAI (1/3)",
      subtitle: "Saisissez votre adresse e-mail pour recevoir le code OTP de validation",
      placeholder: "vous@exemple.com",
      validate: (raw) => {
        const cleaned = raw.trim()
        return cleaned.includes("@") && cleaned.includes(".") ? undefined : "Veuillez saisir une adresse e-mail valide."
      },
      onSubmit: async (raw) => ({ done: true, value: raw.trim() }),
    })
    if (email === CANCELLED) {
      reopenAccountMenu()
      return
    }

    const username = await openStepPrompt<string>({
      title: "Créer un compte mAI (2/3)",
      subtitle: "Choisissez votre nom d'utilisateur (2 à 30 caractères : a-z, 0-9, _)",
      placeholder: "mon_pseudo",
      validate: (raw) => {
        const cleaned = raw.trim().toLowerCase()
        return /^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleaned)
          ? undefined
          : "Utilisez 2 à 30 caractères [a-z0-9_] avec au moins une lettre ou '_'."
      },
      onSubmit: async (raw) => ({ done: true, value: raw.trim().toLowerCase() }),
    })
    if (username === CANCELLED) {
      reopenAccountMenu()
      return
    }

    let chosenPassword = ""
    const firstPassword = await openStepPrompt<string>({
      title: "Créer un compte mAI (3/3)",
      subtitle: `Choisissez un mot de passe pour @${username}`,
      description: () => "Minimum 8 caractères recommandés • Ctrl+R : afficher/masquer",
      placeholder: "••••••••••••",
      secret: true,
      validate: (raw) => (raw.length >= 8 ? undefined : "Le mot de passe doit contenir au moins 8 caractères."),
      onSubmit: async (raw) => ({ done: true, value: raw }),
    })
    if (firstPassword === CANCELLED) {
      reopenAccountMenu()
      return
    }
    chosenPassword = firstPassword

    const step1 = await openStepPrompt<AuthStepPayload>({
      title: "Confirmer le mot de passe",
      subtitle: `Confirmation pour ${email} (@${username})`,
      description: () => "Ressaisissez votre mot de passe • Ctrl+R : afficher/masquer",
      placeholder: "••••••••••••",
      secret: true,
      busyText: "Création du compte et envoi du code OTP…",
      validate: (raw) => (raw === chosenPassword ? undefined : "Les mots de passe ne correspondent pas."),
      onSubmit: async (_raw, { setError }) => {
        const res = await request<AuthStepPayload>("/mai-auth/register", {
          method: "POST",
          body: JSON.stringify({ email, username, password: chosenPassword }),
        })
        if (!res.ok) {
          setError(res.message ?? "Impossible de créer le compte mAI.")
          return { done: false }
        }
        return { done: true, value: res }
      },
    })
    if (step1 === CANCELLED) {
      reopenAccountMenu()
      return
    }

    await completeOtpAndTotpFlow({
      initialStep: step1,
      fallbackEmail: email,
      action: "register",
      verifyOtp: (targetEmail, code) =>
        request<AuthStepPayload>("/mai-auth/verify-register", {
          method: "POST",
          body: JSON.stringify({
            email: targetEmail,
            username,
            password: chosenPassword,
            code,
          }),
        }),
    })
  }

  const options = createMemo(() => {
    if (loading()) {
      return [{ title: "Chargement du compte mAI…", value: "loading", disabled: true }]
    }
    const err = statusError()
    const current = status()
    if (!current?.authenticated) {
      return [
        ...(err
          ? [
              {
                title: "Réessayer la vérification du compte",
                value: "retry-status",
                description: err,
                onSelect: () => void refresh(),
              },
            ]
          : []),
        {
          title: "Se connecter à mAI",
          value: "login",
          description: "E-mail ou identifiant, mot de passe masqué et code OTP / 2FA (avec autres méthodes)",
          onSelect: () => void startLoginFlow(),
        },
        {
          title: "Se connecter via le navigateur (OAuth / Passkey)",
          value: "browser-login",
          description: "Google, GitHub, clé d'accès (Passkey) ou connexion Web",
          onSelect: () => void startBrowserLoginFlow(),
        },
        {
          title: "Créer un compte mAI",
          value: "register",
          description: "Inscription par e-mail avec vérification OTP",
          onSelect: () => void startRegisterFlow(),
        },
      ]
    }
    const u = usage()
    const formatTier = (tier: string | null | undefined) => {
      switch ((tier ?? "free").trim().toLowerCase()) {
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
    const pct = (value: number | undefined) =>
      typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0
    const buildQuotaText = (snap: MaiServerUsage) => {
      const aiPct =
        typeof snap.ai?.percent === "number"
          ? pct(snap.ai.percent)
          : snap.limit && snap.limit > 0 && typeof snap.tokensUsed === "number"
            ? pct((snap.tokensUsed / snap.limit) * 100)
            : 0
      const parts = [
        `IA : ${aiPct}% consommé`,
        `Images : ${pct(snap.images?.percent)}% consommé`,
        `Audio : ${pct(snap.speech?.percent)}% consommé`,
      ]
      return parts.join(" · ")
    }
    const quotaText = u?.ok ? buildQuotaText(u) : (usageError() ?? u?.message ?? "Quota indisponible")
    return [
      {
        title: current.email ?? current.username ?? "Compte mAI connecté",
        value: "account",
        description: `Forfait ${formatTier(current.tier ?? u?.tier)} · ${quotaText}`,
        onSelect: () => void refresh(),
      },
      {
        title: "Actualiser le compte et le quota",
        value: "refresh",
        onSelect: () => void refresh(),
      },
      ...(current.source !== "handoff"
        ? [
            {
              title: "Se déconnecter de mAI",
              value: "logout",
              onSelect: () => {
                void request("/mai-auth/logout", { method: "POST" }).then(async (res) => {
                  if (res.ok === false) {
                    toast.show({
                      variant: "error",
                      message: res.message ?? "Impossible de terminer la déconnexion sur le serveur mAI.",
                    })
                    return
                  }
                  await client.api.location.reload().catch(() => undefined)
                  data.location.model.invalidate(location)
                  data.location.provider.invalidate(location)
                  data.location.mcp.server.invalidate(location)
                  data.location.mcp.resource.invalidate(location)
                  data.location.skill.invalidate(location)
                  await Promise.all([
                    data.location.model.sync(location),
                    data.location.provider.sync(location),
                    data.location.mcp.server.sync(location),
                    data.location.mcp.resource.sync(location),
                    data.location.skill.sync(location),
                  ]).catch(() => undefined)
                  toast.show({ variant: "info", message: "Déconnecté de mAI" })
                  props.onAuthChange?.(false)
                  await refresh()
                })
              },
            },
          ]
        : []),
    ]
  })

  return (
    <DialogSelect
      title="Compte mAI"
      description={
        statusError()
          ? `Erreur : ${statusError()}`
          : "Authentification unique mAI (connexion, inscription et gestion du quota)"
      }
      footer={
        statusError() || usageError() ? (
          <text fg={dialogTheme.text.feedback.error.base} wrapMode="word">
            [!] {statusError() ?? usageError()}
          </text>
        ) : undefined
      }
      options={options()}
    />
  )
}

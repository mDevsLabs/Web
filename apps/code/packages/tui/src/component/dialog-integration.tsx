import { ScrollBoxRenderable, TextareaRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import type {
  ConnectionInfo,
  IntegrationCommandConnectOutput,
  IntegrationInfo,
  IntegrationOauthConnectOutput,
  IntegrationOAuthMethod,
  FormAnswer,
  FormField,
  FormFields,
  FormValue,
  LocationRef,
} from "@mdevs/mai-client"
import { openUrl } from "@mdevs/mai-util/open"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useNewDesigns } from "../config"
import { useClipboard } from "../context/clipboard"
import { useData } from "../context/data"
import { useClient } from "../context/client"
import { Keymap } from "../context/keymap"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import {
  DIALOG_INSET,
  DIALOG_LIST_INSET,
  DialogBleed,
  DialogFooter,
  DialogHeader,
  DialogLayout,
  useDialog,
} from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect } from "../ui/dialog-select"
import { Link } from "../ui/link"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"
import {
  formInitialValues,
  formLabel,
  formRows,
  formSelected,
  formToggleMultiselect,
  formValidateValue,
  type FormAnswerField,
} from "../util/form"

const INTEGRATION_PRIORITY: Record<string, number> = {
  mai: 0,
}

type ConnectMethod = Exclude<IntegrationInfo["methods"][number], { type: "env" }>
type IntegrationAttempt = IntegrationOauthConnectOutput["data"]
type CommandAttempt = IntegrationCommandConnectOutput["data"]
type OnIntegrationConnected = (integrationID?: string) => void
const CANCELLED = Symbol("cancelled")
const CUSTOM = Symbol("custom")
const OPEN = Symbol("open")
const SUBMIT = Symbol("submit")
// Device-flow codes such as "R283-GOUEO"; when present they are copied instead of the URL.
const OAUTH_CODE = /[A-Z0-9]{4}-[A-Z0-9]{4,5}/

// Seul le fournisseur souverain mAI et les intégrations MCP explicites sont conservés.
export function integrationOptions(list: IntegrationInfo[]) {
  return list
    .filter((integration) => integration.id === "mai" || integration.metadata?.source === "mcp")
    .toSorted(
      (a, b) =>
        (INTEGRATION_PRIORITY[a.id] ?? 99) - (INTEGRATION_PRIORITY[b.id] ?? 99) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
}

export function connectMethods(integration: IntegrationInfo): ConnectMethod[] {
  return integration.methods
    .filter((method): method is ConnectMethod => method.type !== "env")
    .toSorted((a, b) => Number(a.type === "key") - Number(b.type === "key"))
}

export function credentialConnections(integration: IntegrationInfo) {
  return integration.connections.filter(
    (connection): connection is Extract<ConnectionInfo, { type: "credential" }> => connection.type === "credential",
  )
}

// A count keeps several long labels from squeezing the integration name off the row.
export function connectionSummary(integration: IntegrationInfo) {
  const connections = integration.connections
  if (connections.length > 1) return `${connections.length} connections`
  const connection = connections[0]
  if (!connection) return ""
  return connection.type === "credential" ? connection.label : `$${connection.name}`
}

export function DialogIntegration(
  props: { onConnected?: OnIntegrationConnected; integrationID?: string; autoConnect?: boolean } = {},
) {
  // Sans integrationID (ex. /login ou sélecteur de modèles), on affiche uniquement le Compte mAI.
  if (!props.integrationID) {
    return <DialogMaiAccount onConnected={props.onConnected} />
  }

  const data = useData()
  const currentLocation = useLocation()
  const dialog = useDialog()
  const theme = useTheme().surface("dialog")
  const location = currentLocation.ref ?? data.location.default()
  // L'authentification d'un serveur MCP reste prise en charge lorsqu'un integrationID MCP est transmis.
  const integrations = createMemo(() =>
    integrationOptions(data.location.integration.list(location) ?? []).filter(
      (integration) => integration.id === props.integrationID && integration.metadata?.source === "mcp",
    ),
  )

  createEffect(() => {
    if (!props.autoConnect) return
    const integration = integrations()[0]
    if (!integration) return
    const methods = connectMethods(integration)
    if (credentialConnections(integration).length) {
      manageConnections(integration, methods, location, dialog, props.onConnected)
      return
    }
    selectMethod(integration, methods, location, dialog, props.onConnected)
  })

  const options = createMemo(() => {
    return integrations().map((integration) => {
      const methods = connectMethods(integration)
      const credentials = credentialConnections(integration)
      const status = integration.connections[0]?.status
      return {
        title: integration.name,
        value: integration.id,
        searchText: integration.id,
        description: methods.length === 0 ? "Variable d'environnement requise" : undefined,
        footer: status ? "Connexion requise →" : connectionSummary(integration) || undefined,
        footerColor: status ? theme.text.feedback.warning.base : undefined,
        category: "MCP",
        disabled: methods.length === 0 && credentials.length === 0,
        gutter:
          integration.connections.length > 0 && !status
            ? () => <text fg={theme.text.feedback.success.base}>✓</text>
            : undefined,
        onSelect: () => {
          if (credentials.length) return manageConnections(integration, methods, location, dialog, props.onConnected)
          return selectMethod(integration, methods, location, dialog, props.onConnected)
        },
      }
    })
  })

  return (
    <DialogSelect
      title="Authentification MCP"
      options={options()}
      emptyView={
        <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
          <text fg={theme.text.muted}>Aucune intégration MCP disponible</text>
        </box>
      }
      noMatchView={
        <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
          <text fg={theme.text.muted}>Aucune intégration trouvée</text>
        </box>
      }
    />
  )
}

type MaiServerStatus = {
  authenticated: boolean
  email: string | null
  username: string | null
  tier: string | null
  apiBase: string
  source: "handoff" | "session" | "none"
}

type MaiServerUsage = {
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

function DialogMaiAccount(props: { onConnected?: OnIntegrationConnected }) {
  const client = useClient()
  const data = useData()
  const currentLocation = useLocation()
  const dialog = useDialog()
  const toast = useToast()
  const location = currentLocation.ref ?? data.location.default()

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
    dialog.replace(() => <DialogMaiAccount onConnected={props.onConnected} />)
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

  const finishAuthentication = async () => {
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
    toast.show({ variant: "success", message: "Compte mAI connecté" })
    if (props.onConnected) props.onConnected("mai")
    else dialog.clear()
  }

  const completeOtpAndTotpFlow = async (input: {
    initialStep: AuthStepPayload
    fallbackEmail: string
    action: "login" | "register"
    verifyOtp: (email: string, code: string) => Promise<AuthStepPayload>
  }): Promise<boolean> => {
    let step = input.initialStep

    if (step.status === "verification_required") {
      const targetEmail = step.email ?? input.fallbackEmail
      const nextStep = await openStepPrompt<AuthStepPayload>({
        title: "Vérification OTP par e-mail",
        subtitle: `Code envoyé à ${targetEmail}`,
        description: () => "Saisissez le code à 6 chiffres (ou tapez « renvoyer » pour recevoir un nouveau code).",
        placeholder: "123456",
        busyText: "Vérification du code OTP…",
        validate: (raw) => {
          const cleaned = raw.trim().toLowerCase()
          if (!cleaned) return "Veuillez saisir le code reçu par e-mail."
          if (cleaned === "renvoyer" || cleaned === "resend" || cleaned === "r") return undefined
          if (!/^[a-zA-Z0-9]{4,12}$/.test(cleaned)) {
            return "Format invalide : saisissez les chiffres du code ou « renvoyer »."
          }
          return undefined
        },
        onSubmit: async (raw, { setError, setNotice }) => {
          const cleaned = raw.trim()
          const lower = cleaned.toLowerCase()
          if (lower === "renvoyer" || lower === "resend" || lower === "r") {
            setNotice(undefined)
            const resend = await request<{ ok?: boolean; message?: string }>("/mai-auth/resend-code", {
              method: "POST",
              body: JSON.stringify({ email: targetEmail, action: input.action }),
            })
            if (!resend.ok) {
              setError(resend.message ?? "Impossible de renvoyer le code OTP.")
              return { done: false }
            }
            setNotice(resend.message ?? `Un nouveau code a été envoyé à ${targetEmail}.`)
            return { done: false }
          }

          const verified = await input.verifyOtp(targetEmail, cleaned)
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
      const nextStep = await openStepPrompt<AuthStepPayload>({
        title: "Double authentification (2FA)",
        subtitle: "Saisissez le code TOTP généré par votre application d'authentification",
        placeholder: "123456",
        busyText: "Vérification du code 2FA…",
        validate: (raw) => {
          const cleaned = raw.trim()
          if (!cleaned) return "Veuillez saisir votre code 2FA."
          if (!/^\d{6,8}$/.test(cleaned)) return "Le code 2FA doit contenir 6 à 8 chiffres."
          return undefined
        },
        onSubmit: async (raw, { setError }) => {
          const verified = await request<AuthStepPayload>("/mai-auth/verify-totp", {
            method: "POST",
            body: JSON.stringify({ totpChallengeToken: challengeToken, code: raw.trim() }),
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
      step = nextStep
    }

    if (!step.ok || step.status !== "authenticated") {
      reopenAccountMenu(step.message ?? "L'authentification mAI n'a pas pu aboutir.")
      return false
    }

    await finishAuthentication()
    return true
  }

  const startLoginFlow = async () => {
    let savedIdentifier = ""

    while (true) {
      const enteredIdentifier = await openStepPrompt<string>({
        title: "Connexion mAI",
        subtitle: "Saisissez votre adresse e-mail ou votre nom d'utilisateur mAI",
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

      const step1 = await openStepPrompt<AuthStepPayload>({
        title: "Mot de passe mAI",
        subtitle: `Compte : ${savedIdentifier}`,
        description: () => "Saisie masquée • Appuyez sur Échap pour modifier votre identifiant.",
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
      description: () => "Saisie masquée",
      placeholder: "••••••••••••",
      secret: true,
      validate: (raw) => (raw.length > 0 ? undefined : "Le mot de passe est requis."),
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
      description: () => "Saisie masquée",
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
          description: "E-mail ou identifiant, mot de passe masqué et code OTP / 2FA",
          onSelect: () => void startLoginFlow(),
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
      const parts = [`IA : ${aiPct}% consommé`]
      if (snap.images && (snap.images.dailyLimit ?? 0) > 0) {
        parts.push(`Images : ${pct(snap.images.percent)}% consommé`)
      }
      if (snap.speech && (snap.speech.limit ?? 0) > 0) {
        parts.push(`Audio : ${pct(snap.speech.percent)}% consommé`)
      }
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
            ⚠ {statusError() ?? usageError()}
          </text>
        ) : undefined
      }
      options={options()}
    />
  )
}

function manageConnections(
  integration: IntegrationInfo,
  methods: ConnectMethod[],
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  dialog.replace(() => {
    const data = useData()
    const client = useClient()
    const toast = useToast()
    const theme = useTheme().surface("dialog")
    const shortcuts = Keymap.useShortcuts()
    const newDesigns = useNewDesigns()
    const [deleting, setDeleting] = createSignal<string>()
    const current = createMemo(() =>
      data.location.integration.list(location)?.find((item) => item.id === integration.id),
    )
    // An identity has one sign-in: once it is signed in, another account would only sign in again, and its label
    // belongs to everything that uses the identity.
    const identity = (id: string | undefined) =>
      credentialConnections(current() ?? integration).find((connection) => connection.id === id)?.experimental?.identity
    const adding = createMemo(
      () =>
        methods.length > 0 &&
        !credentialConnections(current() ?? integration).some((connection) => connection.experimental?.identity),
    )
    const [selected, setSelected] = createSignal(adding() ? "add" : credentialConnections(integration)[0]?.id)

    return (
      <DialogSelect
        title={integration.name}
        current={credentialConnections(current() ?? integration)[0]?.id}
        focusCurrent={false}
        preserveSelection
        onMove={(option) => {
          setSelected(option.value)
          setDeleting(undefined)
        }}
        options={[
          ...(adding()
            ? [
                {
                  title: "Ajouter un compte",
                  value: "add",
                  onSelect: () => selectMethod(current() ?? integration, methods, location, dialog, onConnected),
                },
              ]
            : []),
          ...credentialConnections(current() ?? integration)
            .toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
            .map((connection) => {
              const confirming = deleting() === connection.id
              return {
                // A shared identity's sign-in belongs to every provider and MCP server that uses it.
                title: confirming
                  ? connection.experimental?.identity
                    ? `Appuyez encore sur ${shortcuts.get("dialog.integration.delete")} pour déconnecter ${connection.experimental.identity}`
                    : `Appuyez encore sur ${shortcuts.get("dialog.integration.delete")} pour confirmer`
                  : connection.label,
                value: connection.id,
                footer: connection.status ? "Connexion requise →" : undefined,
                footerColor: connection.status ? theme.text.feedback.warning.base : undefined,
                category: "Comptes connectés",
                bg: confirming ? theme.background.action.destructive.focused : undefined,
                fg: confirming ? theme.text.action.destructive.focused : undefined,
                onSelect: () => {
                  if (connection.status?.url) return void openUrl(connection.status.url).catch(toast.error)
                  if (connection.status)
                    return selectMethod(current() ?? integration, methods, location, dialog, onConnected)
                  if (credentialConnections(current() ?? integration)[0]?.id === connection.id) return
                  void client.api.credential.activate({ credentialID: connection.id }).catch(toast.error)
                },
              }
            }),
        ]}
        actions={[
          {
            command: "dialog.integration.rename",
            title: "renommer",
            hidden: selected() === "add" || identity(selected()) !== undefined,
            disabled: (option) => !option || option.value === "add" || identity(option.value) !== undefined,
            onTrigger: (option) => {
              dialog.replace(() => (
                <DialogPrompt
                  title="Renommer le compte"
                  placeholder="Nom du compte"
                  value={
                    credentialConnections(current() ?? integration).find((item) => item.id === option.value)?.label
                  }
                  onConfirm={(value) => {
                    const label = value.trim()
                    if (!label) return
                    void client.api.credential
                      .update({ credentialID: option.value, label })
                      .then(() => manageConnections(integration, methods, location, dialog, onConnected))
                      .catch(toast.error)
                  }}
                />
              ))
            },
          },
          {
            command: "dialog.integration.delete",
            title: newDesigns() ? "supprimer le compte" : "supprimer",
            hidden: selected() === "add",
            disabled: (option) => !option || option.value === "add",
            onTrigger: (option) => {
              if (deleting() !== option.value) return setDeleting(option.value)
              const final = credentialConnections(current() ?? integration).length === 1
              const signedOut = identity(option.value)
              void client.api.credential
                .remove({ credentialID: option.value })
                .then(() => {
                  setDeleting(undefined)
                  if (!final) return
                  toast.show({
                    variant: "success",
                    message: signedOut ? `Déconnecté de ${signedOut} partout` : `${integration.name} déconnecté`,
                  })
                  dialog.clear()
                })
                .catch((error) => {
                  setDeleting(undefined)
                  toast.error(error)
                })
            },
          },
        ]}
      />
    )
  })
}

function selectMethod(
  integration: IntegrationInfo,
  methods: ConnectMethod[],
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  if (methods.length === 1) return openMethod(integration, methods[0], location, dialog, onConnected)
  dialog.replace(() => {
    const newDesigns = useNewDesigns()
    return (
      <DialogSelect
        title={`Connecter ${integration.name}`}
        renderFilter={!newDesigns()}
        options={methods.map((method) => ({
          title: method.type === "key" ? (method.label ?? "Clé API") : method.label,
          value: method.type === "key" ? "key" : method.id,
          onSelect: () => openMethod(integration, method, location, dialog, onConnected),
        }))}
      />
    )
  })
}

function openMethod(
  integration: IntegrationInfo,
  method: ConnectMethod,
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  if (method.type === "key") {
    void beginKey(integration, method, location, dialog, onConnected)
    return
  }
  if (method.type === "command") {
    dialog.replace(() => (
      <CommandStarting integration={integration} method={method} location={location} onConnected={onConnected} />
    ))
    return
  }
  if (method.type === "external") {
    void beginExternal(integration, method, location, dialog, onConnected)
    return
  }
  void beginOAuth(integration, method, location, dialog, onConnected)
}

async function beginExternal(
  integration: IntegrationInfo,
  method: Extract<ConnectMethod, { type: "external" }>,
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  const answer = method.form ? await formAnswer(dialog, method.label, method.form) : undefined
  if (answer === null) return
  dialog.replace(() => (
    <ExternalStarting
      integration={integration}
      method={method}
      location={location}
      answer={answer}
      onConnected={onConnected}
    />
  ))
}

function ExternalStarting(props: {
  integration: IntegrationInfo
  method: Extract<ConnectMethod, { type: "external" }>
  location: LocationRef
  answer?: FormAnswer
  onConnected?: OnIntegrationConnected
}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()

  onMount(() => {
    void client.api.integration.connect
      .external({
        integrationID: props.integration.id,
        location: locationQuery(props.location),
        methodID: props.method.id,
        ...(props.answer ? { answer: props.answer } : {}),
      })
      .then(() => connected(props.integration, props.location, data, dialog, toast, props.onConnected))
      .catch((cause) => {
        toast.show({ variant: "error", message: errorMessage(cause) })
        dialog.clear()
      })
  })
  return <OAuthView title={props.method.label} message="Connecting…" />
}

async function beginKey(
  integration: IntegrationInfo,
  method: Extract<ConnectMethod, { type: "key" }>,
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  const answer = method.form
    ? await formAnswer(dialog, method.label ?? `Connecter ${integration.name}`, method.form)
    : undefined
  if (answer === null) return
  dialog.replace(() => (
    <KeyMethod
      integration={integration}
      method={method}
      location={location}
      answer={answer}
      onConnected={onConnected}
    />
  ))
}

function CommandStarting(props: {
  integration: IntegrationInfo
  method: Extract<ConnectMethod, { type: "command" }>
  location: LocationRef
  onConnected?: OnIntegrationConnected
}) {
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  let closed = false
  let handedOff = false

  onMount(() => {
    void client.api.integration.command
      .connect({
        integrationID: props.integration.id,
        methodID: props.method.id,
        location: locationQuery(props.location),
      })
      .then((result) => {
        if (closed) {
          void client.api.integration.command.cancel({
            integrationID: props.integration.id,
            attemptID: result.data.attemptID,
            location: locationQuery(props.location),
          })
          return
        }
        handedOff = true
        dialog.replace(() => (
          <CommandPending
            integration={props.integration}
            title={props.method.label}
            attempt={result.data}
            location={props.location}
            onConnected={props.onConnected}
          />
        ))
      })
      .catch((cause) => {
        if (closed) return
        toast.show({ variant: "error", message: errorMessage(cause) })
        dialog.clear()
      })
  })
  onCleanup(() => {
    if (!handedOff) closed = true
  })

  return <CommandView title={props.method.label} output="" message="Démarrage de la commande…" />
}

function CommandPending(props: {
  integration: IntegrationInfo
  title: string
  attempt: CommandAttempt
  location: LocationRef
  onConnected?: OnIntegrationConnected
}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  const [output, setOutput] = createSignal("")
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = false

  const poll = () => {
    void client.api.integration.command
      .status({
        integrationID: props.integration.id,
        attemptID: props.attempt.attemptID,
        location: locationQuery(props.location),
      })
      .then((result) => {
        const status = result.data
        if (status.status === "pending") {
          setOutput(status.message ?? "")
          timer = setTimeout(poll, 500)
          return
        }
        settled = true
        if (status.status === "complete") {
          void connected(props.integration, props.location, data, dialog, toast, props.onConnected)
          return
        }
        toast.show({
          variant: "error",
          message: status.status === "failed" ? status.message : "Authentification expirée",
        })
        dialog.clear()
      })
      .catch((cause) => {
        settled = true
        toast.show({ variant: "error", message: errorMessage(cause) })
        dialog.clear()
      })
  }

  onMount(poll)
  onCleanup(() => {
    if (timer) clearTimeout(timer)
    if (settled) return
    void client.api.integration.command.cancel({
      integrationID: props.integration.id,
      attemptID: props.attempt.attemptID,
      location: locationQuery(props.location),
    })
  })

  return <CommandView title={props.title} output={output()} message="En attente de fin de commande…" />
}

function CommandView(props: { title: string; output: string; message: string }) {
  const dialog = useDialog()
  const theme = useTheme().surface("dialog")
  const overlayTheme = useTheme()
  onMount(() => dialog.setSize("large"))
  return (
    <DialogLayout header={<DialogHeader title={props.title} closeLabel="esc fermer" />}>
      <box gap={1}>
        <DialogBleed>
          <box
            backgroundColor={overlayTheme.background.raised.high}
            paddingLeft={DIALOG_INSET}
            paddingRight={DIALOG_INSET}
            paddingTop={1}
            paddingBottom={1}
          >
            <text fg={overlayTheme.text.base}>{props.output.trim()}</text>
          </box>
        </DialogBleed>
        <text fg={theme.text.muted}>{props.message}</text>
      </box>
    </DialogLayout>
  )
}

function KeyMethod(props: {
  integration: IntegrationInfo
  method: Extract<ConnectMethod, { type: "key" }>
  location: LocationRef
  answer?: FormAnswer
  onConnected?: OnIntegrationConnected
}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  const theme = useTheme().surface("dialog")
  const [error, setError] = createSignal<string>()

  return (
    <DialogPrompt
      title={props.method.label ?? `Connecter ${props.integration.name}`}
      placeholder="Clé API"
      onConfirm={(key) => {
        if (!key) return
        void client.api.integration.connect
          .key({
            integrationID: props.integration.id,
            location: locationQuery(props.location),
            key,
            ...(props.answer ? { answer: props.answer } : {}),
          })
          .then(() => connected(props.integration, props.location, data, dialog, toast, props.onConnected))
          .catch((cause) => setError(errorMessage(cause)))
      }}
      description={() => (
        <Show when={error()}>{(value) => <text fg={theme.text.feedback.error.base}>{value()}</text>}</Show>
      )}
    />
  )
}

async function beginOAuth(
  integration: IntegrationInfo,
  method: IntegrationOAuthMethod,
  location: LocationRef,
  dialog: ReturnType<typeof useDialog>,
  onConnected?: OnIntegrationConnected,
) {
  const answer = method.form ? await formAnswer(dialog, method.label, method.form) : undefined
  if (answer === null) return
  dialog.replace(() => (
    <OAuthStarting
      integration={integration}
      method={method}
      location={location}
      answer={answer}
      onConnected={onConnected}
    />
  ))
}

function OAuthStarting(props: {
  integration: IntegrationInfo
  method: IntegrationOAuthMethod
  location: LocationRef
  answer?: FormAnswer
  onConnected?: OnIntegrationConnected
}) {
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()

  onMount(() => {
    void client.api.integration.oauth
      .connect({
        integrationID: props.integration.id,
        location: locationQuery(props.location),
        methodID: props.method.id,
        ...(props.answer ? { answer: props.answer } : {}),
      })
      .then((result) => {
        if (result.data.mode === "code") {
          dialog.replace(() => (
            <OAuthCode
              integration={props.integration}
              title={props.method.label}
              attempt={result.data}
              location={props.location}
              onConnected={props.onConnected}
            />
          ))
          return
        }
        dialog.replace(() => (
          <OAuthAuto
            integration={props.integration}
            title={props.method.label}
            attempt={result.data}
            location={props.location}
            onConnected={props.onConnected}
          />
        ))
      })
      .catch((cause) => {
        toast.show({ variant: "error", message: errorMessage(cause) })
        dialog.clear()
      })
  })

  return <OAuthView title={props.method.label} message="Démarrage de l’autorisation…" />
}

function OAuthAuto(props: {
  integration: IntegrationInfo
  title: string
  attempt: IntegrationAttempt
  location: LocationRef
  onConnected?: OnIntegrationConnected
}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  const clipboard = useClipboard()
  const newDesigns = useNewDesigns()
  const theme = useTheme().surface("dialog")
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = false

  const open = () => {
    openUrl(props.attempt.url).catch(() =>
      toast.show({
        message: "Impossible d’ouvrir le navigateur. Copiez l’URL et continuez manuellement.",
        variant: "error",
      }),
    )
  }

  const copy = () => {
    const value = props.attempt.instructions.match(OAUTH_CODE)?.[0] ?? props.attempt.url
    clipboard
      .write(value)
      .then(() => toast.show({ message: "Copié dans le presse-papiers", variant: "info" }))
      .catch(toast.error)
  }

  const [error, setError] = createSignal<string>()
  const paste = (value: string) => {
    if (!value.trim()) return open()
    setError(undefined)
    void client.api.integration.oauth
      .complete({
        integrationID: props.integration.id,
        attemptID: props.attempt.attemptID,
        location: locationQuery(props.location),
        code: value,
      })
      .catch((cause) => setError(errorMessage(cause)))
  }

  Keymap.createLayer(() => ({
    mode: "modal",
    // The paste prompt owns typing and Enter.
    enabled: !props.attempt.paste,
    commands: [
      { bind: newDesigns() ? "return" : "o", title: "Ouvrir l’URL d’autorisation", group: "Dialog", run: open },
      { bind: "c", title: "Copier les informations d’autorisation", group: "Dialog", run: copy },
    ],
  }))

  const poll = () => {
    void client.api.integration.oauth
      .status({
        integrationID: props.integration.id,
        attemptID: props.attempt.attemptID,
        location: locationQuery(props.location),
      })
      .then((result) => {
        const status = result.data
        if (status.status === "pending") {
          timer = setTimeout(poll, 500)
          return
        }
        settled = true
        if (status.status === "complete") {
          void connected(props.integration, props.location, data, dialog, toast, props.onConnected)
          return
        }
        toast.show({ variant: "error", message: status.status === "failed" ? status.message : "Autorisation expirée" })
        dialog.clear()
      })
      .catch((cause) => {
        settled = true
        toast.show({ variant: "error", message: errorMessage(cause) })
        dialog.clear()
      })
  }

  onMount(poll)
  onCleanup(() => {
    if (timer) clearTimeout(timer)
    if (settled) return
    void client.api.integration.oauth.cancel({
      integrationID: props.integration.id,
      attemptID: props.attempt.attemptID,
      location: locationQuery(props.location),
    })
  })

  return (
    <Show
      when={props.attempt.paste}
      fallback={
        <OAuthView
          title={props.title}
          url={props.attempt.url}
          instructions={props.attempt.instructions}
          message="En attente d’autorisation…"
          onCopy={copy}
          onOpen={open}
        />
      }
    >
      <DialogPrompt
        title={props.title}
        placeholder="URL de redirection"
        onConfirm={paste}
        actions={[
          {
            title: "copier le lien",
            command: "dialog.integration.copy",
            commandTitle: "Copier le lien d’autorisation",
            onTrigger: copy,
          },
        ]}
        description={() => (
          <box gap={1}>
            <text fg={theme.text.muted}>{props.attempt.instructions}</text>
            <Link href={props.attempt.url} fg={theme.markdown.link} />
            <text fg={theme.text.muted}>
              En attente d’autorisation… Appuyez sur Entrée pour ouvrir le lien. Si le navigateur ne peut pas atteindre
              cette machine, collez l’URL de redirection.
            </text>
            <Show when={error()}>{(value) => <text fg={theme.text.feedback.error.base}>{value()}</text>}</Show>
          </box>
        )}
      />
    </Show>
  )
}

function OAuthCode(props: {
  integration: IntegrationInfo
  title: string
  attempt: IntegrationAttempt
  location: LocationRef
  onConnected?: OnIntegrationConnected
}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  const theme = useTheme().surface("dialog")
  const [error, setError] = createSignal<string>()
  let settled = false

  onCleanup(() => {
    if (settled) return
    void client.api.integration.oauth.cancel({
      integrationID: props.integration.id,
      attemptID: props.attempt.attemptID,
      location: locationQuery(props.location),
    })
  })

  return (
    <DialogPrompt
      title={props.title}
      placeholder="Code d’autorisation"
      onConfirm={(code) => {
        if (!code) return
        void client.api.integration.oauth
          .complete({
            integrationID: props.integration.id,
            attemptID: props.attempt.attemptID,
            location: locationQuery(props.location),
            code,
          })
          .then(() => {
            settled = true
            return connected(props.integration, props.location, data, dialog, toast, props.onConnected)
          })
          .catch((cause) => setError(errorMessage(cause)))
      }}
      description={() => (
        <box gap={1}>
          <text fg={theme.text.muted}>{props.attempt.instructions}</text>
          <Link href={props.attempt.url} fg={theme.markdown.link} />
          <Show when={error()}>{(value) => <text fg={theme.text.feedback.error.base}>{value()}</text>}</Show>
        </box>
      )}
    />
  )
}

function OAuthView(props: {
  title: string
  url?: string
  instructions?: string
  message: string
  onCopy?: () => void
  onOpen?: () => void
}) {
  const theme = useTheme().surface("dialog")
  return (
    <DialogLayout
      header={<DialogHeader title={props.title} />}
      footer={{
        actions: {
          primary: [
            ...(props.onCopy
              ? [
                  {
                    title: props.instructions?.match(OAUTH_CODE) ? "copier le code" : "copier le lien",
                    key: "c",
                    onTrigger: props.onCopy,
                  },
                ]
              : []),
            ...(props.onOpen ? [{ title: "ouvrir le lien", key: "enter", onTrigger: props.onOpen }] : []),
          ],
        },
      }}
      legacyFooter={
        <DialogFooter
          actions={{
            secondary: [
              ...(props.onOpen ? [{ title: "ouvrir", key: "o" }] : []),
              ...(props.onCopy ? [{ title: "copier", key: "c" }] : []),
            ],
          }}
        />
      }
    >
      <box gap={1}>
        <Show when={props.url}>
          {(url) => (
            <box gap={1}>
              <Link href={url()} fg={theme.markdown.link} />
              <Show when={props.instructions}>
                {(instructions) => <text fg={theme.text.muted}>{instructions()}</text>}
              </Show>
            </box>
          )}
        </Show>
        <text fg={theme.text.muted}>{props.message}</text>
      </box>
    </DialogLayout>
  )
}

async function formAnswer(dialog: ReturnType<typeof useDialog>, title: string, fields: FormFields) {
  const answer: FormAnswer = {}
  for (const field of fields) {
    if (!active(field, answer)) continue
    const value = field.type !== "external" && field.hidden ? field.default : await fieldAnswer(dialog, title, field)
    if (value === CANCELLED) return null
    if (value !== undefined) answer[field.key] = value
  }
  return answer
}

function active(field: FormField, answer: FormAnswer) {
  if (field.type === "external" || !field.when) return true
  return field.when.every((when) => {
    const value = answer[when.key]
    if (value === undefined) return false
    const hit = Array.isArray(value) ? value.includes(String(when.value)) : value === when.value
    return when.op === "eq" ? hit : !hit
  })
}

function fieldAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: FormField,
): Promise<FormValue | undefined | typeof CANCELLED> {
  if (field.type === "external") return externalAnswer(dialog, title, field)
  if (field.type === "multiselect") return multiselectAnswer(dialog, title, field)
  if (field.type === "boolean" || (field.type === "string" && field.options)) {
    return selectAnswer(dialog, title, field)
  }
  return textAnswer(dialog, title, field)
}

async function selectAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: Extract<FormAnswerField, { type: "boolean" | "string" }>,
): Promise<FormValue | undefined | typeof CANCELLED> {
  if (field.type === "string" && field.custom)
    return new Promise((resolve) => {
      dialog.replace(
        () => <StringChoiceField field={field} onSubmit={resolve} />,
        () => resolve(CANCELLED),
      )
    })
  const options =
    field.type === "boolean"
      ? field.default === false
        ? [
            { title: "Non", value: false as FormValue },
            { title: "Oui", value: true as FormValue },
          ]
        : [
            { title: "Oui", value: true as FormValue },
            { title: "Non", value: false as FormValue },
          ]
      : (field.options ?? []).map((option) => ({
          title: option.label,
          value: option.value as FormValue,
          description: option.description,
        }))
  return new Promise<FormValue | undefined | typeof CANCELLED>((resolve) => {
    dialog.replace(
      () => (
        <DialogSelect<FormValue | undefined>
          title={formLabel(field) || title}
          options={[...options, ...(!field.required ? [{ title: "Ignorer", value: undefined }] : [])]}
          current={field.type === "string" ? field.default : undefined}
          onSelect={(option) => resolve(option.value)}
        />
      ),
      () => resolve(CANCELLED),
    )
  })
}

function StringChoiceField(props: {
  field: Extract<FormAnswerField, { type: "string" }>
  onSubmit: (value: string | undefined) => void
}) {
  const dialog = useDialog()
  const theme = useTheme().surface("dialog")
  const dimensions = useTerminalDimensions()
  const rows = formRows(props.field)
  const count = rows.length + (props.field.required ? 1 : 2)
  const [store, setStore] = createStore({
    selected: formSelected(props.field, props.field.default),
    editing: false,
    text: formInitialValues([props.field]).custom[props.field.key] ?? "",
    error: "",
  })
  const [textarea, setTextarea] = createSignal<TextareaRenderable>()
  let scroll: ScrollBoxRenderable | undefined
  createEffect(() => {
    const row = scroll?.getChildren()[store.selected]
    if (row) scroll?.scrollChildIntoView(row.id)
  })
  const fg = (index: number) => (store.selected === index ? theme.text.formfield.focused : theme.text.formfield.base)
  const submit = (value: string | undefined) => {
    const invalid = formValidateValue(props.field, value)
    if (invalid) return setStore("error", invalid)
    props.onSubmit(value)
  }
  const select = (index: number) => {
    setStore({ selected: index, error: "" })
    if (index === rows.length) return setStore("editing", true)
    submit(index < rows.length ? String(rows[index].value) : undefined)
  }
  const back = () => setStore({ editing: false, text: textarea()?.plainText ?? store.text, error: "" })
  Keymap.createLayer(() => ({
    mode: "modal",
    enabled: !store.editing,
    commands: [
      {
        id: "dialog.select.prev",
        title: "Réponse précédente",
        group: "Form",
        run: () => setStore("selected", (store.selected + count - 1) % count),
      },
      {
        id: "dialog.select.next",
        title: "Réponse suivante",
        group: "Form",
        run: () => setStore("selected", (store.selected + 1) % count),
      },
      {
        id: "dialog.select.submit",
        title: "Sélectionner la réponse",
        group: "Form",
        run: () => select(store.selected),
      },
    ],
  }))
  Keymap.createLayer(() => ({
    mode: "modal",
    priority: 1,
    target: textarea,
    enabled: store.editing,
    commands: [
      {
        id: "dialog.prompt.submit",
        title: "Valider la réponse",
        group: "Form",
        run: () => submit(textarea()?.plainText.trim() || undefined),
      },
      { bind: "escape", title: "Retour aux réponses", group: "Form", run: back },
    ],
  }))
  return (
    <DialogLayout
      header={<DialogHeader title={formLabel(props.field)} onClose={() => (store.editing ? back() : dialog.clear())} />}
      footer={{
        actions: {
          secondary: store.editing
            ? [
                { title: "valider", key: "enter", onTrigger: () => submit(textarea()?.plainText.trim() || undefined) },
                { title: "retour", key: "esc", onTrigger: back },
              ]
            : [
                { title: "sélectionner", key: "↑/↓" },
                { title: "confirmer", key: "enter", onTrigger: () => select(store.selected) },
                { title: "annuler", key: "esc", onTrigger: () => dialog.clear() },
              ],
        },
      }}
    >
      <box gap={1}>
        <Show when={props.field.description}>
          {(description) => <text fg={theme.text.muted}>{description()}</text>}
        </Show>
        <scrollbox
          gap={1}
          height={Math.min(
            count + rows.filter((row) => row.description).length,
            Math.max(3, Math.floor(dimensions().height / 2) - 6),
          )}
          scrollbarOptions={{ visible: false }}
          ref={(value: ScrollBoxRenderable) => {
            scroll = value
          }}
        >
          <For each={rows}>
            {(row, index) => (
              <box onMouseUp={() => select(index())}>
                <text fg={fg(index())}>
                  {index() + 1}. {row.label}
                </text>
                <Show when={row.description}>
                  {(description) => (
                    <box paddingLeft={3}>
                      <text fg={theme.text.muted}>{description()}</text>
                    </box>
                  )}
                </Show>
              </box>
            )}
          </For>
          <box flexDirection="row" gap={1} onMouseUp={() => select(rows.length)}>
            <text fg={fg(rows.length)}>{rows.length + 1}.</text>
            <Show
              when={store.editing}
              fallback={<text fg={fg(rows.length)}>{store.text || "Saisir votre propre réponse"}</text>}
            >
              <textarea
                height={1}
                flexGrow={1}
                wrapMode="none"
                initialValue={store.text}
                placeholder={props.field.placeholder ?? "Saisir votre propre réponse"}
                placeholderColor={theme.text.muted}
                textColor={theme.text.formfield.focused}
                focusedTextColor={theme.text.formfield.focused}
                cursorColor={theme.text.formfield.focused}
                ref={(value: TextareaRenderable) => {
                  setTextarea(value)
                  value.traits = { status: "ANSWER" }
                  queueMicrotask(() => {
                    if (value.isDestroyed) return
                    value.focus()
                    value.gotoLineEnd()
                  })
                }}
                onContentChange={() => {
                  const text = textarea()?.plainText ?? ""
                  setStore("text", text)
                  if (store.error && !formValidateValue(props.field, text.trim() || undefined)) setStore("error", "")
                }}
              />
            </Show>
          </box>
          <Show when={!props.field.required}>
            <text fg={fg(rows.length + 1)} onMouseUp={() => select(rows.length + 1)}>
              {rows.length + 2}. Ignorer
            </text>
          </Show>
        </scrollbox>
        <Show when={store.error}>{(error) => <text fg={theme.text.feedback.error.base}>{error()}</text>}</Show>
      </box>
    </DialogLayout>
  )
}

function textAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: Extract<FormAnswerField, { type: "string" | "number" | "integer" }>,
  initial = field.default === undefined ? undefined : String(field.default),
): Promise<FormValue | undefined | typeof CANCELLED> {
  return new Promise<FormValue | undefined | typeof CANCELLED>((resolve) => {
    dialog.replace(
      () => {
        const theme = useTheme().surface("dialog")
        const [error, setError] = createSignal<string>()
        return (
          <DialogPrompt
            title={formLabel(field) || title}
            placeholder={field.type === "string" ? field.placeholder : undefined}
            value={initial}
            onConfirm={(input) => {
              const text = input.trim()
              const value = text === "" && !field.required ? undefined : field.type === "string" ? text : Number(text)
              const invalid = formValidateValue(field, value)
              if (invalid) {
                setError(invalid)
                return
              }
              resolve(value)
            }}
            description={() => (
              // An empty box would still take a row in the prompt's gap, so render nothing without content.
              <Show when={field.description || error()}>
                <box gap={1}>
                  <Show when={field.description}>
                    {(description) => <text fg={theme.text.muted}>{description()}</text>}
                  </Show>
                  <Show when={error()}>{(value) => <text fg={theme.text.feedback.error.base}>{value()}</text>}</Show>
                </box>
              </Show>
            )}
          />
        )
      },
      () => resolve(CANCELLED),
    )
  })
}

async function multiselectAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: Extract<FormAnswerField, { type: "multiselect" }>,
): Promise<FormValue | typeof CANCELLED> {
  const selected = field.default ? [...field.default] : []
  while (true) {
    const invalid = formValidateValue(field, selected)
    const choice = await new Promise<string | typeof CUSTOM | typeof SUBMIT | typeof CANCELLED>((resolve) => {
      dialog.replace(
        () => (
          <DialogSelect<string | typeof CUSTOM | typeof SUBMIT>
            title={formLabel(field) || title}
            options={[
              ...field.options.map((option) => ({
                title: `[${selected.includes(option.value) ? "x" : " "}] ${option.label}`,
                value: option.value,
                description: option.description,
                disabled:
                  !selected.includes(option.value) && field.maxItems !== undefined && selected.length >= field.maxItems,
              })),
              ...(field.custom ? [{ title: "Saisir votre propre réponse", value: CUSTOM as typeof CUSTOM }] : []),
              {
                title: "Continuer",
                value: SUBMIT as typeof SUBMIT,
                description: invalid,
                disabled: invalid !== undefined,
              },
            ]}
            onSelect={(option) => resolve(option.value)}
          />
        ),
        () => resolve(CANCELLED),
      )
    })
    if (choice === CANCELLED) return CANCELLED
    if (choice === SUBMIT) return selected
    if (choice === CUSTOM) {
      const value = await customAnswer(dialog, title, field)
      if (value === CANCELLED) return CANCELLED
      if (value && !selected.includes(value)) selected.push(value)
      continue
    }
    selected.splice(0, selected.length, ...formToggleMultiselect(selected, choice))
  }
}

function customAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: Extract<FormAnswerField, { type: "multiselect" }>,
): Promise<string | typeof CANCELLED> {
  return new Promise<string | typeof CANCELLED>((resolve) => {
    dialog.replace(
      () => (
        <DialogPrompt
          title={formLabel(field) || title}
          placeholder="Saisir votre propre réponse"
          onConfirm={(value) => {
            if (value) resolve(value)
          }}
        />
      ),
      () => resolve(CANCELLED),
    )
  })
}

async function externalAnswer(
  dialog: ReturnType<typeof useDialog>,
  title: string,
  field: Extract<FormField, { type: "external" }>,
): Promise<true | typeof CANCELLED> {
  let opened = false
  while (true) {
    const choice = await new Promise<true | typeof OPEN | typeof CANCELLED>((resolve) => {
      dialog.replace(
        () => (
          <DialogSelect<true | typeof OPEN>
            title={formLabel(field) || title}
            options={[
              {
                title: opened ? "Ouvrir le lien à nouveau" : "Ouvrir le lien",
                value: OPEN as typeof OPEN,
                description: field.url,
              },
              { title: "J’ai terminé", value: true as const, description: field.description, disabled: !opened },
            ]}
            onSelect={(option) => resolve(option.value)}
          />
        ),
        () => resolve(CANCELLED),
      )
    })
    if (choice === CANCELLED) return CANCELLED
    if (choice === true) return true
    const result = await new Promise<boolean | typeof CANCELLED>((resolve) => {
      dialog.replace(
        () => <OAuthView title={formLabel(field) || title} message="Ouverture du lien…" />,
        () => resolve(CANCELLED),
      )
      void openUrl(field.url).then(
        () => resolve(true),
        () => resolve(false),
      )
    })
    if (result === CANCELLED) return CANCELLED
    opened ||= result
  }
}

async function connected(
  integration: IntegrationInfo,
  location: LocationRef,
  data: ReturnType<typeof useData>,
  dialog: ReturnType<typeof useDialog>,
  toast: ReturnType<typeof useToast>,
  onConnected?: OnIntegrationConnected,
) {
  data.location.integration.invalidate(location)
  data.location.model.invalidate(location)
  data.location.provider.invalidate(location)
  await Promise.all([
    data.location.integration.sync(location),
    data.location.model.sync(location),
    data.location.provider.sync(location),
  ])
  toast.show({ variant: "success", message: `${integration.name} connecté` })
  if (onConnected) {
    // One integration can serve several providers, such as MaiCode's workspace models and MaiCode Go, so the
    // model picker that follows lists all of them rather than the first.
    onConnected(
      (data.location.provider.list(location) ?? []).some(
        (provider) => provider.integrationID === integration.id || provider.id === integration.id,
      )
        ? integration.id
        : undefined,
    )
    return
  }
  dialog.clear()
}

function locationQuery(location: LocationRef) {
  return { directory: location.directory }
}

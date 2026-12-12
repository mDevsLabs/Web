import { Badge } from "@mdevs/mai-ui/badge"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@mdevs/mai-ui/dialog"
import { TextInput } from "@mdevs/mai-ui/text-input"
import { type Component, createSignal, Match, onMount, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import type { ModelSelection } from "@/providers/models/selection"
import { showToast } from "@/shell/notifications/toast"
import {
  formatMaiResetDate,
  formatMaiTokens,
  type MaiAuthStatus,
  type MaiAuthUsageSnapshot,
  useMaiAccountApi,
} from "./mai-auth-client"

export function useProviderConnectController() {
  const [store, setStore] = createStore<{ selected?: string }>({})
  const reset = () => setStore("selected", undefined)

  return {
    selected: () => store.selected,
    select: (provider?: string) => setStore("selected", provider),
    reset,
  }
}

type AuthMode = "login" | "register"
type AuthStep = "credentials" | "otp" | "totp"

/**
 * Modale unique d'authentification mAI (email + mot de passe + code OTP / 2FA TOTP).
 * Remplace intégralement l'ancien sélecteur multi-fournisseurs MaiCode (`/connect`).
 */
export const DialogConnectProvider: Component<{
  directory?: string
  defaultLocation?: boolean
  controller?: ReturnType<typeof useProviderConnectController>
  standalone?: boolean
  accounts?: boolean
  selection?: ModelSelection
  onDone?: () => void
  onConnected?: (provider: string) => void
}> = (props) => {
  const dialog = useDialog()
  const api = useMaiAccountApi()

  const [loadingStatus, setLoadingStatus] = createSignal(true)
  const [status, setStatus] = createSignal<MaiAuthStatus | null>(null)
  const [usage, setUsage] = createSignal<MaiAuthUsageSnapshot | null>(null)

  const [mode, setMode] = createSignal<AuthMode>("login")
  const [step, setStep] = createSignal<AuthStep>("credentials")
  const [identifier, setIdentifier] = createSignal("")
  const [email, setEmail] = createSignal("")
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [otpCode, setOtpCode] = createSignal("")
  const [totpChallengeToken, setTotpChallengeToken] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [statusError, setStatusError] = createSignal<string | null>(null)
  const [usageError, setUsageError] = createSignal<string | null>(null)
  const [info, setInfo] = createSignal<string | null>(null)

  const formatErr = (err: unknown, fallback: string) =>
    err instanceof Error && err.message.trim() ? err.message : fallback

  const refreshAccount = async () => {
    setLoadingStatus(true)
    setStatusError(null)
    setUsageError(null)
    try {
      const current = await api.status()
      if (current.ok === false || typeof current.authenticated !== "boolean") {
        setStatus(null)
        setUsage(null)
        setStatusError(current.message ?? "Impossible de vérifier le statut de votre session mAI.")
        return
      }
      setStatus(current)
      if (current.authenticated) {
        const usageRes = await api.usage()
        if (usageRes.ok) {
          setUsage(usageRes)
        } else {
          setUsage(null)
          setUsageError(usageRes.message || "Impossible de charger votre quota hebdomadaire mAI.")
        }
      } else {
        setUsage(null)
      }
    } catch (err) {
      setStatus(null)
      setUsage(null)
      setStatusError(formatErr(err, "Impossible de joindre le serveur local mAI Code."))
    } finally {
      setLoadingStatus(false)
    }
  }

  onMount(() => {
    void refreshAccount()
  })

  const completeAuth = async () => {
    setStatusError(null)
    setError(null)
    await refreshAccount()
    showToast({ variant: "success", title: "Compte mAI connecté" })
    props.onConnected?.("mai")
    props.onDone?.()
    dialog.close()
  }

  const handleSubmitCredentials = async (event: Event) => {
    event.preventDefault()
    if (busy()) return
    setError(null)
    setInfo(null)

    if (mode() === "login") {
      const id = identifier().trim()
      if (!id) {
        setError("L'adresse e-mail ou le nom d'utilisateur est requis.")
        return
      }
      if (!password()) {
        setError("Le mot de passe est requis.")
        return
      }
    } else {
      const cleanEmail = email().trim()
      const cleanUsername = username().trim().toLowerCase()
      if (!cleanEmail.includes("@") || !cleanEmail.includes(".")) {
        setError("Veuillez saisir une adresse e-mail valide.")
        return
      }
      if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUsername)) {
        setError("Le nom d'utilisateur doit contenir 2 à 30 caractères [a-z0-9_] avec au moins une lettre ou '_'.")
        return
      }
      if (!password()) {
        setError("Le mot de passe est requis.")
        return
      }
    }

    setBusy(true)
    try {
      if (mode() === "login") {
        const res = await api.login(identifier().trim(), password())
        if (!res.ok) {
          setError(res.message ?? "Identifiants mAI invalides.")
          return
        }
        if (res.status === "totp_required" && res.totpChallengeToken) {
          setEmail(res.email ?? identifier().trim())
          setTotpChallengeToken(res.totpChallengeToken)
          setOtpCode("")
          setStep("totp")
          return
        }
        if (res.status === "authenticated") {
          await completeAuth()
          return
        }
        setEmail(res.email ?? identifier().trim())
        setOtpCode("")
        setStep("otp")
        setInfo("Un code de vérification a été envoyé à votre adresse e-mail.")
        return
      }

      const res = await api.register(email().trim(), username().trim().toLowerCase(), password())
      if (!res.ok) {
        setError(res.message ?? "Impossible de créer votre compte mAI.")
        return
      }
      setOtpCode("")
      setStep("otp")
      setInfo("Un code de vérification a été envoyé par e-mail.")
    } catch (err) {
      setError(formatErr(err, "Impossible de se connecter à mAI pour le moment. Veuillez réessayer."))
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitCode = async (event: Event) => {
    event.preventDefault()
    if (busy()) return
    setError(null)
    setInfo(null)
    const code = otpCode().trim()
    if (!code) {
      setError(
        step() === "totp"
          ? "Veuillez saisir votre code 2FA (TOTP)."
          : "Veuillez saisir le code OTP envoyé par e-mail.",
      )
      return
    }
    setBusy(true)
    try {
      const res =
        step() === "totp"
          ? await api.verifyTotp(totpChallengeToken(), code)
          : mode() === "login"
            ? await api.verifyLogin(email().trim(), code)
            : await api.verifyRegister(email().trim(), username().trim().toLowerCase(), password(), code)

      if (!res.ok) {
        setError(res.message ?? "Code de vérification invalide ou expiré.")
        return
      }
      if (res.status === "totp_required" && res.totpChallengeToken) {
        setTotpChallengeToken(res.totpChallengeToken)
        setOtpCode("")
        setStep("totp")
        return
      }
      await completeAuth()
    } catch (err) {
      setError(formatErr(err, "Impossible de vérifier le code pour le moment. Veuillez réessayer."))
    } finally {
      setBusy(false)
    }
  }

  const handleResend = async () => {
    if (busy()) return
    if (!email().trim()) {
      setError("Adresse e-mail manquante pour renvoyer le code de vérification.")
      return
    }
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      const res = await api.resendCode(email().trim(), mode())
      if (!res.ok) {
        setError(res.message || "Impossible de renvoyer le code OTP.")
        return
      }
      setInfo(res.message || "Un nouveau code OTP a été envoyé par e-mail.")
    } catch (err) {
      setError(formatErr(err, "Impossible de renvoyer le code OTP pour le moment. Veuillez réessayer."))
    } finally {
      setBusy(false)
    }
  }

  const handleLogout = async () => {
    if (busy()) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.logout()
      if (res && res.ok === false) {
        const message = res.message ?? "Impossible de terminer la déconnexion sur le serveur mAI."
        setError(message)
        showToast({ variant: "error", title: message })
        return
      }
      setStep("credentials")
      setPassword("")
      setOtpCode("")
      await refreshAccount()
      showToast({ variant: "default", title: "Déconnecté de mAI" })
    } catch (err) {
      const message = formatErr(err, "Impossible de se déconnecter de mAI pour le moment.")
      setError(message)
      showToast({ variant: "error", title: message })
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (next: AuthMode) => {
    setMode(next)
    setStep("credentials")
    setError(null)
    setInfo(null)
    setOtpCode("")
  }

  const ratio = () => {
    const u = usage()
    if (!u || u.limit <= 0) return 0
    return Math.min(100, Math.round((u.tokensUsed / u.limit) * 100))
  }

  return (
    <Dialog size="normal" fit class="[font-family:var(--v2-font-family-sans)]">
      <DialogHeader closeLabel="Fermer">
        <DialogTitle>Compte mAI</DialogTitle>
      </DialogHeader>
      <DialogBody class="flex flex-col gap-4 px-5 py-4 text-[13px] text-v2-text-text-base">
        <Show
          when={!loadingStatus()}
          fallback={<p class="text-v2-text-text-muted">Vérification de votre session mAI…</p>}
        >
          <Show
            when={status()?.authenticated}
            fallback={
              <div class="flex flex-col gap-4">
                <Show when={statusError()}>
                  {(msg) => (
                    <div class="flex items-center justify-between gap-2 rounded-lg border border-v2-border-border-danger px-3 py-2 text-xs text-v2-state-fg-danger">
                      <span>{msg()}</span>
                      <Button type="button" variant="ghost" size="small" onClick={() => void refreshAccount()}>
                        Réessayer
                      </Button>
                    </div>
                  )}
                </Show>

                <div class="flex items-center gap-2 border-b border-v2-border-border-muted pb-3">
                  <Button
                    type="button"
                    size="small"
                    variant={mode() === "login" ? "submit" : "ghost"}
                    onClick={() => switchMode("login")}
                  >
                    Connexion
                  </Button>
                  <Button
                    type="button"
                    size="small"
                    variant={mode() === "register" ? "submit" : "ghost"}
                    onClick={() => switchMode("register")}
                  >
                    Créer un compte
                  </Button>
                </div>

                <Switch>
                  <Match when={step() === "credentials"}>
                    <form noValidate class="flex flex-col gap-3" onSubmit={(e) => void handleSubmitCredentials(e)}>
                      <Show
                        when={mode() === "login"}
                        fallback={
                          <>
                            <label class="flex flex-col gap-1">
                              <span class="text-xs text-v2-text-text-muted">Adresse e-mail</span>
                              <TextInput
                                type="email"
                                appearance="large"
                                required
                                autofocus
                                placeholder="vous@exemple.com"
                                value={email()}
                                onInput={(e) => setEmail(e.currentTarget.value)}
                              />
                            </label>
                            <label class="flex flex-col gap-1">
                              <span class="text-xs text-v2-text-text-muted">Nom d'utilisateur</span>
                              <TextInput
                                type="text"
                                appearance="large"
                                required
                                placeholder="votre_pseudo"
                                value={username()}
                                onInput={(e) => setUsername(e.currentTarget.value)}
                              />
                            </label>
                          </>
                        }
                      >
                        <label class="flex flex-col gap-1">
                          <span class="text-xs text-v2-text-text-muted">E-mail ou nom d'utilisateur</span>
                          <TextInput
                            type="text"
                            appearance="large"
                            required
                            autofocus
                            placeholder="vous@exemple.com"
                            value={identifier()}
                            onInput={(e) => setIdentifier(e.currentTarget.value)}
                          />
                        </label>
                      </Show>

                      <label class="flex flex-col gap-1">
                        <span class="text-xs text-v2-text-text-muted">Mot de passe</span>
                        <TextInput
                          type="password"
                          appearance="large"
                          required
                          placeholder="Votre mot de passe mAI"
                          value={password()}
                          onInput={(e) => setPassword(e.currentTarget.value)}
                        />
                      </label>

                      <Show when={error()}>
                        {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
                      </Show>

                      <Show when={usageError()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <Show when={error()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <DialogFooter>
                        <Button type="submit" variant="submit" size="large" class="w-full" disabled={busy()}>
                          {busy()
                            ? "Envoi du code OTP…"
                            : mode() === "login"
                              ? "Envoyer le code OTP par e-mail"
                              : "Créer le compte et envoyer l'OTP"}
                        </Button>
                      </DialogFooter>
                    </form>
                  </Match>

                  <Match when={step() === "otp" || step() === "totp"}>
                    <form noValidate class="flex flex-col gap-3" onSubmit={(e) => void handleSubmitCode(e)}>
                      <p class="text-xs text-v2-text-text-muted">
                        {step() === "totp"
                          ? "Saisissez le code à 6 chiffres de votre application 2FA."
                          : `Saisissez le code de vérification envoyé à ${email()}.`}
                      </p>

                      <Show when={info()}>
                        {(msg) => <p class="text-xs text-v2-text-text-muted">{msg()}</p>}
                      </Show>

                      <label class="flex flex-col gap-1">
                        <span class="text-xs text-v2-text-text-muted">
                          {step() === "totp" ? "Code 2FA (TOTP)" : "Code OTP par e-mail"}
                        </span>
                        <TextInput
                          type="text"
                          appearance="large"
                          numeric
                          required
                          autofocus
                          placeholder="123456"
                          value={otpCode()}
                          onInput={(e) => setOtpCode(e.currentTarget.value)}
                        />
                      </label>

                      <Show when={error()}>
                        {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
                      </Show>

                      <div class="flex items-center justify-between gap-2 pt-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="small"
                          disabled={busy()}
                          onClick={() => {
                            setStep("credentials")
                            setError(null)
                          }}
                        >
                          Retour
                        </Button>
                        <Show when={step() === "otp"}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="small"
                            disabled={busy()}
                            onClick={() => void handleResend()}
                          >
                            Renvoyer le code
                          </Button>
                        </Show>
                      </div>

                      <Show when={usageError()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <Show when={error()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <DialogFooter>
                        <Button type="submit" variant="submit" size="large" class="w-full" disabled={busy()}>
                          {busy() ? "Vérification…" : "Vérifier et se connecter"}
                        </Button>
                      </DialogFooter>
                    </form>
                  </Match>
                </Switch>
              </div>
            }
          >
            <div class="flex flex-col gap-4">
              <div class="flex items-center justify-between gap-3 rounded-lg border border-v2-border-border-muted p-3">
                <div class="flex min-w-0 flex-col gap-0.5">
                  <span class="truncate font-[530]">{status()?.email ?? status()?.username ?? "Compte mAI"}</span>
                  <span class="text-xs text-v2-text-text-muted">
                    {status()?.source === "handoff"
                      ? "Session transmise automatiquement depuis mAI Desktop"
                      : "Connecté via la session mAI locale"}
                  </span>
                </div>
                <Badge>{status()?.tier ?? usage()?.tier ?? "Free"}</Badge>
              </div>

              <Show when={usage()}>
                {(u) => (
                  <div class="flex flex-col gap-2 rounded-lg border border-v2-border-border-muted p-3">
                    <div class="flex items-center justify-between text-xs">
                      <span class="text-v2-text-text-muted">Quota hebdomadaire mAI</span>
                      <span class="tabular-nums font-[530]">
                        {formatMaiTokens(u().tokensUsed)} / {formatMaiTokens(u().limit)} jetons ({ratio()}%)
                      </span>
                    </div>
                    <div class="h-1.5 w-full overflow-hidden rounded-full bg-v2-overlay-simple-overlay-hover">
                      <div
                        class="h-full rounded-full bg-v2-text-text-base transition-[width]"
                        style={{ width: `${ratio()}%` }}
                      />
                    </div>
                    <Show when={formatMaiResetDate(u().resetAt)}>
                      {(resetLabel) => (
                        <span class="text-xs text-v2-text-text-muted">Réinitialisation le {resetLabel()}</span>
                      )}
                    </Show>
                  </div>
                )}
              </Show>

              <Show when={usageError()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <Show when={error()}>
                {(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}
              </Show>

              <DialogFooter>
                <Show when={status()?.source !== "handoff"}>
                  <Button type="button" variant="danger" size="normal" disabled={busy()} onClick={() => void handleLogout()}>
                    Se déconnecter
                  </Button>
                </Show>
                <Button type="button" variant="ghost" size="normal" class="ms-auto" onClick={() => dialog.close()}>
                  Fermer
                </Button>
              </DialogFooter>
            </div>
          </Show>
        </Show>
      </DialogBody>
    </Dialog>
  )
}

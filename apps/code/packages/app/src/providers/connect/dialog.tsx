import { Badge } from "@mdevs/mai-ui/badge"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@mdevs/mai-ui/dialog"
import { Icon } from "@mdevs/mai-ui/icon"
import { TextInput } from "@mdevs/mai-ui/text-input"
import { type Component, createSignal, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import type { ModelSelection } from "@/providers/models/selection"
import { showToast } from "@/shell/notifications/toast"
import { type MaiAuthStatus, type MaiAuthUsageSnapshot, useMaiAccountApi } from "./mai-auth-client"
import { formatMaiTierLabel, MaiQuotaSections } from "./mai-quota"
import { normalizeOtpDigits, OTP_CODE_LENGTH, OtpInput6 } from "./otp-input"

const LAST_IDENTIFIER_STORAGE_KEY = "maicli:last-identifier"
const RESEND_COOLDOWN_SECONDS = 30

function readStoredIdentifier(): string {
  try {
    return typeof window !== "undefined" ? (window.localStorage.getItem(LAST_IDENTIFIER_STORAGE_KEY) ?? "") : ""
  } catch {
    return ""
  }
}

function writeStoredIdentifier(value: string): void {
  try {
    if (typeof window === "undefined") return
    const trimmed = value.trim()
    if (trimmed) {
      window.localStorage.setItem(LAST_IDENTIFIER_STORAGE_KEY, trimmed)
    }
  } catch {
    // Stockage local indisponible (sandbox / navigation privée).
  }
}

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
  const [identifier, setIdentifier] = createSignal(readStoredIdentifier())
  const [email, setEmail] = createSignal("")
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [showPassword, setShowPassword] = createSignal(false)
  const [otpCode, setOtpCode] = createSignal("")
  const [totpChallengeToken, setTotpChallengeToken] = createSignal("")
  const [resendCooldown, setResendCooldown] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [statusError, setStatusError] = createSignal<string | null>(null)
  const [usageError, setUsageError] = createSignal<string | null>(null)
  const [info, setInfo] = createSignal<string | null>(null)

  let cooldownTimer: ReturnType<typeof setInterval> | undefined
  const clearCooldownTimer = () => {
    if (cooldownTimer !== undefined) {
      clearInterval(cooldownTimer)
      cooldownTimer = undefined
    }
  }
  const startResendCooldown = (seconds = RESEND_COOLDOWN_SECONDS) => {
    clearCooldownTimer()
    setResendCooldown(seconds)
    cooldownTimer = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearCooldownTimer()
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  onCleanup(() => {
    clearCooldownTimer()
  })

  const usernameValid = () => /^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(username().trim().toLowerCase())
  const emailValid = () => {
    const clean = email().trim()
    return clean.includes("@") && clean.includes(".")
  }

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
      setStatusError(formatErr(err, "Impossible de joindre le serveur local mAICLI."))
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
      if (!emailValid()) {
        setError("Veuillez saisir une adresse e-mail valide.")
        return
      }
      if (!usernameValid()) {
        setError("Le nom d'utilisateur doit contenir 2 à 30 caractères [a-z0-9_] avec au moins une lettre ou '_'.")
        return
      }
      if (!password()) {
        setError("Le mot de passe est requis.")
        return
      }
      if (password().length < 8) {
        setError("Le mot de passe doit contenir au moins 8 caractères.")
        return
      }
    }

    setBusy(true)
    try {
      if (mode() === "login") {
        const cleanIdentifier = identifier().trim()
        const res = await api.login(cleanIdentifier, password())
        if (!res.ok) {
          setError(res.message ?? "Identifiants mAI invalides.")
          return
        }
        writeStoredIdentifier(cleanIdentifier)
        if (res.status === "totp_required" && res.totpChallengeToken) {
          setEmail(res.email ?? cleanIdentifier)
          setTotpChallengeToken(res.totpChallengeToken)
          setOtpCode("")
          setShowPassword(false)
          setStep("totp")
          return
        }
        if (res.status === "authenticated") {
          await completeAuth()
          return
        }
        setEmail(res.email ?? cleanIdentifier)
        setOtpCode("")
        setShowPassword(false)
        setStep("otp")
        startResendCooldown()
        setInfo("Un code de vérification à 6 chiffres a été envoyé à votre adresse e-mail.")
        return
      }

      const res = await api.register(email().trim(), username().trim().toLowerCase(), password())
      if (!res.ok) {
        setError(res.message ?? "Impossible de créer votre compte mAI.")
        return
      }
      writeStoredIdentifier(email().trim())
      setOtpCode("")
      setShowPassword(false)
      setStep("otp")
      startResendCooldown()
      setInfo("Un code de vérification à 6 chiffres a été envoyé par e-mail.")
    } catch (err) {
      setError(formatErr(err, "Impossible de se connecter à mAI pour le moment. Veuillez réessayer."))
    } finally {
      setBusy(false)
    }
  }

  const submitVerificationCode = async (rawCode = otpCode()) => {
    if (busy()) return
    setError(null)
    setInfo(null)
    const code =
      step() === "totp" ? normalizeOtpDigits(rawCode, OTP_CODE_LENGTH) : normalizeOtpDigits(rawCode, OTP_CODE_LENGTH)
    if (code.length !== OTP_CODE_LENGTH) {
      setError(
        step() === "totp"
          ? "Veuillez saisir les 6 chiffres de votre code 2FA (TOTP)."
          : "Veuillez saisir les 6 chiffres du code OTP envoyé par e-mail.",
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

  const handleSubmitCode = async (event: Event) => {
    event.preventDefault()
    await submitVerificationCode()
  }

  const handleResend = async () => {
    if (busy() || resendCooldown() > 0) return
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
      startResendCooldown()
      setInfo(res.message || "Un nouveau code OTP à 6 chiffres a été envoyé par e-mail.")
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
      clearCooldownTimer()
      setResendCooldown(0)
      setStep("credentials")
      setPassword("")
      setShowPassword(false)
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
    clearCooldownTimer()
    setResendCooldown(0)
    setMode(next)
    setStep("credentials")
    setShowPassword(false)
    setError(null)
    setInfo(null)
    setOtpCode("")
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

                <div class="flex items-center justify-between gap-2 border-b border-v2-border-border-muted pb-3">
                  <div class="flex items-center gap-2">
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
                  <div class="flex items-center gap-1.5 text-[11px]" aria-label="Progression de la connexion">
                    <span
                      class="rounded px-1.5 py-0.5 border"
                      classList={{
                        "border-v2-border-border-focus text-v2-text-text-base font-medium": step() === "credentials",
                        "border-v2-border-border-muted text-v2-text-text-muted": step() !== "credentials",
                      }}
                    >
                      {step() === "credentials" ? "1. Identifiants" : "✓ Identifiants"}
                    </span>
                    <span
                      class="rounded px-1.5 py-0.5 border"
                      classList={{
                        "border-v2-border-border-focus text-v2-text-text-base font-medium": step() === "otp",
                        "border-v2-border-border-muted text-v2-text-text-muted": step() !== "otp",
                      }}
                    >
                      {step() === "totp" ? "✓ Code" : "2. Code 6 chiffres"}
                    </span>
                    <Show when={step() === "totp"}>
                      <span class="rounded border border-v2-border-border-focus px-1.5 py-0.5 font-medium text-v2-text-text-base">
                        3. 2FA
                      </span>
                    </Show>
                  </div>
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
                                class="w-full"
                                type="email"
                                appearance="large"
                                required
                                autofocus
                                invalid={email().trim().length > 0 && !emailValid()}
                                placeholder="vous@exemple.com"
                                value={email()}
                                onInput={(e) => setEmail(e.currentTarget.value)}
                              />
                            </label>
                            <label class="flex flex-col gap-1">
                              <span class="text-xs text-v2-text-text-muted">Nom d'utilisateur</span>
                              <TextInput
                                class="w-full"
                                type="text"
                                appearance="large"
                                required
                                invalid={username().trim().length > 0 && !usernameValid()}
                                placeholder="votre_pseudo"
                                value={username()}
                                onInput={(e) => setUsername(e.currentTarget.value)}
                              />
                              <Show when={username().trim().length > 0 && !usernameValid()}>
                                <span class="text-[11px] text-v2-text-text-muted">
                                  2 à 30 caractères [a-z0-9_] avec au moins une lettre ou « _ ».
                                </span>
                              </Show>
                            </label>
                          </>
                        }
                      >
                        <label class="flex flex-col gap-1">
                          <span class="text-xs text-v2-text-text-muted">E-mail ou nom d'utilisateur</span>
                          <TextInput
                            class="w-full"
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
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs text-v2-text-text-muted">Mot de passe</span>
                          <Show when={mode() === "login"}>
                            <a
                              href="https://mai-officiel.vercel.app/login"
                              target="_blank"
                              rel="noopener noreferrer"
                              class="text-[11px] text-v2-text-text-muted underline hover:text-v2-text-text-base"
                            >
                              Mot de passe oublié ?
                            </a>
                          </Show>
                        </div>
                        <TextInput
                          class="w-full"
                          type={showPassword() ? "text" : "password"}
                          appearance="large"
                          required
                          invalid={mode() === "register" && password().length > 0 && password().length < 8}
                          placeholder="Votre mot de passe mAI"
                          value={password()}
                          onInput={(e) => setPassword(e.currentTarget.value)}
                          trailing={
                            <button
                              type="button"
                              aria-label={showPassword() ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                              title={showPassword() ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                              class="flex items-center justify-center rounded px-1.5 py-1 text-v2-text-text-muted hover:text-v2-text-text-base"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setShowPassword((prev) => !prev)}
                            >
                              <Icon name={showPassword() ? "outline-eye-slash" : "eye"} size="small" />
                            </button>
                          }
                        />
                        <Show when={mode() === "register" && password().length > 0 && password().length < 8}>
                          <span class="text-[11px] text-v2-text-text-muted">
                            Minimum 8 caractères requis ({password().length}/8).
                          </span>
                        </Show>
                      </label>

                      <Show when={error()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

                      <Show when={usageError()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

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
                          ? "Saisissez ou collez le code à 6 chiffres de votre application 2FA."
                          : `Saisissez ou collez le code à 6 chiffres envoyé à ${email()}.`}
                      </p>

                      <Show when={info()}>{(msg) => <p class="text-xs text-v2-text-text-muted">{msg()}</p>}</Show>

                      <div class="flex flex-col gap-2">
                        <span class="text-xs text-v2-text-text-muted">
                          {step() === "totp" ? "Code 2FA (TOTP)" : "Code OTP à 6 chiffres"}
                        </span>
                        <OtpInput6
                          value={otpCode()}
                          onChange={(next) => {
                            setOtpCode(next)
                            if (error()) setError(null)
                          }}
                          onComplete={(code) => void submitVerificationCode(code)}
                          disabled={busy()}
                          autoFocus
                          error={Boolean(error())}
                          ariaLabelPrefix={step() === "totp" ? "Chiffre 2FA" : "Chiffre OTP"}
                        />
                      </div>

                      <Show when={error()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

                      <div class="flex items-center justify-between gap-2 pt-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="small"
                          disabled={busy()}
                          onClick={() => {
                            clearCooldownTimer()
                            setResendCooldown(0)
                            setStep("credentials")
                            setShowPassword(false)
                            setOtpCode("")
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
                            disabled={busy() || resendCooldown() > 0}
                            onClick={() => void handleResend()}
                          >
                            {resendCooldown() > 0 ? `Renvoyer (${resendCooldown()}s)` : "Renvoyer le code"}
                          </Button>
                        </Show>
                      </div>

                      <Show when={usageError()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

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
                <span class="min-w-0 truncate font-[530]">{status()?.email ?? status()?.username ?? "Compte mAI"}</span>
                <Badge>{formatMaiTierLabel(status()?.tier ?? usage()?.tier)}</Badge>
              </div>

              <Show when={usage()}>{(u) => <MaiQuotaSections usage={u()} compact />}</Show>

              <Show when={usageError()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

              <Show when={error()}>{(msg) => <p class="text-xs text-v2-state-fg-danger">{msg()}</p>}</Show>

              <DialogFooter>
                <Show when={status()?.source !== "handoff"}>
                  <Button
                    type="button"
                    variant="danger"
                    size="normal"
                    disabled={busy()}
                    onClick={() => void handleLogout()}
                  >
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

import { Badge } from "@mdevs/mai-ui/badge"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { DialogConnectProvider } from "@/providers/connect/dialog"
import {
  formatMaiResetDate,
  formatMaiTokens,
  type MaiAuthStatus,
  type MaiAuthUsageSnapshot,
  useMaiAccountApi,
} from "@/providers/connect/mai-auth-client"
import { showToast } from "@/shell/notifications/toast"
import { createSignal, type Component, type JSX, onMount, Show } from "solid-js"
import "@/settings/settings.css"

/**
 * Panneau de paramètres du compte mAI unique.
 * Aucun fournisseur tiers ni clé API externe n'est configurable dans mAI Code.
 */
export const SettingsProviders: Component<{
  directory: string | undefined
  onSelectProvider?: (providerID: string) => void
  headerAction?: JSX.Element
}> = (props) => {
  const dialog = useDialog()
  const api = useMaiAccountApi()

  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal(false)
  const [status, setStatus] = createSignal<MaiAuthStatus | null>(null)
  const [usage, setUsage] = createSignal<MaiAuthUsageSnapshot | null>(null)
  const [usageError, setUsageError] = createSignal<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setUsageError(null)
    try {
      const current = await api.status()
      if (current.ok === false || typeof current.authenticated !== "boolean") {
        setStatus(null)
        setUsage(null)
        setUsageError(current.message ?? "Impossible de vérifier le statut de votre session mAI.")
        return
      }
      setStatus(current)
      if (current.authenticated) {
        const usageRes = await api.usage()
        if (usageRes.ok) {
          setUsage(usageRes)
        } else {
          setUsage(null)
          setUsageError(usageRes.message ?? "Impossible de récupérer votre quota mAI.")
        }
      } else {
        setUsage(null)
      }
    } catch (err) {
      setStatus(null)
      setUsage(null)
      setUsageError(
        err instanceof Error && err.message.trim()
          ? err.message
          : "Impossible de joindre le serveur local pour vérifier votre session mAI.",
      )
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
  })

  const openLoginDialog = () => {
    void dialog.show(
      () => (
        <DialogConnectProvider
          directory={props.directory}
          defaultLocation={props.directory === undefined}
          onConnected={() => void refresh()}
          onDone={() => void refresh()}
        />
      ),
      () => void refresh(),
    )
  }

  const handleLogout = async () => {
    if (busy()) return
    setBusy(true)
    setUsageError(null)
    try {
      const res = await api.logout()
      if (res && res.ok === false) {
        const msg = res.message ?? "Impossible de terminer la déconnexion sur le serveur mAI."
        setUsageError(msg)
        showToast({ variant: "error", title: msg })
        return
      }
      showToast({ variant: "default", title: "Déconnecté de mAI" })
      await refresh()
    } catch (err) {
      const msg = err instanceof Error && err.message.trim() ? err.message : "Impossible de se déconnecter de mAI."
      setUsageError(msg)
      showToast({ variant: "error", title: msg })
    } finally {
      setBusy(false)
    }
  }

  const ratio = () => {
    const u = usage()
    if (!u || u.limit <= 0) return 0
    return Math.min(100, Math.round((u.tokensUsed / u.limit) * 100))
  }

  return (
    <div class="settings-panel settings-providers-panel">
      <div class="settings-header">
        <div class="settings-header-copy">
          <h2 class="settings-title">Compte mAI &amp; Quota</h2>
          <p class="settings-description">
            mAI Code utilise uniquement votre compte mAI et le fournisseur souverain mAI.
          </p>
        </div>
        {props.headerAction}
      </div>

      <Show
        when={!loading()}
        fallback={<p class="text-sm text-v2-text-text-muted">Chargement de votre compte mAI…</p>}
      >
        <div class="flex flex-col gap-4 rounded-xl border border-v2-border-border-muted p-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-col gap-1">
              <div class="flex items-center gap-2">
                <span class="font-[530] text-v2-text-text-base">
                  {status()?.authenticated
                    ? (status()?.email ?? status()?.username ?? "Connecté à mAI")
                    : "Non connecté à mAI"}
                </span>
                <Show when={status()?.authenticated}>
                  <Badge>{status()?.tier ?? usage()?.tier ?? "Free"}</Badge>
                </Show>
              </div>
              <p class="text-xs text-v2-text-text-muted">
                {status()?.authenticated
                  ? status()?.source === "handoff"
                    ? "Session transmise automatiquement depuis mAI Desktop."
                    : "Session mAI locale stockée de manière sécurisée."
                  : "Connectez-vous avec votre e-mail mAI et un code OTP pour utiliser les modèles mAI."}
              </p>
            </div>

            <div class="flex items-center gap-2">
              <Show
                when={status()?.authenticated}
                fallback={
                  <Button type="button" variant="submit" size="normal" onClick={openLoginDialog}>
                    Se connecter à mAI
                  </Button>
                }
              >
                <Button type="button" variant="ghost" size="normal" disabled={busy()} onClick={() => void refresh()}>
                  Actualiser
                </Button>
                <Show when={props.onSelectProvider}>
                  {(onSelect) => (
                    <Button type="button" variant="neutral" size="normal" onClick={() => onSelect()("mai")}>
                      Voir les modèles mAI
                    </Button>
                  )}
                </Show>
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
              </Show>
            </div>
          </div>

          <Show when={usage()}>
            {(u) => (
              <div class="flex flex-col gap-2 border-t border-v2-border-border-muted pt-3">
                <div class="flex items-center justify-between text-xs">
                  <span class="text-v2-text-text-muted">Utilisation hebdomadaire des jetons</span>
                  <span class="tabular-nums font-[530]">
                    {formatMaiTokens(u().tokensUsed)} / {formatMaiTokens(u().limit)} jetons ({ratio()}%)
                  </span>
                </div>
                <div class="h-2 w-full overflow-hidden rounded-full bg-v2-overlay-simple-overlay-hover">
                  <div
                    class="h-full rounded-full bg-v2-text-text-base transition-[width]"
                    style={{ width: `${ratio()}%` }}
                  />
                </div>
                <Show when={formatMaiResetDate(u().resetAt)}>
                  {(resetLabel) => (
                    <span class="text-xs text-v2-text-text-muted">
                      Réinitialisation du quota le {resetLabel()}
                    </span>
                  )}
                </Show>
              </div>
            )}
          </Show>

          <Show when={usageError()}>
            {(message) => (
              <div class="flex items-center justify-between gap-2 border-t border-v2-border-border-muted pt-3">
                <span class="text-xs text-v2-state-fg-danger">{message()}</span>
                <Button type="button" variant="ghost" size="small" onClick={openLoginDialog}>
                  Se reconnecter
                </Button>
              </div>
            )}
          </Show>
        </div>
      </Show>
    </div>
  )
}

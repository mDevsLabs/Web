import { For, Show, createSignal, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout } from "../ui/dialog"
import { useToast } from "../ui/toast"

type AuthorizedRootItem = {
  id: string
  label: string
  path: string
  status: string
}

type DeviceItem = {
  id: string
  name: string
  platform: string
  cliVersion: string
  fingerprint: string
  availabilityMode: "background_service" | "cli_only"
  presence: "online" | "cli_only" | "offline"
  lastSeenAt: string | null
  roots?: AuthorizedRootItem[]
}

function presenceLabel(presence: DeviceItem["presence"]): string {
  if (presence === "online") return "En ligne"
  if (presence === "cli_only") return "CLI ouvert seulement"
  return "Hors ligne"
}

function availabilityLabel(mode: DeviceItem["availabilityMode"]): string {
  return mode === "background_service" ? "Service d'arrière-plan" : "CLI ouvert seulement"
}

export function DialogDevices() {
  const client = useClient()
  const data = useData()
  const location = useLocation()
  const theme = useTheme().surface("dialog")
  const toast = useToast()

  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [devices, setDevices] = createSignal<DeviceItem[]>([])
  const [limit, setLimit] = createSignal(5)
  const [currentFingerprint, setCurrentFingerprint] = createSignal<string | null>(null)
  const [authorizing, setAuthorizing] = createSignal(false)

  const currentDir = () => location.ref?.directory ?? data.location.default().directory

  const loadDevices = async () => {
    setLoading(true)
    setError(null)
    try {
      const base = (client.url ?? "").replace(/\/+$/, "")
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/devices`, { headers })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        devices?: DeviceItem[]
        limit?: number
        currentFingerprint?: string
        message?: string
      }
      if (payload.currentFingerprint) setCurrentFingerprint(payload.currentFingerprint)
      if (!res.ok || payload.ok === false) {
        setError(payload.message ?? `Impossible de charger vos appareils (HTTP ${res.status}).`)
        setDevices([])
      } else {
        setDevices(Array.isArray(payload.devices) ? payload.devices : [])
        if (typeof payload.limit === "number") setLimit(payload.limit)
      }
    } catch {
      setError("Serveur local ou registre d'appareils mAI injoignable.")
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void loadDevices()
  })

  const currentDevice = () => {
    const fp = currentFingerprint()
    if (!fp) return undefined
    return devices().find((d) => d.fingerprint === fp)
  }

  const currentDirAuthorized = () => {
    const dir = currentDir()
    const dev = currentDevice()
    if (!dir || !dev?.roots) return false
    return dev.roots.some((r) => r.status === "approved" && (dir === r.path || dir.startsWith(`${r.path}/`)))
  }

  const authorizeCurrentDir = async () => {
    const dev = currentDevice()
    const dir = currentDir()
    if (!dev || !dir || authorizing()) return
    setAuthorizing(true)
    try {
      const base = (client.url ?? "").replace(/\/+$/, "")
      const headers = new Headers(client.headers)
      headers.set("Content-Type", "application/json")
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/devices/roots`, {
        method: "POST",
        headers,
        body: JSON.stringify({ deviceId: dev.id, path: dir }),
      })
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
      if (!res.ok || payload.ok === false) {
        toast.show({
          variant: "error",
          message: payload.message ?? "Impossible d'autoriser ce dossier.",
        })
      } else {
        toast.show({ variant: "success", message: `Racine autorisée : ${dir}` })
        await loadDevices()
      }
    } catch {
      toast.show({ variant: "error", message: "Erreur réseau lors de l'autorisation du dossier." })
    } finally {
      setAuthorizing(false)
    }
  }

  const presenceColor = (presence: DeviceItem["presence"]) => {
    if (presence === "online") return theme.text.feedback.success.base
    if (presence === "cli_only") return theme.text.feedback.warning.base
    return theme.text.muted
  }

  return (
    <DialogLayout header={<DialogHeader title="Appareils & dossiers autorisés" />}>
      <box flexDirection="column" gap={1}>
        <text fg={theme.text.muted} wrapMode="word">
          Dossier courant : <span style={{ fg: theme.text.base }}>{currentDir()}</span>
        </text>

        <Show when={!loading()} fallback={<text fg={theme.text.muted}>Chargement des appareils mAI…</text>}>
          <Show
            when={!error()}
            fallback={
              <text fg={theme.text.feedback.warning.base} wrapMode="word">
                {error()}
              </text>
            }
          >
            <text fg={theme.text.base}>
              <b>
                {devices().length} / {limit()}
              </b>{" "}
              appareil{devices().length > 1 ? "s" : ""} enregistré{devices().length > 1 ? "s" : ""}
            </text>

            <Show
              when={devices().length > 0}
              fallback={
                <text fg={theme.text.muted} wrapMode="word">
                  Aucun appareil enregistré pour le moment. Connectez-vous avec « mai login » pour enregistrer cette
                  machine.
                </text>
              }
            >
              <box flexDirection="column" gap={1}>
                <For each={devices()}>
                  {(device) => {
                    const isHere = device.fingerprint === currentFingerprint()
                    const approvedRoots = (device.roots ?? []).filter((r) => r.status === "approved")
                    return (
                      <box flexDirection="column">
                        <box flexDirection="row" gap={1}>
                          <text flexShrink={0} style={{ fg: presenceColor(device.presence) }}>
                            ●
                          </text>
                          <text fg={theme.text.base} wrapMode="word">
                            <b>{device.name}</b>
                            {isHere ? " (cet appareil)" : ""}{" "}
                            <span style={{ fg: theme.text.muted }}>
                              — {presenceLabel(device.presence)} · {availabilityLabel(device.availabilityMode)} · v
                              {device.cliVersion}
                            </span>
                          </text>
                        </box>
                        <Show
                          when={approvedRoots.length > 0}
                          fallback={
                            <text fg={theme.text.muted}>
                              {"  "}Aucune racine autorisée (accès distant bloqué par défaut)
                            </text>
                          }
                        >
                          <For each={approvedRoots}>
                            {(root) => (
                              <text fg={theme.text.muted} wrapMode="word">
                                {"  "}↳ {root.path}
                              </text>
                            )}
                          </For>
                        </Show>
                      </box>
                    )
                  }}
                </For>
              </box>
            </Show>

            <Show when={currentDevice() && !currentDirAuthorized()}>
              <box
                onMouseUp={() => {
                  void authorizeCurrentDir()
                }}
              >
                <text fg={theme.text.feedback.success.base} wrapMode="word">
                  {authorizing()
                    ? "Autorisation en cours…"
                    : "[Cliquer ici pour autoriser le dossier courant sur cet appareil]"}
                </text>
              </box>
            </Show>

            <text fg={theme.text.muted} wrapMode="word">
              Commandes : « mai appareils liste|renommer|révoquer » · « mai dossiers ajouter|liste|retirer »
            </text>
          </Show>
        </Show>
      </box>
    </DialogLayout>
  )
}

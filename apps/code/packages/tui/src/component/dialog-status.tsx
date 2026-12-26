import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout } from "../ui/dialog"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { For, Match, Switch, Show, createMemo, createSignal, onMount } from "solid-js"

type DeviceSummary = {
  devicesCount: number
  limit: number
  currentDeviceName?: string
  currentDevicePresence?: string
  rootsCount: number
}

export function DialogStatus() {
  const client = useClient()
  const data = useData()
  const location = useLocation()
  const theme = useTheme().surface("dialog")
  const [deviceInfo, setDeviceInfo] = createSignal<DeviceSummary | null>(null)

  const currentDir = () => location.ref?.directory ?? data.location.default().directory
  const mcp = createMemo(() => data.location.mcp.server.list() ?? [])

  onMount(async () => {
    try {
      const base = (client.url ?? "").replace(/\/+$/, "")
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/devices`, { headers })
      if (!res.ok) return
      const payload = (await res.json().catch(() => null)) as {
        devices?: Array<{
          name: string
          fingerprint: string
          presence: string
          roots?: Array<{ status: string }>
        }>
        limit?: number
        currentFingerprint?: string
      } | null
      if (!payload || !Array.isArray(payload.devices)) return
      const current = payload.devices.find((d) => d.fingerprint === payload.currentFingerprint)
      setDeviceInfo({
        devicesCount: payload.devices.length,
        limit: payload.limit ?? 5,
        currentDeviceName: current?.name,
        currentDevicePresence: current?.presence,
        rootsCount: (current?.roots ?? []).filter((r) => r.status === "approved").length,
      })
    } catch {
      // Hors ligne : on affiche quand même l'état local et MCP.
    }
  })

  const color = (status: string) => {
    if (status === "connected") return theme.text.feedback.success.base
    if (status === "failed") return theme.text.feedback.error.base
    if (status === "needs_auth") return theme.text.feedback.warning.base
    return theme.text.muted
  }
  return (
    <DialogLayout header={<DialogHeader title="État · Appareil & MCP" />}>
      <box flexDirection="column" gap={1}>
        <box flexDirection="column">
          <text fg={theme.text.base}>
            <b>Exécution & Appareil</b>
          </text>
          <text fg={theme.text.muted} wrapMode="word">
            Dossier courant : <span style={{ fg: theme.text.base }}>{currentDir()}</span>
          </text>
          <Show
            when={deviceInfo()}
            fallback={
              <text fg={theme.text.muted}>Appareils mAI : hors ligne ou non connecté (/login ou /appareils)</text>
            }
          >
            {(info) => (
              <text fg={theme.text.muted} wrapMode="word">
                Appareil : <span style={{ fg: theme.text.base }}>{info().currentDeviceName ?? "Non enregistré"}</span> ·{" "}
                {info().devicesCount}/{info().limit} appareils · {info().rootsCount} racine
                {info().rootsCount > 1 ? "s" : ""} autorisée{info().rootsCount > 1 ? "s" : ""}
              </text>
            )}
          </Show>
        </box>

        <Show when={mcp().length > 0} fallback={<text fg={theme.text.base}>Aucun serveur MCP</text>}>
          <box>
            <text fg={theme.text.base}>
              {mcp().length} serveur{mcp().length === 1 ? "" : "s"} MCP
            </text>
            <For each={mcp()}>
              {(item) => (
                <box flexDirection="row" gap={1}>
                  <text flexShrink={0} style={{ fg: color(item.status.status) }}>
                    •
                  </text>
                  <text fg={theme.text.base} wrapMode="word">
                    <b>{item.name}</b>{" "}
                    <span style={{ fg: theme.text.muted }}>
                      <Switch fallback={item.status.status}>
                        <Match when={item.status.status === "connected"}>Connecté</Match>
                        <Match when={item.status.status === "failed" && item.status}>{(val) => val().error}</Match>
                        <Match when={item.status.status === "disabled"}>Désactivé dans la configuration</Match>
                        <Match when={item.status.status === "needs_auth" && item.status}>
                          {(val) => `Authentification requise : ${val().error}`}
                        </Match>
                      </Switch>
                    </span>
                  </text>
                </box>
              )}
            </For>
          </box>
        </Show>
      </box>
    </DialogLayout>
  )
}

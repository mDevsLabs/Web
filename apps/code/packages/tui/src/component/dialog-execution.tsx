import { For, Show, createSignal, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocal } from "../context/local"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout } from "../ui/dialog"

type SyncedConversation = {
  id: string
  title: string
  mode: "chat" | "agent" | "plan" | "may"
  executionTarget: "cloud" | "device"
  executionDirectory: string | null
  updatedAt?: string
}

function modeLabel(mode: SyncedConversation["mode"]): string {
  if (mode === "plan") return "Plan"
  if (mode === "agent") return "Agent"
  if (mode === "may") return "May"
  return "Chat"
}

function targetLabel(conv: SyncedConversation): string {
  if (conv.executionTarget === "device") {
    return conv.executionDirectory ? `Appareil · ${conv.executionDirectory}` : "Appareil local"
  }
  return "Cloud"
}

export function DialogExecution() {
  const client = useClient()
  const data = useData()
  const local = useLocal()
  const location = useLocation()
  const theme = useTheme().surface("dialog")

  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [conversations, setConversations] = createSignal<SyncedConversation[]>([])

  const currentDir = () => location.ref?.directory ?? data.location.default().directory
  const activeAgent = () => local.agent.current()?.name ?? local.agent.current()?.id ?? "Agent"

  onMount(async () => {
    setLoading(true)
    setError(null)
    try {
      const base = (client.url ?? "").replace(/\/+$/, "")
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/conversations`, { headers })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        conversations?: SyncedConversation[]
        message?: string
      }
      if (!res.ok || payload.ok === false) {
        setError(payload.message ?? `Impossible de charger les exécutions synchronisées (HTTP ${res.status}).`)
        setConversations([])
      } else {
        setConversations(Array.isArray(payload.conversations) ? payload.conversations : [])
      }
    } catch {
      setError("Impossible de joindre mAI Web pour récupérer les exécutions synchronisées.")
    } finally {
      setLoading(false)
    }
  })

  return (
    <DialogLayout header={<DialogHeader title="Exécutions & synchronisation mAI Web" />}>
      <box flexDirection="column" gap={1}>
        <box flexDirection="column">
          <text fg={theme.text.base}>
            <b>Lieu actif :</b> Appareil local
          </text>
          <text fg={theme.text.muted} wrapMode="word">
            Dossier : <span style={{ fg: theme.text.base }}>{currentDir()}</span>
          </text>
          <text fg={theme.text.muted} wrapMode="word">
            Agent actif : <span style={{ fg: theme.text.base }}>{activeAgent()}</span>
          </text>
          <text fg={theme.text.muted} wrapMode="word">
            Synchronisation : messages, étapes et diffs synchronisés Web ↔ CLI (fichiers du projet conservés
            localement).
          </text>
        </box>

        <Show
          when={!loading()}
          fallback={<text fg={theme.text.muted}>Chargement des conversations synchronisées…</text>}
        >
          <Show
            when={!error()}
            fallback={
              <text fg={theme.text.feedback.warning.base} wrapMode="word">
                {error()}
              </text>
            }
          >
            <text fg={theme.text.base}>
              <b>Conversations synchronisées ({conversations().length})</b>
            </text>
            <Show
              when={conversations().length > 0}
              fallback={<text fg={theme.text.muted}>Aucune conversation synchronisée pour l’instant.</text>}
            >
              <box flexDirection="column">
                <For each={conversations().slice(0, 10)}>
                  {(conv) => (
                    <box flexDirection="row" gap={1}>
                      <text flexShrink={0} style={{ fg: theme.text.muted }}>
                        •
                      </text>
                      <text fg={theme.text.base} wrapMode="word">
                        <b>[{modeLabel(conv.mode)}]</b> {conv.title || "Sans titre"}{" "}
                        <span style={{ fg: theme.text.muted }}>({targetLabel(conv)})</span>
                      </text>
                    </box>
                  )}
                </For>
              </box>
            </Show>
            <text fg={theme.text.muted} wrapMode="word">
              Ouvrez /appareils pour gérer les racines autorisées, ou « mai conversations liste » en CLI.
            </text>
          </Show>
        </Show>
      </box>
    </DialogLayout>
  )
}

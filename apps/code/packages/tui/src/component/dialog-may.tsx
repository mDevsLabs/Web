import { For, Show, createSignal, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout } from "../ui/dialog"

type MayMessage = {
  id: string
  role: string
  content?: string
  parts?: Array<{ type?: string; text?: string }>
  createdAt?: string
}

function extractText(msg: MayMessage): string {
  if (typeof msg.content === "string" && msg.content.trim()) return msg.content.trim()
  if (Array.isArray(msg.parts)) {
    return msg.parts
      .filter((p) => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n")
      .trim()
  }
  return ""
}

export function DialogMay() {
  const client = useClient()
  const theme = useTheme().surface("dialog")
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [messages, setMessages] = createSignal<MayMessage[]>([])

  onMount(async () => {
    setLoading(true)
    setError(null)
    try {
      const base = (client.url ?? "").replace(/\/+$/, "")
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/may/thread`, { headers })
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        messages?: MayMessage[]
        message?: string
      }
      if (!res.ok || payload.ok === false) {
        setError(
          payload.message ??
            (res.status === 403
              ? "May est réservée aux forfaits mAI Plus, Pro et Max."
              : res.status === 404
                ? "L'API May (/api/may/thread) n'est pas encore déployée sur le serveur mAI Web cible."
                : `Impossible de charger le fil unique May (HTTP ${res.status}).`),
        )
        setMessages([])
      } else {
        setMessages(Array.isArray(payload.messages) ? payload.messages : [])
      }
    } catch {
      setError("Impossible de joindre le fil Cloud May.")
    } finally {
      setLoading(false)
    }
  })

  return (
    <DialogLayout header={<DialogHeader title="May · Fil unique Cloud" />}>
      <box flexDirection="column" gap={1}>
        <text fg={theme.text.muted} wrapMode="word">
          Même fil synchronisé que mAI Web — aucun accès aux fichiers locaux de cet appareil.
        </text>

        <Show when={!loading()} fallback={<text fg={theme.text.muted}>Chargement des 20 derniers messages…</text>}>
          <Show
            when={!error()}
            fallback={
              <text fg={theme.text.feedback.warning.base} wrapMode="word">
                {error()}
              </text>
            }
          >
            <Show
              when={messages().length > 0}
              fallback={<text fg={theme.text.muted}>Votre fil May est encore vide.</text>}
            >
              <box flexDirection="column" gap={1}>
                <For each={messages().slice(-8)}>
                  {(msg) => {
                    const text = extractText(msg)
                    const preview = text.length > 220 ? `${text.slice(0, 217)}…` : text
                    return (
                      <text fg={theme.text.base} wrapMode="word">
                        <b>{msg.role === "user" ? "Vous" : "May"} :</b>{" "}
                        <span style={{ fg: theme.text.muted }}>{preview || "(contenu non textuel)"}</span>
                      </text>
                    )
                  }}
                </For>
              </box>
            </Show>
            <text fg={theme.text.muted} wrapMode="word">
              Pour discuter avec May depuis le terminal : « mai may "votre message" » ou « mai may ».
            </text>
          </Show>
        </Show>
      </box>
    </DialogLayout>
  )
}

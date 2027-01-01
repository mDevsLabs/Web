import { connectClientMcp, type ClientMcpConnection } from "@mdevs/mai-client/mcp"
import { createEffect, onCleanup, untrack } from "solid-js"
import { useClientMcpExperiment } from "../config"
import { useClient } from "./client"
import { useData } from "./data"
import { useLocation } from "./location"
import { useRoute } from "./route"
import { useSessionTabs } from "./session-tabs"
import { useSessionTerminals } from "./session-terminals"

// Serves TUI tools to the server as the client MCP server "tui", so the model sees them as `tui_<tool>`.
export function ClientMcp() {
  const client = useClient()
  const enabled = useClientMcpExperiment()
  const data = useData()
  const location = useLocation()
  const route = useRoute()
  const tabs = useSessionTabs()
  const terminals = useSessionTerminals()
  const state: { key?: string; connection?: ClientMcpConnection } = {}

  const openTerminal = async (calledBy: string | undefined) => {
    const result = await terminalFor(calledBy)
    if (typeof result !== "string") return result
    return { content: [{ type: "text" as const, text: `Opened terminal ${result}` }] }
  }

  const writeTerminal = async (calledBy: string | undefined, text: unknown) => {
    if (typeof text !== "string") return failure("text must be a string")
    const result = await terminalFor(calledBy)
    if (typeof result !== "string") return result
    terminals.write(result, new TextEncoder().encode(text))
    return { content: [{ type: "text" as const, text: `Écrit dans le terminal ${result}` }] }
  }

  // Resolves the terminal open_terminal shows (selected, else newest, else a new one), or a tool failure.
  const terminalFor = async (calledBy: string | undefined) => {
    if (!calledBy) return failure("Session inconnue")
    if (!data.session.get(calledBy)) await data.session.sync(calledBy).catch(() => undefined)
    if (!data.session.get(calledBy)) return failure("Session inconnue")
    await terminals.checked()
    if (!terminals.available()) return failure("Ce serveur ne prend pas en charge les terminaux")
    const root = data.session.root(calledBy)
    const routed = route.data.type === "session" ? route.data.sessionID : undefined
    // Terminal panes render for the routed session; tabs hold root sessions, which become routed when selected.
    const target =
      routed && data.session.root(routed) === root
        ? routed
        : tabs.enabled() && tabs.tabs().some((tab) => tab.sessionID === root)
          ? root
          : undefined
    if (!target) return failure("session non ouverte dans cette TUI")
    if (!data.session.get(target)) await data.session.sync(target).catch(() => undefined)
    await terminals.refresh(target)
    // The agent opened it, so don't move the user's keyboard focus into a live shell.
    const current = terminals.get(target)
    const existing = current.selectedTerminalID ?? current.terminals.at(-1)?.id
    if (existing && existing !== current.selectedTerminalID)
      await terminals.selectTerminal(target, existing, { focus: false })
    return existing ?? (await terminals.newTerminal(target, { focus: false })).id
  }

  // Reconnects when the flag flips, the viewed location changes, or the server endpoint changes after a service reconnect.
  // Server MCP is Location-scoped, so only sessions in the viewed location's directory see the tool.
  const sync = () => {
    const url = client.url
    const directory = location.ref?.directory ?? data.location.default().directory
    const key = enabled() && url ? JSON.stringify([url, client.headers, directory]) : undefined
    if (key === state.key) return
    void state.connection?.close()
    state.key = key
    state.connection =
      key && url
        ? untrack(() =>
            connectClientMcp({
              url,
              name: "tui",
              directory,
              headers: client.headers,
              tools: [
                {
                  name: "open_terminal",
                  description:
                    "Ouvrir un terminal pour la session en cours dans la TUI de l'utilisateur, sans prendre le focus clavier.",
                  inputSchema: { type: "object" },
                  handler: (_args, ctx) => openTerminal(ctx.sessionID),
                },
                {
                  name: "write_terminal",
                  description:
                    "Écrire du texte dans le terminal de la session en cours dans la TUI de l'utilisateur, en en ouvrant un d'abord si nécessaire. Le texte est envoyé tel quel ; ajoutez un retour à la ligne final pour exécuter une commande.",
                  inputSchema: {
                    type: "object",
                    properties: {
                      text: {
                        type: "string",
                        description: 'Texte à envoyer au terminal, par ex. "ls\\n" pour exécuter ls.',
                      },
                    },
                    required: ["text"],
                  },
                  handler: (args, ctx) => writeTerminal(ctx.sessionID, args.text),
                },
              ],
            }),
          )
        : undefined
  }

  createEffect(sync)
  onCleanup(client.event.on("server.connected", sync))
  onCleanup(() => {
    state.key = undefined
    void state.connection?.close()
  })

  return null
}

function failure(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true }
}

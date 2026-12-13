import { confirm, intro, log, outro } from "@clack/prompts"
import { Effect, Option } from "effect"
import { MaiCode, type IntegrationInfo, type IntegrationOAuthMethod, type McpServer } from "@mdevs/mai-client"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { Service } from "@mdevs/mai-client/effect/service"
import { ServerConnection } from "../../../services/server-connection"
import { selectIntegration, type IntegrationChoice } from "../../../ui/integration-picker"
import { handlePromptErrors, prompt, requireInteractive } from "../../../ui/prompt"
import { answerForm } from "../auth/form"
import { oauthLogin } from "./oauth"
import { loadIntegrations, request } from "../auth/shared"

const location = { directory: process.cwd() }

export default Runtime.handler(
  Commands.commands.mcp.commands.auth,
  Effect.fn("cli.mcp.auth")((input) => authenticate(Option.getOrUndefined(input.name)).pipe(handlePromptErrors)),
)

const authenticate = Effect.fn("cli.mcp.auth.run")(function* (name?: string) {
  if (!name) yield* requireInteractive("Passez un nom de serveur MCP en mode non interactif")
  intro("Authentifier un serveur MCP")
  const { endpoint } = yield* ServerConnection.resolve()
  const client = MaiCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
  const integrations = yield* loadIntegrations(client)
  const servers = yield* request((signal) => client.mcp.list({ location }, { signal }))
  const choices = mcpAuthChoices(servers.data, integrations)
  if (!name && choices.length === 0) {
    log.warn("Aucun serveur MCP compatible OAuth configuré")
    log.info(
      `Les serveurs MCP distants prennent OAuth en charge par défaut. Ajoutez-en un via \`mai mcp add\` ou mai.json :\n${exampleConfig}`,
    )
    outro("Terminé")
    return
  }

  const server = name ? servers.data.find((item) => item.name === name) : undefined
  if (name && !server) return yield* Effect.fail(new Error(`Serveur MCP introuvable : ${name}`))
  const integrationID = server
    ? server.integrationID
    : yield* prompt<string>(() => selectIntegration(choices, "Serveur MCP"))
  const integration = integrations.find((item) => item.id === integrationID)
  const method = integration?.methods.find(
    (candidate): candidate is IntegrationOAuthMethod => candidate.type === "oauth",
  )
  if (!integration || !method)
    return yield* Effect.fail(new Error(`Le serveur MCP « ${name} » n’est pas un serveur distant compatible OAuth`))

  if (integration.connections.length > 0) {
    const status = servers.data.find((item) => item.integrationID === integration.id)?.status.status
    if (status === "needs_auth") log.warn(`Les identifiants de ${integration.name} ont expiré. Réauthentification…`)
    if (status !== "needs_auth" && process.stdin.isTTY && process.stdout.isTTY) {
      const again = yield* prompt<boolean>(() =>
        confirm({ message: `${integration.name} possède déjà des identifiants valides. Se réauthentifier ?` }),
      )
      if (!again) {
        outro("Annulé")
        return
      }
    }
  }

  // Re-authenticating replaces the previous sign-in rather than adding an account. The new credential
  // keeps the active one's label, and the old ones are only removed once it is stored, so a failed
  // attempt keeps them.
  const previous = integration.connections.filter((connection) => connection.type === "credential")
  yield* oauthLogin(client, integration, method, yield* answerForm(method.form), previous[0]?.label)
  yield* Effect.forEach(
    previous,
    (connection) => request((signal) => client.credential.remove({ credentialID: connection.id }, { signal })),
    { discard: true },
  )
  outro("Terminé")
})

const exampleConfig = `
  "mcp": {
    "servers": {
      "my-server": {
        "type": "remote",
        "url": "https://example.com/mcp"
      }
    }
  }`

// Choices carry the server-owned integration ID so provider integrations with colliding names never match.
export function mcpAuthChoices(servers: McpServer[], integrations: IntegrationInfo[]): IntegrationChoice[] {
  const byID = new Map(integrations.map((integration) => [integration.id, integration]))
  return servers
    .flatMap((server) => {
      const integration = server.integrationID ? byID.get(server.integrationID) : undefined
      if (!integration?.methods.some((method) => method.type === "oauth")) return []
      return [
        {
          value: integration.id,
          label: server.name,
          category: "MCP" as const,
          connected: integration.connections.length > 0,
          hint: statusHint(server.status),
        },
      ]
    })
    .toSorted((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
}

function statusHint(status: McpServer["status"]) {
  if (status.status === "needs_auth") return "authentification requise"
  if (status.status === "failed") return "échec"
  if (status.status === "disabled") return "désactivé"
  return undefined
}

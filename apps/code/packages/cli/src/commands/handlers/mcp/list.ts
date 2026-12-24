import { EOL } from "node:os"
import { Effect } from "effect"
import { MaiCode, type McpServer } from "@mdevs/mai-client"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { Service } from "@mdevs/mai-client/effect/service"
import { ServerConnection } from "../../../services/server-connection"
import {
  fetchMaiMcpTemplates,
  requireMaiCliSession,
  resolveOptionalMaiCliSession,
  unwrapMaiApi,
} from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.mcp.commands.list,
  Effect.fn("cli.mcp.list")(function* (input) {
    const { endpoint } = yield* ServerConnection.resolve()
    const client = MaiCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
    const response = yield* Effect.promise(() => client.mcp.list({ location: { directory: process.cwd() } }))
    const servers = response.data.toSorted((a, b) => a.name.localeCompare(b.name))
    if (servers.length === 0) {
      process.stdout.write("Aucun serveur MCP configuré" + EOL)
    } else {
      const width = Math.max(...servers.map((server) => server.name.length))
      const lines = servers.map(
        (server) => `${icon(server.status)} ${server.name.padEnd(width)}  ${describe(server.status)}`,
      )
      process.stdout.write(lines.join(EOL) + EOL)
    }

    const active = input.mai ? yield* requireMaiCliSession() : resolveOptionalMaiCliSession()
    if (!active) return

    const snap = yield* Effect.promise(() => fetchMaiMcpTemplates(active.session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, active.session)),
      Effect.catch((err) => {
        if (input.mai) return Effect.fail(err)
        return Effect.succeed(undefined)
      }),
    )
    if (!snap) return
    if (snap.servers.length > 0 && (input.mai || servers.length === 0)) {
      process.stdout.write(EOL + "Serveurs MCP mAI Web :" + EOL)
      for (const srv of snap.servers) {
        const mark = srv.isEnabled ? "✓" : "○"
        const state = srv.missingRequiredCredentials ? "configuration requise" : srv.isEnabled ? "activé" : "désactivé"
        process.stdout.write(`${mark} ${srv.name} (${srv.transport}, ${state})${EOL}`)
      }
    }
    if (input.mai) {
      process.stdout.write(
        `${EOL}Catalogue mAI Web : ${snap.templates.length} modèles disponibles (« mai mcp templates »).${EOL}`,
      )
    }
  }),
)

function icon(status: McpServer["status"]) {
  switch (status.status) {
    case "connected":
      return "✓"
    case "needs_auth":
      return "!"
    case "failed":
      return "✗"
    default:
      return "○"
  }
}

function describe(status: McpServer["status"]) {
  switch (status.status) {
    case "connected":
      return "connecté"
    case "disabled":
      return "désactivé"
    case "pending":
      return "connexion…"
    case "needs_auth":
      return "authentification requise"
    case "failed":
      return `échec : ${status.error}`
    default:
      return "inconnu"
  }
}

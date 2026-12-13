import { EOL } from "node:os"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  fetchMaiMcpTemplates,
  formatMaiMcpTemplatesTable,
  requireMaiCliSession,
  unwrapMaiApi,
} from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.mcp.commands.templates,
  Effect.fn("cli.mcp.templates")(function* (input) {
    const { session } = yield* requireMaiCliSession()
    const snapshot = yield* Effect.promise(() => fetchMaiMcpTemplates(session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )

    const filterCategory = Option.getOrUndefined(input.category)?.trim().toLowerCase()
    const templates = filterCategory
      ? snapshot.templates.filter(
          (tpl) => tpl.category.toLowerCase() === filterCategory || tpl.categoryLabel.toLowerCase() === filterCategory,
        )
      : snapshot.templates

    if (input.format === "json") {
      process.stdout.write(
        JSON.stringify(
          {
            categories: snapshot.categories,
            templates,
            servers: snapshot.servers,
            vaultConfigured: snapshot.vaultConfigured,
          },
          null,
          2,
        ) + EOL,
      )
      return
    }

    process.stdout.write(formatMaiMcpTemplatesTable(templates, snapshot.servers) + EOL)
  }),
)

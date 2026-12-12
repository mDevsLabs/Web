import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { formatCliReloginMessage, formatDefaultModelLine, loadCliModels } from "./auth/mai-cli-client"

export default Runtime.handler(
  Commands.commands.models,
  Effect.fn("cli.models")(function* (input) {
    const result = yield* Effect.tryPromise(() => loadCliModels())

    const warning = result.warning
      ? formatCliReloginMessage(result.warning, result.requiresRelogin)
      : undefined
    if (input.format === "json") {
      process.stdout.write(
        JSON.stringify(
          {
            provider: "mai",
            fromFallback: result.fromFallback,
            requiresRelogin: result.requiresRelogin,
            warning: warning ?? null,
            models: result.models.map((model) => ({
              id: `mai/${model.id}`,
              modelId: model.id,
              name: model.name,
              maxContext: model.maxContext,
              maxOutput: model.maxOutput,
              reasoning: model.reasoning,
              toolcall: model.toolcall,
              vision: model.vision,
              minTier: model.minTier ?? "free",
            })),
          },
          null,
          2,
        ) + EOL,
      )
      if (result.requiresRelogin) process.exitCode = 1
      return
    }

    if (warning) {
      process.stderr.write(`${warning}${EOL}`)
    }
    const lines = result.models.map((model) => formatDefaultModelLine(model, input.verbose))
    if (lines.length > 0) process.stdout.write(lines.join(EOL) + EOL)
    if (result.requiresRelogin) process.exitCode = 1
  }),
)

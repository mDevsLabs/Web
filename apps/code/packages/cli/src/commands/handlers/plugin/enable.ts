import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { setMaiPluginEnabledCli } from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.plugin.commands.enable,
  Effect.fn("cli.plugin.enable")(function* (input) {
    yield* setMaiPluginEnabledCli({ query: input.plugin, enabled: true, custom: input.custom })
  }),
)

import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { setMaiPluginEnabledCli } from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.plugin.commands.disable,
  Effect.fn("cli.plugin.disable")(function* (input) {
    yield* setMaiPluginEnabledCli({ query: input.plugin, enabled: false, custom: input.custom })
  }),
)

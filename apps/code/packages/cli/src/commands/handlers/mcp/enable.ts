import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { toggleOrRemoveMaiMcpCli } from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.mcp.commands.enable,
  Effect.fn("cli.mcp.enable")(function* (input) {
    yield* toggleOrRemoveMaiMcpCli({ query: input.server, mode: "enable" })
  }),
)

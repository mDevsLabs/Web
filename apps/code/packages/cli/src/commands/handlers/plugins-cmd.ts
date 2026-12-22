import { Option } from "effect"
import { Runtime } from "../../framework/runtime"
import { Commands } from "../commands"
import { handlePluginsFr } from "./plugins-fr"

export default Runtime.handler(Commands.commands.plugins, (input) =>
  handlePluginsFr({
    action: input.action,
    format: input.format,
    id: Option.getOrUndefined(input.id),
    oui: input.oui,
  }),
)

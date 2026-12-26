import { Option } from "effect"
import { Runtime } from "../../framework/runtime"
import { Commands } from "../commands"
import { handleAppareils } from "./appareils"

export default Runtime.handler(Commands.commands.appareils, (input) =>
  handleAppareils({
    action: input.action,
    format: input.format,
    target: Option.getOrUndefined(input.target),
    value: Option.getOrUndefined(input.value),
  }),
)

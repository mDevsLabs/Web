import { Option } from "effect"
import { Runtime } from "../../framework/runtime"
import { Commands } from "../commands"
import { handleDossiers } from "./dossiers"

export default Runtime.handler(Commands.commands.dossiers, (input) =>
  handleDossiers({
    action: input.action,
    format: input.format,
    target: Option.getOrUndefined(input.target),
  }),
)

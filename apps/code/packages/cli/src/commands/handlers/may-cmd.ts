import { Option } from "effect"
import { Runtime } from "../../framework/runtime"
import { Commands } from "../commands"
import { handleMayCli } from "./may"

export default Runtime.handler(Commands.commands.may, (input) =>
  handleMayCli({
    fichiers: input.fichier,
    message: Option.getOrUndefined(input.message),
  }),
)

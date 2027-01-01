import { Option } from "effect"
import { Runtime } from "../../framework/runtime"
import { Commands } from "../commands"
import { handleConversations } from "./conversations"

export default Runtime.handler(Commands.commands.conversations, (input) =>
  handleConversations({
    action: input.action,
    dossier: Option.getOrUndefined(input.dossier),
    format: input.format,
    id: Option.getOrUndefined(input.id),
    lieu: Option.getOrUndefined(input.lieu),
    mode: Option.getOrUndefined(input.mode),
    page: Option.getOrUndefined(input.page),
    titre: Option.getOrUndefined(input.titre),
  }),
)

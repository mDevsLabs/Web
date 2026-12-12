import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { handlePromptErrors } from "../../../ui/prompt"
import { runInteractiveCliLogin } from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.login,
  Effect.fn("cli.auth.login")((input) =>
    runInteractiveCliLogin({
      identifier: Option.getOrUndefined(input.identifier),
      code: Option.getOrUndefined(input.code),
    }).pipe(Effect.asVoid, handlePromptErrors),
  ),
)

import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { mutateMaiSkillCli } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.enable,
  Effect.fn("cli.skill.enable")(function* (input) {
    yield* mutateMaiSkillCli({ query: input.skill, mode: "enable", personalOnly: input.personal })
  }),
)

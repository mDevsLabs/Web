import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { mutateMaiSkillCli } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.remove,
  Effect.fn("cli.skill.remove")(function* (input) {
    yield* mutateMaiSkillCli({ query: input.skill, mode: "remove", personalOnly: input.personal })
  }),
)

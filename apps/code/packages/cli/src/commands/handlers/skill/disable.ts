import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { mutateMaiSkillCli } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.disable,
  Effect.fn("cli.skill.disable")(function* (input) {
    yield* mutateMaiSkillCli({ query: input.skill, mode: "disable", personalOnly: input.personal })
  }),
)

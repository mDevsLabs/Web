import { EOL } from "node:os"
import { fetchMaiSkills } from "@mdevs/mai-auth"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { requireMaiCliSession, unwrapMaiApi } from "../auth/mai-extensions"
import { formatSkillTemplatesTable } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.templates,
  Effect.fn("cli.skill.templates")(function* (input) {
    const { session } = yield* requireMaiCliSession()
    const snapshot = yield* Effect.promise(() => fetchMaiSkills(session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    const categoryQuery = Option.getOrUndefined(input.category)?.trim().toLowerCase()
    const filtered = categoryQuery
      ? snapshot.templates.filter(
          (tpl) =>
            tpl.category.toLowerCase() === categoryQuery || tpl.categoryLabel.toLowerCase().includes(categoryQuery),
        )
      : snapshot.templates

    if (input.format === "json") {
      process.stdout.write(
        JSON.stringify(
          {
            categories: snapshot.categories,
            templates: filtered,
            fallback: Boolean(snapshot.fallback),
          },
          null,
          2,
        ) + EOL,
      )
      return
    }
    process.stdout.write(formatSkillTemplatesTable(filtered) + EOL)
  }),
)

import { EOL } from "node:os"
import { buildFallbackSkillsSnapshot, fetchMaiSkills, isMaiCodeLocalDevEnv } from "@mdevs/mai-auth"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { requireMaiCliSession, resolveOptionalMaiCliSession, unwrapMaiApi } from "../auth/mai-extensions"
import { formatSkillTemplatesTable } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.templates,
  Effect.fn("cli.skill.templates")(function* (input) {
    const resolved = resolveOptionalMaiCliSession()
    if (!resolved && !isMaiCodeLocalDevEnv()) {
      yield* requireMaiCliSession()
    }
    const snapshot = resolved
      ? yield* Effect.promise(() => fetchMaiSkills(resolved.session.token)).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, resolved.session)),
        )
      : buildFallbackSkillsSnapshot()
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

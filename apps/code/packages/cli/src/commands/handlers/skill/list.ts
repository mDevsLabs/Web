import { EOL } from "node:os"
import { buildFallbackSkillsSnapshot, fetchMaiSkills, isMaiCodeLocalDevEnv } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { requireMaiCliSession, resolveOptionalMaiCliSession, unwrapMaiApi } from "../auth/mai-extensions"
import { formatSkillsSummary } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.list,
  Effect.fn("cli.skill.list")(function* (input) {
    const resolved = resolveOptionalMaiCliSession()
    if (!resolved && !isMaiCodeLocalDevEnv()) {
      yield* requireMaiCliSession()
    }
    const snapshot = resolved
      ? yield* Effect.promise(() => fetchMaiSkills(resolved.session.token)).pipe(
          Effect.flatMap((res) => unwrapMaiApi(res, resolved.session)),
        )
      : buildFallbackSkillsSnapshot()
    if (input.format === "json") {
      process.stdout.write(
        JSON.stringify(
          {
            installedTemplates: snapshot.templates.filter((tpl) => tpl.installed),
            personal: snapshot.personal,
            fallback: Boolean(snapshot.fallback),
          },
          null,
          2,
        ) + EOL,
      )
      return
    }
    process.stdout.write(formatSkillsSummary(snapshot) + EOL)
  }),
)

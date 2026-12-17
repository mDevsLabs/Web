import { EOL } from "node:os"
import { fetchMaiSkills, installMaiSkillTemplate } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { requireMaiCliSession, syncAfterMaiCliMutation, unwrapMaiApi } from "../auth/mai-extensions"
import { resolveSkillTemplateMatch } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.install,
  Effect.fn("cli.skill.install")(function* (input) {
    const { session } = yield* requireMaiCliSession()
    const snapshot = yield* Effect.promise(() => fetchMaiSkills(session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    const tpl = resolveSkillTemplateMatch(snapshot, input.template)
    if (!tpl) {
      return yield* Effect.fail(
        new Error(
          `Template de skill introuvable : « ${input.template} ». Exécutez « mai skill templates » pour voir le catalogue.`,
        ),
      )
    }

    const result = yield* Effect.promise(() => installMaiSkillTemplate(session.token, tpl.id)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    yield* syncAfterMaiCliMutation(session.token)

    const msg = result.alreadyInstalled
      ? `Le template de skill « ${tpl.name} » était déjà installé et activé.`
      : (result.message ?? `Template de skill « ${tpl.name} » installé et activé sur votre compte mAI.`)
    process.stdout.write(msg + EOL)
  }),
)

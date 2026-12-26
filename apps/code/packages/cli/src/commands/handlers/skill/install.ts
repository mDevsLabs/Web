import { EOL } from "node:os"
import {
  buildFallbackSkillsSnapshot,
  fetchMaiSkills,
  installLocalSkillTemplate,
  installMaiSkillTemplate,
  isMaiCodeLocalDevEnv,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  requireMaiCliSession,
  resolveOptionalMaiCliSession,
  syncAfterMaiCliMutation,
  unwrapMaiApi,
} from "../auth/mai-extensions"
import { resolveSkillTemplateMatch } from "./shared"

export default Runtime.handler(
  Commands.commands.skill.commands.install,
  Effect.fn("cli.skill.install")(function* (input) {
    const resolved = resolveOptionalMaiCliSession()
    if (!resolved) {
      if (!isMaiCodeLocalDevEnv()) {
        yield* requireMaiCliSession()
      }
      const localRes = installLocalSkillTemplate(input.template)
      if (!localRes.ok) {
        return yield* Effect.fail(new Error(localRes.error))
      }
      process.stdout.write(localRes.data.message + EOL)
      return
    }

    const { session } = resolved
    const snapshot = yield* Effect.promise(() => fetchMaiSkills(session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    const tpl = resolveSkillTemplateMatch(snapshot, input.template)
    if (!tpl) {
      const localFallbackTpl = resolveSkillTemplateMatch(
        buildFallbackSkillsSnapshot({ tier: session.tier }),
        input.template,
      )
      if (!localFallbackTpl) {
        return yield* Effect.fail(
          new Error(
            `Template de skill introuvable : « ${input.template} ». Exécutez « mai skill templates » pour voir le catalogue.`,
          ),
        )
      }
      const localRes = installLocalSkillTemplate(localFallbackTpl.id, { tier: session.tier })
      if (!localRes.ok) return yield* Effect.fail(new Error(localRes.error))
      process.stdout.write(localRes.data.message + EOL)
      return
    }

    const remoteRes = yield* Effect.promise(() => installMaiSkillTemplate(session.token, tpl.id))
    if (!remoteRes.ok && (remoteRes.status >= 500 || remoteRes.status === 404)) {
      const localRes = installLocalSkillTemplate(tpl.id, { tier: session.tier })
      if (localRes.ok) {
        process.stdout.write(localRes.data.message + EOL)
        return
      }
    }

    const result = yield* unwrapMaiApi(remoteRes, session)
    yield* syncAfterMaiCliMutation(session.token)

    const msg = result.alreadyInstalled
      ? `Le template de skill « ${tpl.name} » était déjà installé et activé.`
      : (result.message ?? `Template de skill « ${tpl.name} » installé et activé sur votre compte mAI.`)
    process.stdout.write(msg + EOL)
  }),
)

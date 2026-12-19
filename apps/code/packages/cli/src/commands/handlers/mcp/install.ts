import { EOL } from "node:os"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  fetchMaiMcpTemplates,
  installMaiMcpTemplate,
  promptCredentialField,
  requireMaiCliSession,
  resolveMaiMcpTemplateMatch,
  syncAfterMaiCliMutation,
  unwrapMaiApi,
} from "../auth/mai-extensions"

export default Runtime.handler(
  Commands.commands.mcp.commands.install,
  Effect.fn("cli.mcp.install")(function* (input) {
    const { session } = yield* requireMaiCliSession()
    const snapshot = yield* Effect.promise(() => fetchMaiMcpTemplates(session.token)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )

    const tpl = resolveMaiMcpTemplateMatch(snapshot, input.template)
    if (!tpl) {
      return yield* Effect.fail(
        new Error(
          `Modèle MCP introuvable : « ${input.template} ». Exécutez « mai mcp templates » pour voir le catalogue.`,
        ),
      )
    }

    if (!tpl.tierAllowed) {
      return yield* Effect.fail(
        new Error(`Le modèle MCP « ${tpl.name} » requiert le forfait ${tpl.minTier} sur mAI Web.`),
      )
    }

    const supplied = Option.getOrUndefined(input.env) ?? {}
    const credentials: Record<string, string> = { ...supplied }

    if (tpl.credentials.length > 0 && tpl.authType !== "oauth2") {
      for (const field of tpl.credentials) {
        const existing = credentials[field.key]?.trim()
        if (existing) continue
        if (!field.required && (!process.stdin.isTTY || !process.stdout.isTTY)) continue
        const entered = yield* promptCredentialField({
          label: `${tpl.name} — ${field.label}`,
          placeholder: field.placeholder,
          secret: field.secret,
          required: field.required,
        })
        if (entered) credentials[field.key] = entered
      }
    }

    const result = yield* Effect.promise(() =>
      installMaiMcpTemplate(session.token, {
        templateId: tpl.id,
        ...(Object.keys(credentials).length > 0 ? { credentials } : {}),
      }),
    ).pipe(Effect.flatMap((res) => unwrapMaiApi(res, session)))
    yield* syncAfterMaiCliMutation(session.token)

    const msg =
      result.message ??
      (tpl.authType === "oauth2"
        ? `Modèle « ${tpl.name} » installé. Finalisez l’OAuth sur https://mai-officiel.vercel.app/tools?tab=mcp.`
        : `Modèle MCP « ${tpl.name} » installé et synchronisé sur votre compte mAI Web.`)
    process.stdout.write(msg + EOL)
  }),
)

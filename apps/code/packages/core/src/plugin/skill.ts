/// <reference path="../markdown.d.ts" />

export * as SkillPlugin from "./skill.js"

import { define, type Context } from "@mdevs/mai-plugin/effect/plugin"
import { Document } from "@mdevs/mai-schema/config"
import { Effect } from "effect"
import { AbsolutePath } from "../schema.js"
import { Skill } from "../skill.js"
import { CodeModeApi } from "../codemode/api.js"
import { Config } from "../config.js"
import { Environment } from "../environment/index.js"
import { PermissionPolicy } from "../permission/policy.js"
import { Global } from "@mdevs/mai-util/global"
import os from "os"
import maiContent from "./skill/mai.md" with { type: "text" }
import reportContent from "./skill/report.md" with { type: "text" }
import apiContent from "./skill/mai-api.md" with { type: "text" }
import { files } from "./skill/mai/api.js"

export const MaiCodeContent = maiContent
export const ReportContent = reportContent

export const MaiCodeDescription =
  "Utilisez ce skill pour toute question sur mAICLI lui-même, y compris son fonctionnement, son utilisation ou sa configuration, la migration de V1 vers V2, le dépannage, le développement de plugins ou d'intégrations, l'utilisation du SDK, des clients, du serveur ou de l'API de mAICLI, et la contribution au code de mAICLI. Utilisez-le aussi pour les agents, commandes, skills, outils, permissions, serveurs MCP, fournisseurs, modèles, thèmes, raccourcis clavier, formateurs, la CLI, la TUI, l'application de bureau et l'application web de mAICLI."
const REPORT_DESCRIPTION =
  "À utiliser quand l'utilisateur veut signaler un problème ou un bogue mAICLI. Collectez les diagnostics standard, ajoutez le contexte de reproduction propre à l'utilisateur et publiez l'issue avec GitHub CLI."

export const Plugin = define({
  id: "mai.skill",
  effect: Effect.fn(function* (ctx) {
    const reportContent = yield* reportContentWithDiagnostics(ctx.app)
    const environment = yield* Environment.Service
    const codeModeApi = yield* CodeModeApi.Service
    const config = yield* Config.Service
    const policy = PermissionPolicy.fromRules(
      (yield* config.entries())
        .filter((entry): entry is Document => entry.type === "document")
        .flatMap((entry) => entry.info.permissions ?? []),
    )
    // The API section and its files describe `mai-code://` fetch, which only a local server environment provides.
    const api =
      environment.id === Environment.localID &&
      CodeModeApi.isAvailable(codeModeApi) &&
      !PermissionPolicy.isActionDenied(policy, "execute") &&
      !PermissionPolicy.isActionDenied(policy, "mai_api")
    const skills = yield* Skill.Service
    // Skill.Service rather than ctx.skill, whose editor can't add a skill's files.
    yield* skills.transform((editor) => {
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("mai"),
          name: Skill.Name.make("mAICLI"),
          description: MaiCodeDescription,
          path: AbsolutePath.make("skill://mai/SKILL.md"),
          content: api ? MaiCodeContent.replace("## [Client]", `${apiContent}\n## [Client]`) : MaiCodeContent,
        }),
        api ? files : undefined,
      )
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("report"),
          name: Skill.Name.make("Rapport"),
          description: REPORT_DESCRIPTION,
          path: AbsolutePath.make("skill://report/SKILL.md"),
          content: reportContent,
        }),
      )
    })
  }),
})

const reportContentWithDiagnostics = Effect.fn("SkillPlugin.reportContentWithDiagnostics")(function* (
  app: Context["app"],
) {
  const plugins = yield* configuredPlugins()
  // Under emulation on Windows ARM64, os.arch() reads x64 but PROCESSOR_IDENTIFIER still names the ARM host.
  const emulated =
    process.platform === "win32" && os.arch() === "x64" && process.env.PROCESSOR_IDENTIFIER?.startsWith("ARM")
  return [
    ReportContent,
    "",
    "## Instantané des diagnostics d'exécution",
    "",
    "Ces valeurs ont été capturées lors de l'enregistrement du skill intégré de rapport. Vérifiez-les avant de publier.",
    "",
    `- version de mai : ${app.version}`,
    `- canal d'installation : ${app.channel}`,
    `- OS : ${os.type()} ${os.release()} (${os.platform()} ${os.arch()}${emulated ? ", émulé sur ARM64" : ""})`,
    `- Terminal : ${terminal()}`,
    `- Shell : ${shell()}`,
    `- Plugins actifs : ${plugins.length === 0 ? "Aucun trouvé dans la configuration" : plugins.join(", ")}`,
    `- Répertoire des journaux : ${Global.Path.log}`,
  ].join("\n")
})

const configuredPlugins = Effect.fn("SkillPlugin.configuredPlugins")(function* () {
  const config = yield* Config.Service
  return (yield* config.entries())
    .filter((entry): entry is Document => entry.type === "document")
    .flatMap((entry) => entry.info.plugins ?? [])
    .map((entry) => (typeof entry === "string" ? entry : entry.package))
    .toSorted()
})

function terminal() {
  return (
    [
      process.env.TERM_PROGRAM ? `TERM_PROGRAM=${process.env.TERM_PROGRAM}` : undefined,
      process.env.TERM ? `TERM=${process.env.TERM}` : undefined,
      process.env.COLORTERM ? `COLORTERM=${process.env.COLORTERM}` : undefined,
    ]
      .filter((item): item is string => item !== undefined)
      .join(", ") || "Indisponible : les variables d'environnement du terminal ne sont pas définies"
  )
}

function shell() {
  return (
    process.env.SHELL ??
    process.env.ComSpec ??
    process.env.COMSPEC ??
    "Indisponible : la variable d'environnement du shell n'est pas définie"
  )
}

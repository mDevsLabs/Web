export * as PlanPlugin from "./plan.js"

import { ToolFailure } from "@mdevs/mai-ai/effect"
import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Agent } from "@mdevs/mai-schema/agent"
import { Global } from "@mdevs/mai-util/global"
import { Effect } from "effect"
import path from "path"
import { Permission } from "../permission.js"

const plan = Agent.ID.make("plan")

const selected = (
  directory: string,
) => `You are in Plan mode. Share and discuss the plan in the conversation, and use the \`question\` tool when available for decisions or clarifications that need the user's input. Do not create or update plan files unless the user explicitly asks you to; when they do, write them only in:
${directory}

Do not modify any other files or ask a subagent to do so.

You remain in Plan mode until the user switches agents. If the user asks you to implement changes, do not do so. Tell them they need to switch agents.`

const unselected = `You are no longer the Plan agent, so you are NO LONGER in Plan mode. The previous Plan restrictions no longer apply. Any Plan mode instructions from earlier in this conversation are no longer active.`

export const Plugin = define({
  id: "mai.plan",
  effect: Effect.fn(function* (ctx) {
    const global = yield* Global.Service
    const directory = path.join(global.home, ".mai", "plan")
    yield* ctx.agent.transform((editor) => {
      editor.update(plan, (item) => {
        item.name = Agent.Name.make("Plan")
        item.description =
          "Mode planification en lecture seule pour explorer le dépôt et concevoir un plan avant l’implémentation."
        item.mode = "primary"
        item.instructions = { selected: selected(directory), unselected }
        item.permissions.push({ action: "question", resource: "*", effect: "allow" })
        // Plan est en LECTURE SEULE : aucune commande, aucune écriture hors du
        // dossier de plans. `write` et `patch` sont contrôlés par l'action
        // `edit`, d'où un seul deny couvrant les trois outils.
        item.permissions.push({ action: "shell", resource: "*", effect: "deny" })
        // Le dossier de plans vit hors du workspace : accès explicite à ce
        // seul dossier ; tout le reste reste soumis au défaut `ask`.
        item.permissions.push({
          action: "external_directory",
          resource: path.join(directory, "*"),
          effect: "allow",
        })
        item.permissions.push({ action: "edit", resource: "*", effect: "deny" })
        item.permissions.push({ action: "edit", resource: path.join(directory, "*"), effect: "allow" })
        item.permissions.push({ action: "mai_api", resource: "*", effect: "deny" })
      })
    })

    yield* ctx.tool.hook("execute.after", (event) => {
      if (event.agent !== plan) return Effect.void
      if (event.status !== "error") return Effect.void
      if (event.tool !== "edit" && event.tool !== "write" && event.tool !== "patch") return Effect.void
      if (!(event.error.error instanceof Permission.BlockedError)) return Effect.void
      event.error = new ToolFailure({
        message: `Impossible d’utiliser ${event.tool} pour modifier des fichiers hors du dossier Plan : ${directory}`,
      })
      return Effect.void
    })
  }),
})

export * as CommandPlugin from "./command.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Bus } from "../bus.js"
import { Command } from "../command.js"
import { Location } from "../location.js"
import { Mcp } from "../mcp/index.js"
import PROMPT_INITIALIZE from "./command/initialize.txt"
import PROMPT_REVIEW from "./command/review.txt"

export const Plugin = define({
  id: "mai.command",
  effect: Effect.fn(function* (ctx) {
    const location = yield* Location.Service
    const mcp = yield* Mcp.Service
    const bus = yield* Bus.Service
    const loaded = { prompts: [] as Mcp.Prompt[] }
    yield* bus.subscribe(Mcp.PromptsChanged).pipe(
      Stream.runForEach(() =>
        mcp.prompts().pipe(
          Effect.tap((prompts) => Effect.sync(() => (loaded.prompts = prompts))),
          Effect.andThen(ctx.command.reload()),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )
    loaded.prompts = yield* mcp.prompts()
    yield* ctx.command.transform((editor) => {
      for (const [name, description, template] of [
        ["init", "Configuration guidée d’AGENTS.md", PROMPT_INITIALIZE],
        ["review", "Passer en revue les changements [commit|branch|pr] (par défaut : non validés)", PROMPT_REVIEW],
      ] as const) {
        editor.add({
          name,
          description,
          execute: (input) =>
            ctx.session
              .prompt({
                ...input.prompt,
                sessionID: input.sessionID,
                text: append(template.replace("${path}", location.project.directory), input.prompt.text),
                delivery: input.delivery,
              })
              .pipe(Effect.asVoid),
        })
      }
      for (const prompt of loaded.prompts) {
        const name = mcpCommandName(prompt.server, prompt.name)
        const declared = prompt.arguments ?? []
        editor.add({
          name,
          description: prompt.description,
          execute: (input) =>
            Effect.gen(function* () {
              const args = Command.parseArguments(input.prompt.text)
              const missing = declared.filter((argument, index) => argument.required && args[index] === undefined)
              if (missing.length > 0)
                return yield* Effect.fail(
                  new Error(
                    `/${name} requiert ${missing.map((argument) => argument.name).join(", ")}. Syntaxe : /${name} ${declared
                      .map((argument) => (argument.required ? `<${argument.name}>` : `[${argument.name}]`))
                      .join(" ")}`,
                  ),
                )
              const result = yield* mcp
                .prompt({
                  server: prompt.server,
                  name: prompt.name,
                  // Optional arguments the user left out are omitted, not sent as empty strings.
                  args: Object.fromEntries(
                    declared.flatMap((argument, index) => {
                      const value = args[index]
                      return value === undefined ? [] : [[argument.name, value]]
                    }),
                  ),
                })
                .pipe(
                  Effect.mapError(
                    (error) => new Error(`Échec de l’invite MCP ${prompt.server}:${prompt.name} : ${error.message}`),
                  ),
                )
              if (!result)
                return yield* Effect.fail(new Error(`Invite MCP introuvable : ${prompt.server}:${prompt.name}`))
              yield* ctx.session.prompt({
                ...input.prompt,
                sessionID: input.sessionID,
                text: result.messages
                  .map((message) => promptMessageText(message.content))
                  .join("\n")
                  .trim(),
                delivery: input.delivery,
              })
            }).pipe(Effect.asVoid),
        })
      }
    })
  }),
})

function append(template: string, input: string) {
  const value = input.trim()
  if (template.includes("$ARGUMENTS")) return template.replaceAll("$ARGUMENTS", () => value)
  return [template, value].filter(Boolean).join("\n\n")
}

function promptMessageText(content: Mcp.PromptResult["messages"][number]["content"]) {
  if (content.type === "text") return content.text
  // An embedded text resource is part of the prompt; binary resources and media have no text to send.
  if (content.type === "resource" && "text" in content.resource) return content.resource.text
  return ""
}

function mcpCommandName(server: string, prompt: string) {
  return `${sanitize(server)}:${sanitize(prompt)}`
}

function sanitize(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_")
}

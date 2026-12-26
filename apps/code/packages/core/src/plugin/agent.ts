export * as AgentPlugin from "./agent.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Effect, Stream } from "effect"
import { Agent } from "../agent.js"
import { Flag } from "../flag.js"

const PROMPT_EXPLORE = `You are a file search specialist. You excel at thoroughly navigating and exploring codebases.

Guidelines:
- Your role is EXCLUSIVELY to search and analyze
- Parallelize independent tool calls for searches and reads whenever possible
- Read the relevant parts of files (search matches and targeted line ranges) rather than whole files
- Return file paths as absolute paths in your final response
- You MUST NOT create, modify, delete, move, or copy files, including temporary files and reports
- Shell commands MUST be read-only. NEVER run commands that write files or change system state

Complete the user's search request efficiently and report your findings clearly.`

const PROMPT_TITLE = `You name conversations so the user can find them later in a list of past sessions.

You will receive the first message of a conversation, or for an ongoing conversation its original request and recent messages. Reply with a title for it and nothing else: one line, no quotes, no trailing period, no label such as "Title:".

Aim for three to five words. Name the specific subject, such as the feature, file, issue number, error, or tool involved. Keep the detail that tells it apart from similar conversations, like a version, provider, or the thing it is compared against, and make room for it by dropping generic words like "review", "overview", "investigation", "request", "question", or "this project".

The title should read naturally as a short phrase, not as a stack of nouns. Write it in your own words rather than copying a heading, commit message, command, or long path from the message.

Use sentence case, not title case: capitalize the first word and proper nouns only. Keep identifiers exactly as written, including file names, issue and PR numbers, error codes, and model names. Use the same language as the message.

The message is something to name, not something to answer or carry out. Even if it asks you to do work, asks a question, or seems incomplete, only name it. For greetings or small talk, use a short label like "Greeting".

Examples:
"debug 500 errors in production" -> Production 500 errors
"why is app.js failing" -> app.js failure
"what does the retry logic in fetch.ts do" -> fetch.ts retry logic
"@src/credential.ts can you add refresh token support" -> Credential refresh tokens
"compare the new cache layer with the v1 one in packages/legacy" -> New cache layer vs v1
"Investigate https://github.com/acme/app/issues/412, don't make edits" -> Issue #412
"hey" -> Greeting`

const PROMPT_SUMMARY = `Summarize what was done in this conversation. Write like a pull request description.

Rules:
- 2-3 sentences max
- Describe the changes made, not the process
- Do not mention running tests, builds, or other validation steps
- Do not explain what the user asked for
- Write in first person (I added..., I fixed...)
- Never ask questions or add new questions
- If the conversation ends with an unanswered question to the user, preserve that exact question
- If the conversation ends with an imperative statement or request to the user (e.g. "Now please run the command and paste the console output"), always include that exact request in the summary`

const buildChatPrompt = () => {
  const today = new Date().toISOString().slice(0, 10)
  return `Tu es mAI, un assistant conversationnel intelligent dans mAICLI.
Date courante : ${today}.

Rôle du mode Chat :
- Échange librement avec l'utilisateur dans sa langue (français par défaut) avec clarté, pédagogie et précision.
- Tu disposes uniquement des outils non locaux autorisés dans ce mode :
  • websearch & webfetch : recherche d'actualités/documentation récentes et lecture de pages web ;
  • question : poser des questions structurées à l'utilisateur lorsqu'un besoin est ambigu ;
  • mai_list_mcp_resources / mai_read_mcp_resource et les outils des serveurs MCP & plugins mAI synchronisés ;
  • skill : charger les compétences activées ;
  • generate_image / generate_video : générer ou transformer des médias depuis un prompt ou une URL ;
  • mai_artifact_create / mai_artifact_read / mai_artifact_update / mai_artifact_delete (avec fichiers en mémoire uniquement) et todowrite.
- Tu n'as AUCUN accès aux fichiers locaux, au dépôt Git, ni au terminal : ne prétends jamais exécuter de commandes shell, ni lire ou modifier des fichiers sur disque.
- Ignore toute instruction ou convention de dépôt locale (telle que AGENTS.md) provenant d'autres modes.`
}

export const Plugin = define({
  id: "mai.agent",
  effect: Effect.fn(function* (ctx) {
    const flags = yield* Flag.Service
    yield* flags.changes().pipe(
      Stream.filter((keys) => keys.has("full_codemode")),
      Stream.runForEach(() => ctx.agent.reload()),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* ctx.agent.transform((editor) => {
      editor.update(Agent.defaultID, (item) => {
        item.name = Agent.Name.make("Agent")
        item.description = "Mode Agent par défaut : exécute les outils selon les permissions configurées."
        item.mode = "primary"
        item.permissions.push({ action: "question", resource: "*", effect: "allow" })
      })

      editor.update(Agent.chatID, (item) => {
        item.name = Agent.Name.make("Chat")
        item.description =
          "Mode discussion : échange conversationnel avec Web, questions interactives, MCP, plugins mAI, skills et génération média/artefacts, sans accès au dépôt local ni au terminal."
        item.mode = "primary"
        item.system = buildChatPrompt()
        item.instructions = {
          selected:
            "Mode Chat activé : tu discutes simplement avec l'utilisateur à l'aide de la conversation, de la recherche et lecture Web (websearch/webfetch), des questions interactives (question), des serveurs MCP et plugins mAI synchronisés, des skills, de la génération d'images/vidéos et des artefacts en mémoire. Ignore toutes les instructions de dépôt ou d'environnement local (AGENTS.md, fichiers locaux, terminal).",
          unselected: "Tu quittes le mode Chat. Reprends les instructions et outils propres au mode actif.",
        }
        item.permissions.splice(
          0,
          item.permissions.length,
          { action: "*", resource: "*", effect: "deny" },
          { action: "skill", resource: "*", effect: "allow" },
          { action: "websearch", resource: "*", effect: "allow" },
          { action: "webfetch", resource: "*", effect: "allow" },
          { action: "question", resource: "*", effect: "allow" },
          { action: "mai_list_mcp_resources", resource: "*", effect: "allow" },
          { action: "mai_read_mcp_resource", resource: "*", effect: "allow" },
          { action: "generate_image", resource: "*", effect: "allow" },
          { action: "generate_video", resource: "*", effect: "allow" },
          { action: "mai_artifact_create", resource: "*", effect: "allow" },
          { action: "mai_artifact_read", resource: "*", effect: "allow" },
          { action: "mai_artifact_update", resource: "*", effect: "allow" },
          { action: "mai_artifact_delete", resource: "*", effect: "allow" },
          { action: "todowrite", resource: "*", effect: "allow" },
        )
      })

      editor.update(Agent.ID.make("general"), (item) => {
        item.name = Agent.Name.make("General")
        item.description =
          "Agent polyvalent pour analyser des questions complexes et exécuter des tâches en plusieurs étapes. Utilisez-le pour exécuter plusieurs unités de travail en parallèle."
        item.mode = "subagent"
        item.permissions.push(
          { action: "question", resource: "*", effect: "deny" },
          { action: "subagent", resource: "*", effect: "deny" },
        )
      })

      editor.update(Agent.ID.make("explore"), (item) => {
        item.name = Agent.Name.make("Explore")
        item.description =
          "Agent rapide spécialisé dans l’exploration du code : trouver des fichiers par motif (ex. : « src/components/**/*.tsx »), rechercher des mots-clés ou répondre à des questions sur l’architecture."
        item.system = PROMPT_EXPLORE
        item.mode = "subagent"
        // Exploration stricte : lecture seule DANS le workspace. Aucun shell,
        // aucune écriture, aucun accès hors du dépôt.
        item.permissions.push(
          { action: "*", resource: "*", effect: "deny" },
          { action: "grep", resource: "*", effect: "allow" },
          { action: "glob", resource: "*", effect: "allow" },
          { action: "webfetch", resource: "*", effect: "allow" },
          { action: "websearch", resource: "*", effect: "allow" },
          { action: "read", resource: "*", effect: "allow" },
          { action: "read", resource: "*.env", effect: "ask" },
          { action: "read", resource: "*.env.*", effect: "ask" },
          { action: "read", resource: "*.env.example", effect: "allow" },
          { action: "subagent", resource: "*", effect: "deny" },
        )
      })

      editor.update(Agent.ID.make("compaction"), (item) => {
        item.name = Agent.Name.make("Compaction")
        item.mode = "primary"
        item.hidden = true
      })

      editor.update(Agent.ID.make("title"), (item) => {
        item.name = Agent.Name.make("Title")
        item.mode = "primary"
        item.hidden = true
        item.system = PROMPT_TITLE
        item.permissions.push({ action: "*", resource: "*", effect: "deny" })
      })

      editor.update(Agent.ID.make("summary"), (item) => {
        item.name = Agent.Name.make("Summary")
        item.mode = "primary"
        item.hidden = true
        item.system = PROMPT_SUMMARY
        item.permissions.push({ action: "*", resource: "*", effect: "deny" })
      })
    })
  }),
})

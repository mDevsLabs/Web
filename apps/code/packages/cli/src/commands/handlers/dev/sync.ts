import { EOL } from "node:os"
import path from "node:path"
import { pullUpstream, readSavedCommands } from "@mdevs/mai-server/dev-mode"
import { Global } from "@mdevs/mai-util/global"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"

export default Runtime.handler(
  Commands.commands.dev.commands.sync,
  Effect.fn("cli.dev.sync")(function* (input) {
    const global = yield* Global.Service
    const repoDir = path.resolve(Option.getOrElse(input.dir, () => process.cwd()))
    const storeFile = path.join(global.data, "dev-commands.json")
    const savedCommands = yield* Effect.tryPromise(() => readSavedCommands(storeFile, repoDir))

    const result = yield* Effect.tryPromise(() =>
      pullUpstream(repoDir, {
        remoteName: Option.getOrUndefined(input.remote),
        remoteUrl: Option.getOrUndefined(input.url),
        branch: Option.getOrUndefined(input.branch),
        dryRun: input.dryRun,
        savedCommands,
      }),
    )

    if (input.format === "json") {
      process.stdout.write(JSON.stringify(result, null, 2) + EOL)
      if (result.status === "conflicted") process.exitCode = 2
      return
    }

    const lines = [result.summary]
    if (result.state.conflicts.length > 0) {
      lines.push(`Conflits (${result.state.conflicts.length}) :`)
      for (const file of result.state.conflicts) {
        lines.push(`  - ${file.path} (${file.hunks.length} bloc(s))`)
      }
      if (!input.prompt) {
        lines.push(
          "Astuce : exécutez `mai dev status --prompt` ou ouvrez `/dev` dans mAI Code pour le diff interactif.",
        )
      }
      process.exitCode = 2
    }
    if (input.prompt) {
      lines.push("", "--- PROMPT IA ---", result.prompt)
    }
    process.stdout.write(lines.join(EOL) + EOL)
  }),
)

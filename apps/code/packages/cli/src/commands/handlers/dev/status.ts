import { EOL } from "node:os"
import path from "node:path"
import {
  buildUpstreamConflictPrompt,
  getDevUpstreamStatus,
  readSavedCommands,
} from "@mdevs/mai-server/dev-mode"
import { Global } from "@mdevs/mai-util/global"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"

export default Runtime.handler(
  Commands.commands.dev.commands.status,
  Effect.fn("cli.dev.status")(function* (input) {
    const global = yield* Global.Service
    const repoDir = path.resolve(Option.getOrElse(input.dir, () => process.cwd()))
    const remote = Option.getOrUndefined(input.remote)
    const branch = Option.getOrUndefined(input.branch)
    const storeFile = path.join(global.data, "dev-commands.json")

    const state = yield* Effect.tryPromise(() => getDevUpstreamStatus(repoDir, { remote, branch }))
    const savedCommands = yield* Effect.tryPromise(() => readSavedCommands(storeFile, repoDir))
    const prompt = buildUpstreamConflictPrompt({
      repoDir: state.repoDir,
      branch: state.branch,
      upstreamRepo: state.upstreamRepo,
      targetRef: `${state.upstreamRemote}/${state.upstreamBranch}`,
      upstreamTag: state.upstreamTag,
      conflicts: state.conflicts,
      savedCommands,
    })

    if (input.format === "json") {
      process.stdout.write(JSON.stringify({ state, ...(input.prompt ? { prompt } : {}) }, null, 2) + EOL)
      return
    }

    const lines = [
      `Mode Dev mAI Code — ${state.repoDir}`,
      `Branche : ${state.branch} · Amont : ${state.upstreamRemote}/${state.upstreamBranch} (${state.upstreamRepo})`,
      ...(state.upstreamTag ? [`Base upstream : ${state.upstreamTag} (${state.upstreamCommit ?? "n/d"})`] : []),
      `Retard : ${state.behind} · Avance : ${state.ahead} · Fusion en cours : ${state.mergeInProgress ? "oui" : "non"}`,
      `Conflits actifs : ${state.conflicts.length}`,
    ]
    for (const file of state.conflicts) {
      lines.push(`  - ${file.path} (${file.binary ? "binaire" : `${file.hunks.length} bloc(s)`})`)
    }
    if (input.prompt) {
      lines.push("", "--- PROMPT IA ---", prompt)
    }
    process.stdout.write(lines.join(EOL) + EOL)
  }),
)

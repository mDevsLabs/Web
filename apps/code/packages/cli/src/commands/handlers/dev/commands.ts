import { EOL } from "node:os"
import path from "node:path"
import {
  executeSavedCommand,
  readSavedCommands,
  removeSavedCommand,
  upsertSavedCommand,
} from "@mdevs/mai-server/dev-mode"
import { Global } from "@mdevs/mai-util/global"
import { Effect, Option } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"

export default Runtime.handler(
  Commands.commands.dev.commands.commands,
  Effect.fn("cli.dev.commands")(function* (input) {
    const global = yield* Global.Service
    const repoDir = path.resolve(Option.getOrElse(input.dir, () => process.cwd()))
    const storeFile = path.join(global.data, "dev-commands.json")

    const add = Option.getOrUndefined(input.add)?.trim()
    const remove = Option.getOrUndefined(input.remove)?.trim()
    const runTarget = Option.getOrUndefined(input.run)?.trim()

    if (add) {
      const label = Option.getOrUndefined(input.label)?.trim() || add
      const list = yield* Effect.tryPromise(() =>
        upsertSavedCommand(storeFile, repoDir, {
          label,
          command: add,
          pinned: input.pin,
        }),
      )
      if (input.format === "json") {
        process.stdout.write(JSON.stringify(list, null, 2) + EOL)
        return
      }
      process.stdout.write(`Commande ajoutée : ${label} (${add})${EOL}`)
      return
    }

    if (remove) {
      const list = yield* Effect.tryPromise(() => removeSavedCommand(storeFile, repoDir, remove))
      if (input.format === "json") {
        process.stdout.write(JSON.stringify(list, null, 2) + EOL)
        return
      }
      process.stdout.write(`Commande supprimée (${remove}).${EOL}`)
      return
    }

    const commands = yield* Effect.tryPromise(() => readSavedCommands(storeFile, repoDir))

    if (runTarget) {
      const match = commands.find((c) => c.id === runTarget || c.label === runTarget)
      const res = yield* Effect.tryPromise(() =>
        executeSavedCommand({
          id: match?.id,
          command: match?.command ?? runTarget,
          cwd: match?.cwd ?? repoDir,
        }),
      )
      if (input.format === "json") {
        process.stdout.write(JSON.stringify(res, null, 2) + EOL)
        if (res.exitCode !== 0) process.exitCode = res.exitCode
        return
      }
      if (res.stdout) process.stdout.write(res.stdout + (res.stdout.endsWith("\n") ? "" : EOL))
      if (res.stderr) process.stderr.write(res.stderr + (res.stderr.endsWith("\n") ? "" : EOL))
      if (res.exitCode !== 0) process.exitCode = res.exitCode
      return
    }

    if (input.format === "json") {
      process.stdout.write(JSON.stringify(commands, null, 2) + EOL)
      return
    }

    process.stdout.write(
      commands.map((c) => `${c.pinned ? "★" : " "} [${c.id}] ${c.label} -> ${c.command}`).join(EOL) + EOL,
    )
  }),
)

import { NodeServices } from "@effect/platform-node"
import { Console, Effect, Stdio } from "effect"
import { CliOutput } from "effect/cli"
import { Commands } from "../../src/commands/commands"
import { Runtime } from "../../src/framework/runtime"
import { MAI_CODE_VERSION } from "../../src/version"

export async function renderHelp(args: ReadonlyArray<string>) {
  const pages: string[] = []
  await Effect.runPromise(
    Runtime.run(Commands, [], { version: MAI_CODE_VERSION }).pipe(
      // Désactive les codes ANSI afin que les assertions sur l'aide restent stables dans un TTY ou avec FORCE_COLOR.
      Effect.provide(CliOutput.layer(CliOutput.defaultFormatter({ colors: false }))),
      Effect.provideService(
        Console.Console,
        Object.assign(Object.create(console), { log: (page: string) => pages.push(page) }),
      ),
      Effect.provide(Stdio.layerTest({ args: Effect.succeed(args) })),
      Effect.provide(NodeServices.layer),
    ),
  )
  return { exitCode: 0, stdout: pages.join("\n"), stderr: "" }
}

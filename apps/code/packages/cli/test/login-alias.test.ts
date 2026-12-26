import { NodeServices } from "@effect/platform-node"
import { expect, test } from "bun:test"
import { Console, Effect, Option, Stdio } from "effect"
import { CliOutput } from "effect/cli"
import { Commands, Server } from "../src/commands/commands"
import { Runtime } from "../src/framework/runtime"

test("login est visible dans l'aide racine et identique à auth login", async () => {
  const [root, login, auth] = await Promise.all([
    run(["--help"]),
    run(["login", "--help"]),
    run(["auth", "login", "--help"]),
  ])

  expect(root.help).toMatch(/^\s+auth\s/m)
  expect(root.help).toMatch(/^\s+login\s/m)
  expect(root.help).toMatch(/^\s+register\s/m)
  expect(root.help).toMatch(/^\s+logout\s/m)
  expect(root.help).toMatch(/^\s+whoami\s/m)
  expect(root.help).toMatch(/^\s+usage\s/m)
  expect(login.help).toContain("mai login [flags]")
  expect(login.help).toContain("--identifier")
  expect(login.help).toContain("--code")
  expect(sections(login.help)).toEqual(sections(auth.help))
})

test("login analyse les options mAI comme auth login sans aucun fournisseur tiers", async () => {
  const url = "http://127.0.0.1:4096"
  const args = ["--identifier", "alice@exemple.fr", "--code", "123456", "--server", url]
  const [login, auth] = await Promise.all([run(["login", ...args]), run(["auth", "login", ...args])])
  const parsed = {
    input: { identifier: Option.some("alice@exemple.fr"), code: Option.some("123456") },
    server: Option.some(url),
  }

  expect(login.calls).toEqual([{ command: "login", ...parsed }])
  expect(auth.calls).toEqual([{ command: "auth login", ...parsed }])
})

function sections(help: string) {
  return help.slice(help.indexOf("FLAGS"))
}

async function run(args: ReadonlyArray<string>) {
  const pages: string[] = []
  const calls: Array<{ command: string; input: unknown; server: unknown }> = []
  const capture = (command: string) => async () => ({
    default: (input: unknown) =>
      Effect.gen(function* () {
        calls.push({ command, input, server: yield* Effect.serviceOption(Server).pipe(Effect.map(Option.flatten)) })
      }),
  })
  await Effect.runPromise(
    Runtime.run(
      Commands,
      [
        { spec: Commands.commands.login.spec, load: capture("login") },
        { spec: Commands.commands.auth.commands.login.spec, load: capture("auth login") },
      ],
      { version: "test" },
    ).pipe(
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
  return { help: pages.join("\n"), calls }
}

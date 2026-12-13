import type { ExperimentalMachineUpdateInput, MachineInfo, MachineUpdateResult } from "@mdevs/mai-client/promise"
import { Duration, Effect, Option } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  ensureMachineClient,
  formatMachineDetails,
  formatMachineUpdate,
  formatMachineUpdateError,
  reportMachineError,
} from "./common"

/** How many machines `--all` asks at once. */
const CONCURRENCY = 4

/** How `--wait` polls the machine list: every two seconds, for at most 90. */
const MACHINE_UPDATE_WAIT = { interval: Duration.seconds(2), attempts: 45 }

export type MachineUpdateInput = Runtime.Input<typeof Commands.commands.machine.commands.update>

/** The part of the client `machine update` uses. */
export interface MachineUpdateClient {
  readonly experimental: {
    readonly machine: {
      readonly list: (options?: { readonly signal?: AbortSignal }) => Promise<ReadonlyArray<MachineInfo>>
      readonly update: (
        input: ExperimentalMachineUpdateInput,
        options?: { readonly signal?: AbortSignal },
      ) => Promise<MachineUpdateResult>
    }
  }
}

export interface MachineUpdateOutput {
  readonly stdout: (line: string) => void
  readonly stderr: (line: string) => void
}

/**
 * Asks each targeted machine's worker to update, prints each answer, and with `--wait` polls the machine list until
 * every machine that is not already up to date is online on its new version. Returns whether any of them failed.
 */
export const runMachineUpdate = Effect.fn("cli.machine.update.run")(function* (
  client: MachineUpdateClient,
  input: MachineUpdateInput,
  output: MachineUpdateOutput,
  wait = MACHINE_UPDATE_WAIT,
) {
  const targets = yield* select(client, input, output)
  const results = yield* Effect.forEach(
    targets,
    (name) =>
      Effect.tryPromise({
        try: (signal) =>
          client.experimental.machine.update(
            {
              name,
              ...(Option.isSome(input.to) ? { version: input.to.value } : {}),
              mode: input.force ? "force" : "drain",
            },
            { signal },
          ),
        catch: (cause) => cause,
      }).pipe(
        Effect.tap((result) => Effect.sync(() => output.stdout(formatMachineUpdate(result)))),
        Effect.map(Option.some),
        Effect.catch((error) =>
          Effect.sync(() => {
            output.stderr(formatMachineUpdateError(error, name))
            return Option.none<MachineUpdateResult>()
          }),
        ),
      ),
    { concurrency: CONCURRENCY },
  )
  const updated = results.flatMap((result) => (Option.isSome(result) ? [result.value] : []))
  const failed = updated.length < targets.length
  if (!input.wait) return failed
  const pending = new Map(
    updated.filter((result) => result.state !== "up-to-date").map((result) => [result.machine, result.version]),
  )
  return (yield* reconnect(client, pending, output, wait)) || failed
})

const handler = Effect.fn("cli.machine.update")(function* (input: MachineUpdateInput) {
  const client = yield* ensureMachineClient()
  const failed = yield* runMachineUpdate(client, input, {
    stdout: (line) => process.stdout.write(line + EOL),
    stderr: (line) => process.stderr.write(line + EOL),
  })
  if (failed) process.exitCode = 1
})

export default Runtime.handler(Commands.commands.machine.commands.update, (input) =>
  handler(input).pipe(Effect.catch((error) => reportMachineError(error, Option.getOrUndefined(input.name)))),
)

/** The machines to update: the one named, or with `--all` every online one, noting each one left out and why. */
const select = Effect.fnUntraced(function* (
  client: MachineUpdateClient,
  input: MachineUpdateInput,
  output: MachineUpdateOutput,
) {
  if (Option.isSome(input.name) && input.all)
    return yield* Effect.fail(new Error("Indiquez un nom de machine ou --all, pas les deux."))
  if (Option.isSome(input.name)) return [input.name.value]
  if (!input.all)
    return yield* Effect.fail(
      new Error("Indiquez un nom de machine, ou --all pour mettre à jour toutes les machines en ligne."),
    )
  const machines = yield* Effect.tryPromise({
    try: (signal) => client.experimental.machine.list({ signal }),
    catch: (cause) => cause,
  })
  machines
    .filter((machine) => machine.status.type !== "online")
    .forEach((machine) => output.stdout(`Ignoré ${machine.id} : ${skipReason(machine.status)}.`))
  const online = machines.filter((machine) => machine.status.type === "online").map((machine) => machine.id)
  if (online.length === 0) output.stdout("Aucune machine en ligne à mettre à jour.")
  return online
})

function skipReason(status: MachineInfo["status"]) {
  if (status.type === "incompatible") return `incompatible, ${formatMachineDetails(status)}`
  return status.type
}

/**
 * Polls until each pending machine is online on its version, or came back incompatible. Returns whether any machine
 * came back incompatible or did not come back within the attempts.
 */
const reconnect = Effect.fnUntraced(function* (
  client: MachineUpdateClient,
  pending: Map<string, string>,
  output: MachineUpdateOutput,
  wait: typeof MACHINE_UPDATE_WAIT,
) {
  const refused = new Set<string>()
  const last = new Map<string, MachineInfo["status"]>()
  for (let attempt = 0; attempt < wait.attempts && pending.size > 0; attempt++) {
    if (attempt > 0) yield* Effect.sleep(wait.interval)
    const machines = yield* Effect.tryPromise({
      try: (signal) => client.experimental.machine.list({ signal }),
      catch: (cause) => cause,
    })
    machines
      .filter((machine) => pending.has(machine.id))
      .forEach((machine) => {
        const version = pending.get(machine.id)
        last.set(machine.id, machine.status)
        if (machine.status.type === "online" && machine.status.version === version) {
          output.stdout(`${machine.id} est en ligne sur le worker ${version}.`)
          pending.delete(machine.id)
          return
        }
        if (machine.status.type !== "incompatible") return
        output.stderr(`${machine.id} est revenu incompatible : ${formatMachineDetails(machine.status)}.`)
        refused.add(machine.id)
        pending.delete(machine.id)
      })
  }
  const seconds = Math.round(Duration.toSeconds(wait.interval) * wait.attempts)
  pending.forEach((version, name) =>
    output.stderr(
      `Délai dépassé après ${seconds}s en attendant le retour de ${name} sur le worker ${version}${describeNow(last.get(name))}.`,
    ),
  )
  return refused.size > 0 || pending.size > 0
})

function describeNow(status: MachineInfo["status"] | undefined) {
  if (!status) return ""
  if (status.type === "online") return status.version ? ` ; exécute ${status.version}` : " ; en ligne"
  return ` ; état : ${status.type}`
}

import {
  isConflictError,
  isForbiddenError,
  isInvalidRequestError,
  isMachineNotFoundError,
  isServiceUnavailableError,
  MaiCode,
  type MachineInfo,
  type MachineInvite,
  type MachineStatus,
  type MachineUpdateResult,
} from "@mdevs/mai-client/promise"
import { Service } from "@mdevs/mai-client/effect/service"
import { MACHINE_LINK_PATH } from "@mdevs/mai-protocol/groups/machine"
import type { Machine } from "@mdevs/mai-schema/machine"
import { Effect, Option } from "effect"
import { EOL } from "node:os"
import { Server, Standalone } from "../../commands"
import { ServerConnection } from "../../../services/server-connection"
import { ServiceConfig } from "../../../services/service-config"
import { isLoopback } from "../../../services/service-urls"
import { errorMessage } from "../../../util/error"

export const ensureMachineClient = Effect.fn("cli.machine.client")(function* () {
  const standalone = yield* Effect.serviceOption(Standalone)
  if (Option.getOrElse(standalone, () => false))
    return yield* Effect.fail(
      new Error(
        "--standalone démarre un serveur pour cette commande uniquement ; une machine nécessite un serveur persistant.",
      ),
    )
  const serverFlag = yield* Effect.serviceOption(Server).pipe(Effect.map(Option.flatten))
  if (Option.isNone(serverFlag) && (yield* ServiceConfig.read()).disabled === true)
    return yield* Effect.fail(
      new Error(
        "La gestion des machines requiert le service d’arrière-plan ; exécutez d’abord « mai service unset disabled ».",
      ),
    )
  const server = yield* ServerConnection.resolve()
  return MaiCode.make({ baseUrl: server.endpoint.url, headers: Service.headers(server.endpoint) })
})

export function machineReach(urls: ReadonlyArray<string>): Array<Machine.Reach> {
  const parsed = urls.map((raw) => {
    const url = new URL(MACHINE_LINK_PATH, raw)
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
    return { href: url.href, loopback: isLoopback(url.hostname) }
  })
  const ordered = [...parsed.filter((entry) => !entry.loopback), ...parsed.filter((entry) => entry.loopback)]
  return [...new Set(ordered.map((entry) => entry.href))].map((url) => ({ type: "url" as const, url }))
}

export function formatMachineAdd(input: {
  readonly name: string
  readonly join: string
  readonly expires: number
  readonly reach: MachineInvite["reach"]
  readonly tty: boolean
  readonly now?: number
}) {
  if (!input.tty) return input.join + EOL
  const addresses = input.reach.length
    ? input.reach.map((entry) => `  ${entry.type === "iroh" ? "iroh" : entry.url}`)
    : ["  (aucune)"]
  const access = input.reach.some((entry) => entry.type === "iroh")
    ? "Fonctionne depuis n’importe quel réseau."
    : input.reach.some((entry) => entry.type === "url" && !isLoopback(new URL(entry.url).hostname))
      ? "Fonctionne depuis les ordinateurs pouvant joindre l’une de ces adresses."
      : "Fonctionne uniquement sur cet ordinateur. Passez --url avec une adresse joignable depuis d’autres ordinateurs."
  return (
    [
      `Machine : ${input.name}`,
      formatExpiry(input.expires, input.now),
      "",
      input.join,
      "",
      access,
      "Adresses :",
      ...addresses,
    ].join(EOL) + EOL
  )
}

export function formatMachineList(machines: ReadonlyArray<MachineInfo>) {
  if (machines.length === 0) return "Aucune machine ajoutée."
  const nameWidth = Math.max(...machines.map((machine) => machine.id.length))
  const statusWidth = Math.max(...machines.map((machine) => machine.status.type.length))
  return machines
    .map((machine) => {
      const details = formatMachineDetails(machine.status)
      if (!details) return `${machine.id.padEnd(nameWidth)}  ${machine.status.type}`
      return `${machine.id.padEnd(nameWidth)}  ${machine.status.type.padEnd(statusWidth)}  ${details}`
    })
    .join(EOL)
}

export function formatMachineDetails(status: MachineStatus) {
  if (status.type === "online") {
    const connection = status.connection
    const route = connection?.type === "iroh" ? connection.route : undefined
    const carrier = connection
      ? [connection.type, route?.path, route && `${Math.round(route.rtt)}ms`].filter((part) => part).join(" ")
      : undefined
    return [`${status.os}/${status.arch}`, status.version ? `v${status.version}` : undefined, carrier]
      .filter((part) => part !== undefined)
      .join("  ")
  }
  if (status.type !== "incompatible") return undefined
  const reason = status.reason
  if (reason.type === "protocol-error")
    return "le worker a envoyé un premier message illisible par ce serveur ; mettez à jour mai-worker sur cette machine"
  const update =
    reason.worker < reason.server
      ? "mettez à jour mai-worker sur cette machine"
      : "mettez à jour mAI Code sur ce serveur"
  return `le worker utilise le protocole ${reason.worker}, ce serveur requiert ${reason.server} ; ${update}`
}

export function formatMachineError(error: unknown, name?: string) {
  if (isForbiddenError(error)) {
    return "Les machines sont expérimentales et désactivées sur ce serveur. Activez-les avec MAI_CODE_FLAGS=machines ou experimental.machines: true dans votre configuration."
  }
  if (isInvalidRequestError(error) && error.kind === "invalid_name") {
    const label = name === undefined ? "Ce nom" : JSON.stringify(name)
    return `${label} n’est pas un nom de machine valide. Utilisez des lettres minuscules, des chiffres et des tirets, en commençant par une lettre, de 2 à 63 caractères, et pas « local ».`
  }
  if (isMachineNotFoundError(error)) return `Aucune machine nommée ${JSON.stringify(name ?? error.machine)}.`
  if (isConflictError(error)) {
    const target = name ?? error.resource
    const label = target === undefined ? "Cette machine" : `La machine ${JSON.stringify(target)}`
    return `${label} est déjà appairée. Passez --replace pour générer une nouvelle chaîne de connexion ; dès que le nouvel ordinateur rejoint, l’ordinateur actuellement appairé ne pourra plus se connecter.`
  }
  return errorMessage(error)
}

export function formatMachineUpdate(result: MachineUpdateResult) {
  switch (result.state) {
    case "up-to-date":
      return `${result.machine} exécute déjà le worker ${result.version}.`
    case "downloading":
      return `${result.machine} télécharge le worker ${result.version}.`
    case "draining":
      return `${result.machine} a le worker ${result.version} prêt et redémarrera une fois ${plural(result.runningProcesses ?? 0, "commande en cours", "commandes en cours")} et ${plural(result.activeForwards ?? 0, "redirection de port", "redirections de port")} terminés.`
    case "restarting":
      return `${result.machine} redémarre sur le worker ${result.version}.`
  }
}

/** The server words refusals, offline machines and invalid versions itself; the rest read as any machine error. */
export function formatMachineUpdateError(error: unknown, name?: string) {
  if (isConflictError(error) || isServiceUnavailableError(error)) return error.message
  if (isInvalidRequestError(error) && error.kind === "invalid_version") return error.message
  return formatMachineError(error, name)
}

export function reportMachineError(error: unknown, name?: string) {
  return Effect.sync(() => {
    process.stderr.write(formatMachineError(error, name) + EOL)
    process.exitCode = 1
  })
}

function plural(count: number, noun: string, pluralNoun = `${noun}s`) {
  return `${count} ${count === 1 ? noun : pluralNoun}`
}

function formatExpiry(expires: number, now = Date.now()) {
  const remaining = Math.max(0, expires - now)
  const minutes = Math.round(remaining / 60_000)
  const at = new Date(expires).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (minutes === 0) return `Expire dans moins d’une minute (à ${at}).`
  return `Expire dans ${minutes} ${minutes === 1 ? "minute" : "minutes"} (à ${at}).`
}

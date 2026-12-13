import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { formatTierLabel, resolveActiveCliSession } from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.whoami,
  Effect.fn("cli.auth.whoami")(function* (input) {
    const active = resolveActiveCliSession()
    if (!active) {
      const message = "Aucune session mAI active. Exécutez « mai login » pour vous connecter."
      if (input.format === "json") {
        process.stdout.write(JSON.stringify({ authenticated: false, message }, null, 2) + EOL)
      } else {
        process.stdout.write(message + EOL)
      }
      process.exitCode = 1
      return
    }

    // Lecture purement locale de la session active : aucun appel au site requis pour « whoami ».
    const identity = {
      authenticated: true,
      email: active.email ?? null,
      username: active.username ?? null,
      tier: active.tier ?? "free",
      source: active.source,
    }

    if (input.format === "json") {
      process.stdout.write(JSON.stringify(identity, null, 2) + EOL)
      return
    }

    const lines = [
      `Compte mAI : ${identity.email ?? identity.username ?? "Connecté"}`,
      ...(identity.username ? [`Nom d’utilisateur : @${identity.username}`] : []),
      `Forfait : ${formatTierLabel(identity.tier)}`,
    ]
    process.stdout.write(lines.join(EOL) + EOL)
  }),
)

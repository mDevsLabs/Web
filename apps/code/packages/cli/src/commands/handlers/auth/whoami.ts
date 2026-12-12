import { clearStoredMaiSession } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  createCliAuthClient,
  formatCliReloginMessage,
  formatTierLabel,
  resolveActiveCliSession,
} from "./mai-cli-client"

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

    const client = createCliAuthClient()
    const usage = yield* Effect.tryPromise(() => client.fetchUsage(active.token))
    if ("ok" in usage && !usage.ok) {
      if (usage.requiresRelogin && active.source === "session") {
        clearStoredMaiSession()
      }
      const msg = formatCliReloginMessage(usage.message, usage.requiresRelogin)
      if (input.format === "json") {
        process.stdout.write(
          JSON.stringify(
            {
              authenticated: false,
              requiresRelogin: usage.requiresRelogin,
              error: msg,
            },
            null,
            2,
          ) + EOL,
        )
      } else {
        process.stdout.write(msg + EOL)
      }
      process.exitCode = 1
      return
    }

    const identity = {
      authenticated: true,
      email: usage.email ?? active.email ?? null,
      username: usage.username ?? active.username ?? null,
      tier: usage.tier ?? active.tier ?? "free",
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

import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { formatTierLabel, resolveActiveCliSession } from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.list,
  Effect.fn("cli.auth.list")(function* (input) {
    const active = resolveActiveCliSession()

    if (!active) {
      if (input.format === "json") {
        process.stdout.write(JSON.stringify({ authenticated: false, provider: "mai" }, null, 2) + EOL)
        return
      }
      process.stdout.write("Aucune session mAI active. Exécutez « mai login » pour vous connecter." + EOL)
      return
    }

    // Lecture locale uniquement : « mai usage » reste la commande dédiée pour interroger le quota serveur.
    const summary = {
      authenticated: true,
      provider: "mai",
      source: active.source,
      email: active.email ?? null,
      username: active.username ?? null,
      tier: active.tier ?? "free",
    }

    if (input.format === "json") {
      process.stdout.write(JSON.stringify(summary, null, 2) + EOL)
      return
    }

    const identity = summary.email || summary.username || "Compte mAI connecté"
    process.stdout.write(
      `mAI (${identity}) · forfait ${formatTierLabel(summary.tier)} · source ${active.source === "handoff" ? "mAI Desktop" : "session locale"}` +
        EOL,
    )
  }),
)

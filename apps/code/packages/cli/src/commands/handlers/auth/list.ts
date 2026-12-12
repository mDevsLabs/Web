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

    const client = createCliAuthClient()
    const usage = yield* Effect.tryPromise(() => client.fetchUsage(active.token))

    if ("ok" in usage && !usage.ok) {
      if (usage.requiresRelogin && active.source === "session") {
        clearStoredMaiSession()
      }
      const msg = formatCliReloginMessage(usage.message, usage.requiresRelogin)
      const payload = {
        authenticated: false,
        provider: "mai",
        source: active.source,
        requiresRelogin: usage.requiresRelogin,
        error: msg,
      }
      if (input.format === "json") {
        process.stdout.write(JSON.stringify(payload, null, 2) + EOL)
      } else {
        process.stdout.write(msg + EOL)
      }
      if (usage.requiresRelogin) process.exitCode = 1
      return
    }

    const summary = {
      authenticated: true,
      provider: "mai",
      source: active.source,
      email: usage.email ?? active.email ?? null,
      username: usage.username ?? active.username ?? null,
      tier: usage.tier ?? active.tier ?? "free",
      tokensUsed: usage.tokensUsed,
      limit: usage.limit,
      resetAt: usage.resetAt ?? null,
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

import { clearStoredMaiSession } from "@mdevs/mai-auth"
import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  createCliAuthClient,
  formatCliReloginMessage,
  formatUsageReport,
  resolveActiveCliSession,
} from "./mai-cli-client"

export default Runtime.handler(
  Commands.commands.auth.commands.usage,
  Effect.fn("cli.auth.usage")(function* (input) {
    const active = resolveActiveCliSession()
    if (!active) {
      const message = "Aucune session mAI active. Exécutez « mai login » pour consulter votre quota."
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

    if (input.format === "json") {
      process.stdout.write(
        JSON.stringify(
          {
            authenticated: true,
            email: usage.email ?? null,
            username: usage.username ?? null,
            tier: usage.tier,
            tokensUsed: usage.tokensUsed,
            limit: usage.limit,
            weekStart: usage.weekStart ?? null,
            resetAt: usage.resetAt ?? null,
          },
          null,
          2,
        ) + EOL,
      )
      return
    }

    process.stdout.write(formatUsageReport(usage) + EOL)
  }),
)

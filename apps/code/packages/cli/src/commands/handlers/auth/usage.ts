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
      const aiPercent =
        typeof usage.ai?.percent === "number"
          ? Math.min(100, Math.max(0, Math.round(usage.ai.percent)))
          : usage.limit > 0
            ? Math.min(100, Math.max(0, Math.round((usage.tokensUsed / usage.limit) * 100)))
            : 0
      process.stdout.write(
        JSON.stringify(
          {
            authenticated: true,
            email: usage.email ?? null,
            username: usage.username ?? null,
            tier: usage.tier,
            ai: {
              percent: aiPercent,
              weekStart: usage.ai?.weekStart ?? usage.weekStart ?? null,
              resetAt: usage.ai?.resetAt ?? usage.resetAt ?? null,
            },
            images: usage.images
              ? {
                  usedToday: usage.images.usedToday,
                  dailyLimit: usage.images.dailyLimit,
                  percent: Math.min(100, Math.max(0, Math.round(usage.images.percent))),
                  resetAt: usage.images.resetAt ?? null,
                }
              : null,
            speech: usage.speech
              ? {
                  requestsCount: usage.speech.requestsCount ?? 0,
                  transcriptionDailyMinutesLimit: usage.speech.transcriptionDailyMinutesLimit ?? null,
                  percent: Math.min(100, Math.max(0, Math.round(usage.speech.percent))),
                  resetAt: usage.speech.resetAt ?? null,
                }
              : null,
            storage: usage.storage
              ? {
                  percent: Math.min(100, Math.max(0, Math.round(usage.storage.percent))),
                  filesCount: usage.storage.filesCount,
                  overLimit: usage.storage.overLimit,
                }
              : null,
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

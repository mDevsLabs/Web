export * as UsageLimits from "./usage-limits.js"

import { getMaiCodeApiBase, MaiAuthClient, readSessionTokenFromHandoff } from "@mdevs/mai-auth"
import { UsageLimits } from "@mdevs/mai-schema/usage-limits"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"

export const Info = UsageLimits.Info
export type Info = UsageLimits.Info

export class UnavailableError extends Schema.TaggedError<UnavailableError>()("UsageLimits.UnavailableError", {
  message: Schema.String,
}) {}

export interface Interface {
  /** Quota hebdomadaire du compte mAI connecté, ou undefined si hors session. */
  readonly get: () => Effect.Effect<Info | undefined, UnavailableError>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-UsageLimits") {}

export const layer = Layer.effect(
  Service,
  Effect.sync(() => {
    const get = Effect.fn("UsageLimits.get")(function* () {
      const handoff = readSessionTokenFromHandoff()
      const client = new MaiAuthClient()
      const token = handoff.valid && handoff.token ? handoff.token : client.readSession()?.token
      if (!token) return undefined

      const usage = yield* Effect.promise(() => client.fetchUsage(token))
      if (!usage.ok) {
        if (usage.status === 401) return undefined
        return yield* new UnavailableError({ message: usage.message })
      }

      const aiUsed = usage.ai?.tokensUsed ?? usage.tokensUsed
      const aiLimit = usage.ai?.limit ?? usage.limit
      const percent =
        aiLimit > 0 && Number.isFinite(aiUsed)
          ? Math.min(100, Math.round((aiUsed / aiLimit) * 100))
          : (usage.ai?.percent ?? 0)
      const resetSource = usage.ai?.resetAt ?? usage.resetAt
      const resetsAt = resetSource ? new Date(resetSource).getTime() : Date.now() + 7 * 24 * 60 * 60 * 1000
      const weekStartMs =
        (usage.ai?.weekStart ?? usage.weekStart) ? Date.parse((usage.ai?.weekStart ?? usage.weekStart)!) : Number.NaN
      const parseOptionalInstant = (iso: string | null | undefined) => {
        if (!iso) return undefined
        const ms = Date.parse(iso)
        return Number.isFinite(ms) ? ms : undefined
      }
      const settingsUrl = (() => {
        if (usage.usageUrl) return usage.usageUrl
        const apiBase = getMaiCodeApiBase()
        try {
          return `${new URL(apiBase).origin}/settings`
        } catch {
          return `${apiBase}/usage`
        }
      })()

      return {
        workspace: {
          id: usage.id || usage.email || usage.username || "mai",
          name: `${usage.tier || "Free"} · mAI`,
          usageURL: settingsUrl,
        },
        mai: {
          tier: usage.tier || "Free",
          ai: {
            tokensUsed: aiUsed,
            limit: aiLimit,
            percent,
            resetsAt: Number.isFinite(resetsAt) ? resetsAt : Date.now(),
            ...(Number.isFinite(weekStartMs) ? { weekStart: weekStartMs } : {}),
          },
          ...(usage.images
            ? {
                images: {
                  usedToday: usage.images.usedToday,
                  dailyLimit: usage.images.dailyLimit,
                  percent: usage.images.percent,
                  ...(parseOptionalInstant(usage.images.resetAt) !== undefined
                    ? { resetsAt: parseOptionalInstant(usage.images.resetAt) }
                    : {}),
                },
              }
            : {}),
          ...(usage.speech
            ? {
                speech: {
                  tokensUsed: usage.speech.tokensUsed,
                  limit: usage.speech.limit,
                  ...(typeof usage.speech.requestsCount === "number"
                    ? { requestsCount: usage.speech.requestsCount }
                    : {}),
                  ...(typeof usage.speech.transcriptionDailyMinutesLimit === "number"
                    ? { transcriptionDailyMinutesLimit: usage.speech.transcriptionDailyMinutesLimit }
                    : {}),
                  percent: usage.speech.percent,
                  ...(parseOptionalInstant(usage.speech.resetAt) !== undefined
                    ? { resetsAt: parseOptionalInstant(usage.speech.resetAt) }
                    : {}),
                },
              }
            : {}),
          ...(usage.storage
            ? {
                storage: {
                  bytesUsed: usage.storage.bytesUsed,
                  bytesLimit: usage.storage.bytesLimit,
                  percent: usage.storage.percent,
                  filesCount: usage.storage.filesCount,
                  overLimit: usage.storage.overLimit,
                },
              }
            : {}),
        },
        budgets: [],
      }
    })

    return Service.of({ get })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [],
})

export * as UsageLimits from "./usage-limits.js"

import { getMaiCodeApiBase, MaiAuthClient, readSessionTokenFromHandoff } from "@mdevs/mai-auth"
import { UsageLimits } from "@mdevs/mai-schema/usage-limits"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"

export const Info = UsageLimits.Info
export type Info = UsageLimits.Info

export class UnavailableError extends Schema.TaggedError<UnavailableError>()(
  "UsageLimits.UnavailableError",
  {
    message: Schema.String,
  },
) {}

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

      const percent = usage.limit > 0 ? Math.min(100, Math.round((usage.tokensUsed / usage.limit) * 100)) : 0
      const resetsAt = usage.resetAt ? new Date(usage.resetAt).getTime() : Date.now() + 7 * 24 * 60 * 60 * 1000
      const meter = {
        percent,
        limited: usage.limit > 0 && usage.tokensUsed >= usage.limit,
        resetsAt: Number.isFinite(resetsAt) ? resetsAt : Date.now(),
      }

      return {
        workspace: {
          id: usage.id || usage.email || usage.username || "mai",
          name: `${usage.tier || "Free"} · mAI`,
          usageURL: `${getMaiCodeApiBase()}/usage`,
        },
        go: {
          rolling: meter,
          weekly: meter,
          monthly: meter,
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

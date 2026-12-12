export * as ModelsDev from "./models-dev.js"

import { Event } from "@mdevs/mai-schema/models-dev"
import { Hash } from "@mdevs/mai-util/hash"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import type { Model } from "./model.js"
import type { Provider } from "./provider.js"

export { Event }

/**
 * Bouchon local hors-ligne remplaçant le catalogue tiers models.dev.
 * Le catalogue actif provient exclusivement de `/api/code/v1/models` via `@mdevs/mai-auth`.
 */
export interface VoiceModel {
  readonly id: string
  readonly name: string
  readonly api: string
  readonly releaseDate: string
}

export interface Snapshot {
  readonly info: Provider.Info
  readonly models: readonly Model.Info[]
  readonly speeds?: readonly Model.Info[]
  readonly voices?: readonly VoiceModel[]
  readonly environment: readonly string[]
  readonly subscriptions?: Readonly<Record<string, readonly string[]>>
}

export interface Interface {
  readonly get: (speeds?: boolean, promotions?: boolean) => Effect.Effect<readonly Snapshot[]>
  readonly refresh: (force?: boolean) => Effect.Effect<void>
}

export const Options = Schema.Struct({
  url: Schema.optional(Schema.String),
  file: Schema.optional(Schema.String),
  fetch: Schema.optional(Schema.Boolean),
  snapshot: Schema.optional(Schema.Boolean),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-ModelsDev") {}

export const view = (
  snapshots: readonly Snapshot[],
  _speeds: boolean,
  _promotions = false,
): readonly Snapshot[] => snapshots

export const bodyDigest = (text: string) => Hash.sha256(text)

export const layer = (_options?: Options) =>
  Layer.succeed(
    Service,
    Service.of({
      get: () => Effect.succeed([]),
      refresh: () => Effect.void,
    }),
  )

export function configured(options?: Options) {
  return makeGlobalNode({
    service: Service,
    layer: layer(options),
    deps: [],
  })
}

export const node = configured()

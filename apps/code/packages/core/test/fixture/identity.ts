import { Identity } from "@mdevs/mai-core/identity"
import { Effect, Layer } from "effect"

/** No identities configured: headers pass through unchanged. */
export const noIdentities = Layer.mock(Identity.Service, {
  get: () => Effect.succeed(undefined),
  headers: (headers) => Effect.succeed(headers && { ...headers }),
})

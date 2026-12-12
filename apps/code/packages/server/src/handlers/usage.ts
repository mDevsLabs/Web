import { UsageLimits } from "@mdevs/mai-core/usage-limits"
import { ServiceUnavailableError } from "@mdevs/mai-protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

export const UsageHandler = HttpApiBuilder.group(Api, "server.usage", (handlers) =>
  Effect.gen(function* () {
    return handlers.handle(
      "usage.limits",
      Effect.fn("server.usage.limits")(function* () {
        const limits = yield* UsageLimits.Service
        return yield* response(
          limits.get().pipe(
            Effect.map((info) => info ?? null),
            Effect.mapError((error) => new ServiceUnavailableError({ message: error.message, service: "mai" })),
          ),
        )
      }),
    )
  }),
)

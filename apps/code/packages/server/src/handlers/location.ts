import { requestMaiSyncRefresh } from "@mdevs/mai-auth"
import { Flag } from "@mdevs/mai-core/flag"
import { Location } from "@mdevs/mai-core/location"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Project } from "@mdevs/mai-core/project"
import { ForbiddenError, ServiceUnavailableError } from "@mdevs/mai-protocol/errors"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Cause, Effect } from "effect"
import type { HttpServerRequest } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { locationErrors, requestRef } from "../location"

export const LocationHandler = HttpApiBuilder.group(Api, "server.location", (handlers) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    return handlers
      .handle(
        "location.get",
        Effect.fnUntraced(function* () {
          const location = yield* Location.Service
          return new Location.Info({
            directory: location.directory,
            project: location.project,
          })
        }),
      )
      .handle("location.reload", () => {
        // Force le rafraîchissement du bundle Web lors du rechargement des emplacements,
        // même si la CLI a muté le compte depuis un processus séparé.
        requestMaiSyncRefresh()
        return locations.reload.pipe(
          Effect.withSpan("LocationServiceMap.reload"),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(Cause.fromReasons<never>(cause.reasons.filter(Cause.isInterruptReason)))
              : Effect.fail(new ServiceUnavailableError({ message: Cause.pretty(cause), service: "location" })),
          ),
        )
      })
  }),
)

export const makeScratch = Effect.gen(function* () {
  const locations = yield* LocationServiceMap.Service
  const global = yield* Global.Service
  const fs = yield* FSUtil.Service
  return Effect.fn("LocationHandler.scratch")(function* (request: HttpServerRequest.HttpServerRequest) {
    const enabled = yield* Flag.enabled("no_project").pipe(
      Effect.provide(locations.get(requestRef(request))),
      locationErrors,
    )
    if (!enabled) return yield* new ForbiddenError({ message: "No project is disabled" })
    return yield* Project.scratch(fs, global).pipe(
      Effect.mapError((error) => new ServiceUnavailableError({ message: error.message, service: "location" })),
    )
  })
})

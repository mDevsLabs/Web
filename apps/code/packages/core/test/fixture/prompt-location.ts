import type { FileSystem } from "@mdevs/mai-core/filesystem"
import { Bus } from "@mdevs/mai-core/bus"
import { Image } from "@mdevs/mai-core/image"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { makeLocationServiceMap } from "./location-service-map"
import type { LocationServices } from "@mdevs/mai-core/location-services"
import { Plugin } from "@mdevs/mai-core/plugin"
import { PluginHooks } from "@mdevs/mai-core/plugin/hooks"
import { Skill } from "@mdevs/mai-core/skill"
import type { Location } from "@mdevs/mai-schema/location"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Effect, Layer } from "effect"

// Plain-prompt unit fixtures use virtual directories.
export const promptLocationNode = makeGlobalNode({
  service: LocationServiceMap.Service,
  layer: Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      return yield* makeLocationServiceMap(
        (_ref: Location.Ref) =>
          LayerNode.compile(LayerNode.group([PluginHooks.node, Image.node, Skill.node, Plugin.node]), {
            replacements: [
              Bus.node.replace(Layer.succeed(Bus.Service, bus)),
              Plugin.node.replace(Layer.mock(Plugin.Service, { awaitActivation: Effect.void })),
            ],
          }) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
      )
    }),
  ),
  deps: [Bus.node],
})

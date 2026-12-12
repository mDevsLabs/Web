import type { MaiCodeEvent } from "@mdevs/mai-client"
import type { SelectedEvent, SubscribeOptions } from "@mdevs/mai-client/promise/api"

// Space events go only to event stream subscribers of their space, never to plugins.
type EventType = Exclude<MaiCodeEvent["type"], "server.connected" | `experimental.space.${string}`>

export interface EventDomain {
  readonly subscribe: <Type extends EventType = EventType>(
    options?: SubscribeOptions<Type>,
  ) => AsyncIterable<SelectedEvent<MaiCodeEvent, Type>>
}

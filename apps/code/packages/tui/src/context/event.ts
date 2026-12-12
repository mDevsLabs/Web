import type { MaiCodeEvent } from "@mdevs/mai-client"
import { useClient } from "./client"

type EventMetadata = {
  directory: string | undefined
}
type MaiCodeEventMap = { [Type in MaiCodeEvent["type"]]: Extract<MaiCodeEvent, { type: Type }> }

export function useEvent() {
  const client = useClient()

  function subscribe(handler: (event: MaiCodeEvent, metadata: EventMetadata) => void) {
    return client.event.listen(({ details }) => {
      if (details.type === "server.connected") return
      handler(details, { directory: details.location?.directory })
    })
  }

  function on<T extends MaiCodeEvent["type"]>(
    type: T,
    handler: (event: MaiCodeEventMap[T], metadata: EventMetadata) => void,
  ) {
    return client.event.on(type, (event) => {
      handler(event, { directory: event.location?.directory })
    })
  }

  return {
    subscribe,
    on,
  }
}

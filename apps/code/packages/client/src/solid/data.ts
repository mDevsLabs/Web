// Client data layer: apply server events and cache API reads into a Solid store.
// Prefer straightforward projection. Invalidated reads revalidate serially so an older
// response cannot commit after its replacement. Reconnect invalidates cached reads;
// active UI owners decide what to sync again.

import { createEffect, onCleanup } from "solid-js"
import {
  type CreateDataInput,
  type DataPendingStatus,
  type DataResultCallbacks,
  type DataSessionStatus,
  type FormWithLocation,
  locationKey,
  settleMs,
} from "./data-helpers.js"
import { createDataRuntime } from "./data-runtime.js"
import { createDataEventHandler } from "./data-events.js"
import { createDataMethods } from "./data-methods.js"

export type { MaiCodeEventMap, ShellWithLocation } from "./data-helpers.js"
export {
  type CreateDataInput,
  type DataPendingStatus,
  type DataSessionStatus,
  type FormWithLocation,
  locationKey,
  settleMs,
}

export function createData(config: CreateDataInput) {
  let resultRef!: ReturnType<typeof createDataMethods>
  const getResult = (): DataResultCallbacks => resultRef
  const rt = createDataRuntime(config, getResult)
  const result = createDataMethods(rt)
  resultRef = result
  const handleEvent = createDataEventHandler(rt, getResult)

  createEffect(() => {
    if (config.connection?.status() === "connected") return
    rt.sync.invalidate()
  })

  onCleanup(
    config.event.listen(({ details }) => {
      handleEvent(details)
    }),
  )

  return result
}

export type Data = ReturnType<typeof createData>

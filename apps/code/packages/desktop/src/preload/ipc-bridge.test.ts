import { describe, expect, test } from "bun:test"
import { createPreloadIpcBridge, type PreloadPort } from "./ipc-bridge"

describe("preload IPC bridge", () => {
  test("buffers a port arriving before connect and delivers it when connect runs", () => {
    const events: string[] = []
    const port = (name: string): PreloadPort & { name: string } => ({
      name,
      close: () => events.push(`close:${name}`),
    })

    const bridge = createPreloadIpcBridge({
      deliver: (value) => events.push(`deliver:${value.name}`),
      notifyReady: () => events.push("notifyReady"),
    })

    const first = port("first")
    const second = port("second")
    bridge.receivePort(undefined)
    bridge.receivePort(first)
    bridge.receivePort(second)
    expect(events).toEqual(["close:first"])

    bridge.connect()
    expect(events).toEqual(["close:first", "deliver:second"])
  })

  test("notifies main on connect when no port arrived yet, then delivers directly", () => {
    const events: string[] = []
    const bridge = createPreloadIpcBridge<{ id: string; close(): void }>({
      deliver: (value) => events.push(`deliver:${value.id}`),
      notifyReady: () => events.push("notifyReady"),
    })

    bridge.connect()
    bridge.receivePort({ id: "p1", close: () => events.push("close:p1") })
    expect(events).toEqual(["notifyReady", "deliver:p1"])
  })

  test("closes an undelivered buffered port on dispose", () => {
    const events: string[] = []
    const bridge = createPreloadIpcBridge({
      deliver: () => events.push("deliver"),
      notifyReady: () => events.push("notifyReady"),
    })

    bridge.receivePort({ close: () => events.push("close") })
    bridge.dispose()
    expect(events).toEqual(["close"])
  })
})

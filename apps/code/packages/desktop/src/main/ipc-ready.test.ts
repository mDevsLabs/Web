import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import type { WebContents } from "electron"
import { acceptsIpcReadyEvent, createIpcReadyRegistry, wireWindowPort, type PortSender } from "./ipc-ready"

function fakeSender(options: { url?: string; loading?: boolean; destroyed?: boolean } = {}) {
  const events = new EventEmitter()
  let url = options.url ?? "oc://renderer/index.html"
  let loading = options.loading ?? true
  let destroyed = options.destroyed ?? false
  const mainFrame = {
    get url() {
      return url
    },
  }

  // SAFETY: ipc-ready only inspects lifecycle methods, `mainFrame`, `isLoading`, `getURL`, and EventEmitter hooks.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const sender = {
    isDestroyed: () => destroyed,
    isLoading: () => loading,
    getURL: () => url,
    mainFrame,
    on: events.on.bind(events),
    once: events.once.bind(events),
    off: events.off.bind(events),
  } as unknown as WebContents & PortSender

  return {
    sender,
    mainFrame,
    emitNavigate(nextUrl: string) {
      url = nextUrl
      events.emit("did-navigate", {}, nextUrl)
    },
    emitFinishLoad() {
      loading = false
      events.emit("did-finish-load")
    },
    destroy() {
      destroyed = true
      events.emit("destroyed")
    },
  }
}

describe("IPC ready handshake", () => {
  test.each([
    { name: "main frame on renderer scheme", url: "oc://renderer/index.html", main: true, destroyed: false, ok: true },
    {
      name: "main frame on dev origin",
      url: "http://localhost:5173/index.html",
      dev: "http://localhost:5173",
      main: true,
      destroyed: false,
      ok: true,
    },
    { name: "subframe on renderer origin", url: "oc://renderer/index.html", main: false, destroyed: false, ok: false },
    { name: "missing senderFrame", url: undefined, main: false, destroyed: false, ok: false },
    { name: "destroyed sender", url: "oc://renderer/index.html", main: true, destroyed: true, ok: false },
    { name: "external HTTPS page", url: "https://evil.test/", main: true, destroyed: false, ok: false },
    { name: "preview scheme", url: "oc-preview://file/index.html", main: true, destroyed: false, ok: false },
    { name: "other host on renderer scheme", url: "oc://evil/index.html", main: true, destroyed: false, ok: false },
  ])("validates ready signal: $name", ({ url, dev, main, destroyed, ok }) => {
    const previous = process.env.ELECTRON_RENDERER_URL

    try {
      if (dev) process.env.ELECTRON_RENDERER_URL = dev
      else delete process.env.ELECTRON_RENDERER_URL

      const frame = url ? { url } : null
      const sender = {
        isDestroyed: () => destroyed,
        mainFrame: main && frame ? frame : { url: "oc://renderer/index.html" },
      }

      expect(acceptsIpcReadyEvent({ sender, senderFrame: frame })).toBe(ok)
    } finally {
      if (previous !== undefined) process.env.ELECTRON_RENDERER_URL = previous
      else delete process.env.ELECTRON_RENDERER_URL
    }
  })

  test("delivers early ready signals once the observer installs and drops stale navigations", () => {
    const registry = createIpcReadyRegistry()
    const early = fakeSender({ url: "oc://renderer/index.html" })
    const navigated = fakeSender({ url: "oc://renderer/index.html" })
    const closed = fakeSender({ url: "oc://renderer/index.html" })
    const late = fakeSender({ url: "oc://renderer/index.html" })

    registry.onReady({ sender: early.sender, senderFrame: early.mainFrame })
    registry.onReady({ sender: early.sender, senderFrame: early.mainFrame })
    registry.onReady({ sender: navigated.sender, senderFrame: navigated.mainFrame })
    registry.onReady({ sender: closed.sender, senderFrame: closed.mainFrame })

    navigated.emitNavigate("oc://renderer/index.html?reload=1")
    closed.destroy()

    const observed: WebContents[] = []
    const stop = registry.setObserver((sender) => observed.push(sender))
    expect(observed).toEqual([early.sender])

    registry.onReady({ sender: late.sender, senderFrame: late.mainFrame })
    expect(observed).toEqual([early.sender, late.sender])

    stop()
  })

  test("posts the port immediately when ready before did-finish-load without duplicating on load", () => {
    const registry = createIpcReadyRegistry()
    const { sender, mainFrame, emitNavigate, emitFinishLoad, destroy } = fakeSender({
      url: "oc://renderer/index.html",
      loading: true,
    })

    const events: string[] = []
    const registered = new Map<PortSender, () => void>()
    const stop = registry.setObserver((target) => registered.get(target)?.())

    wireWindowPort(
      { isDestroyed: () => sender.isDestroyed(), webContents: sender },
      {
        prepare: () => events.push("prepare"),
        bind: () => events.push("bind"),
        register: (target, post) => registered.set(target, post),
        unregister: (target) => {
          registered.delete(target)
          events.push("unregister")
        },
      },
    )

    expect(events).toEqual([])

    // Renderer calls connectIpc while subresources are still loading (`did-finish-load` has not fired yet).
    registry.onReady({ sender, senderFrame: mainFrame })
    expect(events).toEqual(["bind"])

    // A slow `did-finish-load` afterwards must not replace the already-bound port.
    emitFinishLoad()
    expect(events).toEqual(["bind"])

    // Full reload / navigation resets the per-document guard and delivers a fresh port to the next document.
    emitNavigate("oc://renderer/index.html?next=1")
    expect(events).toEqual(["bind", "prepare"])
    registry.onReady({ sender, senderFrame: mainFrame })
    expect(events).toEqual(["bind", "prepare", "bind"])

    // Untrusted navigation cannot receive a port even if did-finish-load fires.
    emitNavigate("https://evil.test/")
    emitFinishLoad()
    expect(events).toEqual(["bind", "prepare", "bind"])

    destroy()
    expect(events).toEqual(["bind", "prepare", "bind", "unregister"])
    stop()
  })
})

import type { IpcMain, IpcMainEvent, WebContents } from "electron"
import { IpcTransportReady } from "../shared/ipc-transport"
import { isRendererUrl } from "./windows/scheme"
import { receivesPluginPort } from "./windows/security"

export type IpcReadyObserver = (sender: WebContents) => void

export function acceptsIpcReadyEvent(event: {
  readonly sender: Pick<WebContents, "isDestroyed" | "mainFrame">
  readonly senderFrame: { readonly url?: string } | null
}) {
  if (event.sender.isDestroyed()) return false

  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false

  return isRendererUrl(event.senderFrame.url)
}

export function createIpcReadyRegistry() {
  const pending = new Map<WebContents, () => void>()
  let current: IpcReadyObserver | undefined

  const clear = (sender: WebContents) => {
    const cleanup = pending.get(sender)
    pending.delete(sender)
    cleanup?.()
  }

  const onReady = (event: Pick<IpcMainEvent, "sender" | "senderFrame">) => {
    if (!acceptsIpcReadyEvent(event)) return

    const sender = event.sender

    if (current) {
      current(sender)

      return
    }

    if (pending.has(sender)) return

    const drop = () => clear(sender)
    sender.once("did-navigate", drop)
    sender.once("destroyed", drop)
    pending.set(sender, () => {
      sender.off("did-navigate", drop)
      sender.off("destroyed", drop)
    })
  }

  const setObserver = (next: IpcReadyObserver) => {
    current = next
    const waiting = [...pending.keys()]
    waiting.forEach((sender) => {
      clear(sender)

      if (!sender.isDestroyed()) next(sender)
    })

    return () => {
      if (current === next) current = undefined
    }
  }

  return { onReady, setObserver }
}

const registry = createIpcReadyRegistry()

export function registerIpcReadyHandler(ipc: Pick<IpcMain, "on">) {
  ipc.on(IpcTransportReady, registry.onReady)
}

export function setIpcReadyObserver(next: IpcReadyObserver) {
  return registry.setObserver(next)
}

export type PortSender = Pick<WebContents, "isDestroyed" | "isLoading" | "getURL" | "mainFrame" | "on" | "once">

export type PortWindow<Sender extends PortSender = WebContents> = {
  isDestroyed(): boolean
  webContents: Sender
}

export function wireWindowPort<Sender extends PortSender>(
  win: PortWindow<Sender>,
  actions: {
    readonly prepare: (sender: Sender) => void
    readonly bind: (sender: Sender) => void
    readonly register: (sender: Sender, post: () => void) => void
    readonly unregister: (sender: Sender) => void
  },
) {
  let posted = false
  const contents = win.webContents

  const post = () => {
    if (posted || !receivesPluginPort(win)) return
    posted = true
    actions.bind(contents)
  }

  actions.register(contents, post)
  contents.once("destroyed", () => actions.unregister(contents))

  // A committed document replaces the bound one; its events wait for the port posted when it loads.
  contents.on("did-navigate", (_event, url) => {
    posted = false

    if (isRendererUrl(url)) actions.prepare(contents)
  })
  contents.on("did-finish-load", post)

  // The first window starts loading before the layers exist and may already be done.
  if (!contents.isLoading() && contents.getURL()) post()

  return post
}

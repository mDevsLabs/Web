export type PreloadPort = {
  close(): void
}

export function createPreloadIpcBridge<Port extends PreloadPort>(actions: {
  readonly deliver: (port: Port) => void
  readonly notifyReady: () => void
}) {
  let buffered: Port | undefined
  let ready = false

  const receivePort = (port: Port | undefined) => {
    if (!port) return

    if (ready) {
      actions.deliver(port)

      return
    }

    buffered?.close()
    buffered = port
  }

  const connect = () => {
    ready = true

    if (buffered) {
      const port = buffered
      buffered = undefined
      actions.deliver(port)

      return
    }

    actions.notifyReady()
  }

  const dispose = () => {
    buffered?.close()
    buffered = undefined
  }

  return { receivePort, connect, dispose }
}

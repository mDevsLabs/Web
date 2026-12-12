import { contextBridge, ipcRenderer, webUtils } from "electron"
import {
  DragCancelEvent,
  IpcTransportPort,
  IpcTransportReady,
  WindowSnapshotChannel,
  storageSnapshotNames,
  type WindowSnapshot,
} from "../shared/ipc-transport"
import { windowBootstrapFromArguments } from "../shared/window-bootstrap"
import { createPreloadIpcBridge } from "./ipc-bridge"

const bridge = createPreloadIpcBridge<MessagePort>({
  deliver: (port) => window.postMessage(IpcTransportPort, "*", [port]),
  notifyReady: () => ipcRenderer.send(IpcTransportReady),
})

ipcRenderer.on(IpcTransportPort, (event) => bridge.receivePort(event.ports[0]))

window.addEventListener("pagehide", bridge.dispose, { once: true })

ipcRenderer.on(DragCancelEvent, () => window.dispatchEvent(new Event(DragCancelEvent)))

const bootstrap = windowBootstrapFromArguments(process.argv)

// Asked before the page runs, so the stores the shell reads are hydrated on the first render.
const snapshot: Promise<WindowSnapshot> = ipcRenderer
  .invoke(WindowSnapshotChannel, storageSnapshotNames(bootstrap.id))
  .catch(() => ({ storage: {} }))

contextBridge.exposeInMainWorld("electron", {
  windowID: bootstrap.id,
  bootstrap,
  storageSnapshot: snapshot.then((snapshot) => snapshot.storage),
  plugins: snapshot.then((snapshot) => snapshot.plugins),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  connectIpc: bridge.connect,
})

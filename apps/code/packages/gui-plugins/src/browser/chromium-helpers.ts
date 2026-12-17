import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import type { WebContents } from "electron"
import type { Protocol } from "devtools-protocol"
import type { Embeds } from "@mdevs/mai-plugin/gui/main"
import { CodedError } from "./errors"
import type { PageEnd, PageLogWrite } from "./page-log"
import type { SharedTrace } from "./profiling-machine"
import type { BrowserNetwork } from "./network"
import type { TabActivity } from "./policy"
import { type RunStopReason } from "./dialog-machine"
import type { PageShortcut } from "./keys"
import type { PageMenuHost } from "./native-page-menu"
import type { PaneElement, PaneEvent, PromptView, RefusalNotice } from "./ipc"
import type { workspacePages } from "./workspace-pages"
import type { FileVerificationError } from "./file-verification"
import type { SitePermissions } from "./site-permissions"
import type { SystemMedia } from "./system-media"
import type { WorkspaceSource } from "./workspace-file"
import type { artifactPages } from "./artifact-preview"

export type Element = { backendID: number; frameID: string; sessionID?: string }

// A page can retain a removed node. Check in the same renderer call that reads or acts on the ref.
export function connectedFunction(fn: string) {
  return `function(...args) { if (!this.isConnected) throw new Error('browser.detached_ref'); return (${fn}\n).apply(this,args) }`
}

export function detachedRef() {
  return new CodedError(
    Browser.FailureCode.staleRef,
    "Element is no longer connected. Take a fresh snapshot and choose a current ref.",
  )
}

export const noVisibleArea =
  "Element has no visible screenshot area. Take a fresh snapshot and choose a visible element, or omit ref to capture the viewport."

/** State every page of the pane shares: the element ref allocator and the owner of the app-wide trace. */
export type Shared = { ref: () => string; trace?: SharedTrace }

// Captures and downloads belong to the tab, not whichever document it now shows; navigate replaces it anyway. A wait
// reads whichever document is current, often the one a click just navigated to.
export const retainedOperations: readonly Browser.Method[] = [
  "navigate",
  "wait",
  "files.list",
  "files.get",
  "trace.stop",
  "trace.analyze",
  "cpu.stop",
  "cpu.analyze",
  "heap.summary",
  "heap.query",
  "heap.object",
  "heap.compare",
]

// The user's commands that leave the document, which a page's beforeunload may hold back for "Leave site?".
export const leavable: readonly Browser.Method[] = ["navigate", "back", "forward", "reload"]

// Input the page receives while the element picker is on would pick an element instead.
export const pointerOperations: readonly Browser.Method[] = [
  "click",
  "hover",
  "drag",
  "fill",
  "fill_form",
  "select",
  "check",
  "scroll",
  "files.drop",
]

/** Virtual key codes of the named keys `press` accepts. */
export interface KeyCodes {
  readonly [key: string]: number
}

// Chromium DevTools' element picker colors, so the overlay matches the Elements panel.
export const inspectHighlight: Protocol.Overlay.HighlightConfig = {
  showInfo: true,
  showStyles: true,
  showAccessibilityInfo: true,
  colorFormat: "hex",
  contrastAlgorithm: "aa",
  contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
  eventTargetColor: { r: 255, g: 196, b: 196, a: 0.66 },
  // SAFETY: CDP's Overlay.HighlightConfig names these two fields; they are the protocol's, not ours to rename.
  /* oxlint-disable anti-slop/no-shape-in-symbol-names -- see SAFETY above */
  shapeColor: { r: 96, g: 82, b: 177, a: 0.8 },
  shapeMarginColor: { r: 96, g: 82, b: 127, a: 0.6 },
  /* oxlint-enable anti-slop/no-shape-in-symbol-names */
}

export const pickedHighlight = { ...inspectHighlight, showInfo: false, showStyles: false, showAccessibilityInfo: false }

// Chromium rejects mode "none" without a config. A rejected call leaves the picker armed, and the
// next hideHighlight would put its hover tool back.
export const inspectOff = { mode: "none", highlightConfig: inspectHighlight }

// Chromium's zoom presets, so a step lands where it would in the system browser.
export const zoomSteps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

export type PageDetail = Omit<Extract<PaneEvent, { type: "page" }>, "type" | "tabID">

/** The zoom a key press asks for: the system browser's zoom keys, with the platform's modifier already checked. */
export function zoomKey(input: Electron.Input) {
  if (input.key === "=" || input.key === "+" || input.code === "NumpadAdd") return "in"

  if (input.key === "-" || input.code === "NumpadSubtract") return "out"

  if (input.key === "0") return "reset"
}

/**
 * The address a cookie is removed by: its domain without the leading dot, its path, and its scheme. An IPv6 host
 * needs its brackets in a URL.
 */
export function cookieURL(cookie: Electron.Cookie) {
  const domain = (cookie.domain ?? "").replace(/^\./, "")
  const host = domain.includes(":") && !domain.startsWith("[") ? `[${domain}]` : domain

  return `${cookie.secure ? "https" : "http"}://${host}${cookie.path ?? "/"}`
}

/** The next preset in the direction, or 100%; the current factor at either end. */
export function zoomStep(current: number, direction: "in" | "out" | "reset") {
  if (direction === "reset") return 1

  if (direction === "in") return zoomSteps.find((step) => step > current + 0.001) ?? current

  return zoomSteps.findLast((step) => step < current - 0.001) ?? current
}

/** Ends a running command's wait when it is interrupted. */
export type Interrupted = ReturnType<typeof Promise.withResolvers<never>>

/** What a command that stopped, or never started, tells the agent. */
export function runStopError(reason: RunStopReason) {
  switch (reason) {
    case "dialog-open":
      return new Error(
        'A JavaScript dialog is open. Inspect it with browser.dialog({tabID,action:"get"}), then explicitly accept or dismiss it before continuing.',
      )
    case "dialog-interrupted":
      return new Error(
        'A JavaScript dialog opened while the action was running. Inspect it with browser.dialog({tabID,action:"get"}) and accept or dismiss it. Do not repeat the original action just to close the dialog.',
      )
    case "cancelled":
      return new Error(
        "Browser operation was cancelled. Inspect the tab before deciding to repeat an action; cancellation does not undo changes already made.",
      )
    case "closed":
      return new Error(
        "Browser tab was closed. Call browser.tabs.list({}) and choose an existing tabID; do not reuse the closed tab's refs.",
      )
  }
}

export interface CreateBrowserPageOptions {
  id: Browser.TabID
  partition: string
  network: BrowserNetwork | null
  publish: (error?: string) => void
  refused: (notice: RefusalNotice, token: string, site?: string) => void
  inspect?: (event: { active: boolean; element?: PaneElement }) => void
  detail?: (detail: PageDetail) => void
  zoomed?: () => void
  toolbar: boolean
  navigationDeadlineMs?: number
  shortcut?: (shortcut: PageShortcut) => void
  focused?: () => void
  hidden?: () => void
  fail: (end: PageEnd) => void
  log?: PageLogWrite
  popup: (
    options: Electron.BrowserWindowConstructorOptions,
    background: boolean,
    activity: TabActivity,
    refused: (url: string) => void,
  ) => WebContents
  activity: TabActivity
  userInput: () => void
  initialize?: boolean
  restore?: Browser.Tab
  popupOptions?: Electron.BrowserWindowConstructorOptions
  opened?: { readonly close: () => void; readonly refused: (url: string) => void }
  fileRoots?: () => ReadonlyArray<string>
  workspace?: ReturnType<typeof workspacePages>
  previewFailure?: (url: string) => typeof FileVerificationError.code | undefined
  artifacts?: ReturnType<typeof artifactPages>
  remote?: Extract<WorkspaceSource, { type: "remote" }>
  restrictPasskeys?: () => void
  passkeysRestricted?: () => boolean
  local: boolean
  signal: AbortSignal
  extensions?: () => ReadonlyArray<string>
  shared: Shared
  menu: PageMenuHost
  embeds: Embeds
  sites: SitePermissions
  serverPartition?: boolean
  waitForFilters?: (url: string, signal: AbortSignal) => Promise<void> | undefined
  prompt?: (view: PromptView | null) => void
  closeTab?: () => void
  focusPage?: () => void
  front?: () => boolean
  system: SystemMedia
  warn?: (message: string) => void
}

export function scaleRect(box: PaneElement["rect"], scale: number) {
  return { x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale }
}

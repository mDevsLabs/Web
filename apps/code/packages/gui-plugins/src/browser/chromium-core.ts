import { homedir } from "node:os"
import { documentRefs } from "./refs"
import { agentRendering } from "./agent-rendering"
import { extensionResource } from "./profile/extension-api/resource"
import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import electron, { type BrowserWindow } from "electron"
import type { Protocol } from "devtools-protocol"
import { captureCoordinator } from "./capture"
import { createCdp } from "./cdp"
import { attachChildren, releaseWorker } from "./child-targets"
import { CodedError, pageReports } from "./errors"
import { createBrowserFiles } from "./files"
import { guardFileChoosers } from "./file-choosers"
import { guardMediaRequests } from "./media-gate"
import { agentPasskeyRefusal, guardWebAuthn } from "./webauthn-gate"
import { cookieSite } from "./profile/sites"
import { createDiagnostics } from "./diagnostics"
import { loadIcon } from "./icon"
import { hardwareInput, pageLetter, pageReload, pageShortcut } from "./keys"
import {
  createDocumentState,
  documentGeneration,
  documentIcon,
  documentTab,
  isDocumentClosed,
  retryOnly,
  transitionDocument,
  type DocumentEvent,
} from "./page-machine"
import { initialPickerState, isPickerActive, type PickerEvent } from "./picker-machine"
import { createPageLog, processMemory, type PageEnd } from "./page-log"
import { createProfiling } from "./profiling"
import {
  createDialogGateState,
  selectOpenDialog,
  selectSuppressed,
  selectUserDialog,
  transitionDialogGate,
  type DialogGateEvent,
} from "./dialog-machine"
import {
  agentDriven,
  childActivity,
  activityOwner,
  recordPageInput,
  allowedDestination,
  destinationOrigin,
  downloadOwner,
  normalizeURL,
  type Policy,
} from "./policy"
import type { Viewport } from "./ipc"
import { createViewportWriter } from "./viewport-native"
import { createDeviceEmulation } from "./viewport-emulation"
import { navigationNotice } from "./refusal-notice"
import { noticeActions } from "./notice-actions"
import { clickDisposition, closesUnshown, windowOpening, type Press, type Unshown } from "./window-open"
import { artifactLinks } from "./artifact-links"
import { createPagePrompts, takeDialogs } from "./page-prompts"
import { previewScheme } from "./scheme"

import {
  Element,
  PageDetail,
  zoomKey,
  zoomStep,
  Interrupted,
  runStopError,
  type CreateBrowserPageOptions,
} from "./chromium-helpers"

export interface BrowserPageCoreHooks {
  embedShow: (visible: boolean) => void
  navigationNativeStart: (
    event: Electron.Event<Electron.WebContentsWillNavigateEventParams> & {
      url: string
      isMainFrame: boolean
      isSameDocument: boolean
    },
  ) => void
  execute: (
    action: Browser.Action,
    transfers: readonly Browser.File[],
    signal: AbortSignal,
    origin: "agent" | "user",
  ) => Promise<Browser.Result>
  dispatchPicker: (event: PickerEvent) => Promise<void>
}

export interface BrowserPageMutableState {
  artifactHost: string | undefined
  nativeMenu: boolean
  documentInput: boolean
  press: Press | undefined
  hovered: string
  agentPresses: number
  documentState: ReturnType<typeof createDocumentState>
  reported: PageDetail | undefined
  pickerState: typeof initialPickerState
  pickerTimer: ReturnType<typeof setTimeout> | undefined
  popupReport: Protocol.Page.WindowOpenEvent | undefined
  linkReport: Protocol.Page.FrameRequestedNavigationEvent | undefined
  dialogGate: ReturnType<typeof createDialogGateState>
  revision: number
  quiet: boolean
  startingBlank: boolean
  refocus: boolean
}

export function createBrowserPageCore(
  win: BrowserWindow,
  options: CreateBrowserPageOptions,
  constructing: DisposableStack,
  hooks: BrowserPageCoreHooks,
) {
  const st: BrowserPageMutableState = {
    artifactHost: undefined,
    nativeMenu: true,
    documentInput: false,
    press: undefined,
    hovered: "",
    agentPresses: 0,
    documentState: createDocumentState(options.restore),
    reported: undefined,
    pickerState: initialPickerState,
    pickerTimer: undefined,
    popupReport: undefined,
    linkReport: undefined,
    dialogGate: createDialogGateState(),
    revision: 0,
    quiet: false,
    startingBlank: false,
    refocus: false,
  }
  const policy: Policy = {
    home: homedir(),
    remote: options.remote?.prefix,
    artifacts: !!options.artifacts,
    get fileRoots() {
      return options.fileRoots?.() ?? []
    },
    get extensions() {
      return options.extensions?.() ?? []
    },
  }

  const initial = options.initialize === false ? undefined : normalizeURL(options.restore?.url || "about:blank", policy)
  // Until this constructor hands back a BrowserPage there is no tab which could dispose these resources.

  const view = new electron.WebContentsView({
    ...options.popupOptions,
    webPreferences: {
      partition: options.partition,
      nodeIntegration: false,
      // Deliver the profile's CSS receiver to child frames. It runs in the isolated sandbox, not the web world.
      nodeIntegrationInSubFrames: options.local === true,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: false,
      // Agent navigation, including in hidden tabs, must not take the user's keyboard focus.
      focusOnNavigation: false,
    },
  })

  const contents = view.webContents
  const pageLifetime = new AbortController()
  contents.once("destroyed", () => pageLifetime.abort())
  constructing.defer(() => pageLifetime.abort())
  constructing.defer(() => {
    if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
  })

  const rendering = agentRendering(pageLifetime.signal, (enabled) => contents.setBackgroundThrottling(enabled))
  const opening = agentDriven(options.activity) ? rendering.hold() : undefined
  constructing.defer(() => options.workspace?.dispose())
  constructing.defer(() => options.artifacts?.dispose())
  const preview = (url: string) => options.artifacts?.display(url) ?? options.workspace?.display(url)
  // Keep the fence across transient blank/error documents. Page JS cannot clear it by navigating itself.
  const displayURL = (url: string) => preview(url) ?? (/^(?:oc-preview|file):/i.test(url) ? "about:blank" : url)
  const detachNetwork = options.network?.attach(contents)

  if (detachNetwork) constructing.defer(detachNetwork)
  // Tab focus and browser chrome commands also reclaim the tab for the person. Neither is input to this document.
  // The person's latest st.press of a button that opens links, or Enter, until a request for a tab uses it or other input
  // follows. It stands for a link Chromium routes to a new tab by its click, which has no gesture report
  // (window-open.ts).
  // The link under the pointer, as Chromium reports it.
  contents.on("update-target-url", (_event, url) => {
    st.hovered = url
  })
  // Presses the agent sent through the debugger that the page has not st.reported yet.
  contents.on("before-mouse-event", (_event, mouse) => {
    if (mouse.type !== "mouseDown") return
    // Whoever presses now, the st.press before opens nothing more.
    st.press = undefined

    // Unlike keyboard events, Electron 44 does not expose the Blink modifiers on mouse events, so a st.press carries no
    // debugger provenance. Each st.press the agent sent is counted out here, even one st.reported after its command ended;
    // any other st.press while the agent acts stays the agent's. A st.press during the agent's `wait`, which sends no
    // input and is not counted as acting, is the person's.
    if (st.agentPresses > 0) return void st.agentPresses--

    if (activity.agentRuns > 0) return
    st.documentInput = true

    if (mouse.button === "left" || mouse.button === "middle")
      st.press = { type: "mouse", button: mouse.button, at: performance.now() }
    st.nativeMenu = true
    recordPageInput(activity, "user")
    options.userInput()
    void choosers.update().catch(() => undefined)
  })

  // A cropped page can own focus in its child window. Only that child may raise the host.
  function focusHost() {
    if (win.isDestroyed()) return
    const focused = electron.BaseWindow.getFocusedWindow()

    if (focused?.getParentWindow() === win && focused.contentView.children.includes(view)) win.focus()

    if (win.isFocused()) win.webContents.focus()
  }

  contents.on("before-input-event", (event, input) => {
    const hardware = hardwareInput(input)
    contents.setIgnoreMenuShortcuts(!hardware)

    if (!hardware || input.type !== "keyDown") return

    st.documentInput = true
    // Chromium opens a link for Enter as for a click with the same modifiers; any other key opens none.
    st.press =
      input.key === "Enter"
        ? {
            type: "key",
            disposition: clickDisposition({ ...input, middle: false }, process.platform === "darwin"),
            at: performance.now(),
          }
        : undefined
    st.nativeMenu = true
    recordPageInput(activity, "user")
    options.userInput()
    void choosers.update().catch(() => undefined)

    if (pageReload(input, process.platform === "darwin")) {
      event.preventDefault()
      void options.menu.navigate("reload").catch((error: Error) => {
        if (!pageReports(error)) publish(error.message)
      })

      return
    }

    if (input.key === "Escape" && isPickerActive(st.pickerState)) {
      event.preventDefault()
      void hooks.dispatchPicker({ type: "escape.pressed" })

      return
    }

    const shortcut = pageShortcut(input, process.platform === "darwin", options.toolbar)

    if (shortcut) {
      event.preventDefault()

      options.shortcut?.(shortcut)

      return
    }

    if (input.alt || !(process.platform === "darwin" ? input.meta : input.control)) return

    // The same chord as Chromium DevTools' element picker.
    if (input.shift && pageLetter(input) === "c") {
      event.preventDefault()
      void hooks.dispatchPicker({ type: "inspect.toggled" })

      return
    }

    const direction = zoomKey(input)

    if (!direction) return
    event.preventDefault()
    zoom(direction)
  })
  // Ctrl or Cmd with the mouse wheel; Electron leaves applying it to the app.
  contents.on("zoom-changed", (_event, direction) => zoom(direction))

  const zoom = (direction: "in" | "out" | "reset") => {
    const current = contents.getZoomFactor()
    const next = zoomStep(current, direction)

    if (next === current) return
    contents.setZoomFactor(next)
    detail()
    options.zoomed?.()
  }

  const closed = () => isDocumentClosed(st.documentState)

  const withFrames = captureCoordinator(
    () => contents.beginFrameSubscription(true, () => {}),
    () => {
      if (!contents.isDestroyed()) contents.endFrameSubscription()
    },
  )

  const cdp = createCdp(contents)

  const sessions = new Map<string, string>()
  const device = createDeviceEmulation(cdp, sessions)
  const metrics = createViewportWriter(device.apply, report, closed)

  function report() {
    if (closed()) return
    // Chromium's factor for the outermost presets can land a rounding error outside them.
    const zoom = Math.min(5, Math.max(0.25, contents.getZoomFactor()))
    const icon = documentIcon(st.documentState)
    const retry = retryOnly(st.documentState)
    const { viewport, viewportNotice } = metrics.applied()

    if (
      st.reported?.zoom === zoom &&
      st.reported.icon === icon &&
      !!st.reported.retryOnly === retry &&
      st.reported.viewport === viewport &&
      st.reported.viewportNotice === viewportNotice
    )
      return
    st.reported = {
      zoom,
      viewport,
      ...(icon && { icon }),
      ...(retry && { retryOnly: true }),
      ...(viewportNotice && { viewportNotice }),
    }
    options.detail?.(st.reported)
  }

  async function setViewport(viewport: Viewport) {
    if (closed() || contents.isDestroyed()) throw new Error("browser.pane.unavailable")
    const zoom = contents.getZoomFactor()
    await metrics.set(viewport, view.getBounds(), zoom)

    if (closed() || contents.isDestroyed()) throw new Error("browser.pane.unavailable")

    if (viewport.mode === "fixed" && zoom !== 1) throw new Error("viewport.zoomPrompt")
  }

  const resize = () => {
    const viewport = metrics.requested()

    if (viewport.mode === "fixed") void setViewport(viewport).catch(() => undefined)
  }

  const detail = () => {
    if (closed()) return
    // Navigation and another tab of the same origin can both change this page's zoom.
    const viewport = metrics.requested()

    if (viewport.mode === "fixed" && contents.getZoomFactor() !== 1) resize()
    void metrics.settled().then(report)
  }

  view.on("bounds-changed", resize)
  cdp.on("Page.frameResized", () => {
    if (!closed() && contents.getZoomFactor() !== st.reported?.zoom) detail()
  })
  const documents = new Map<string, string>()
  const sourceURLs = () => [...new Set([state().url, ...documents.values()])].sort()
  const files = createBrowserFiles(sourceURLs)
  constructing.defer(() => void files.dispose().catch(() => undefined))

  const diagnostics = createDiagnostics(cdp, displayURL, (id, sessionID) =>
    Array.from(contexts.values()).some((context) => context.id === id && context.sessionID === sessionID),
  )

  const profiling = createProfiling(contents, cdp, files, sourceURLs, options.shared)
  const refs = documentRefs()
  // Elements the user picked. Their refs outlive later snapshots, so a comment keeps pointing at
  // the element until the document changes.
  const picked = new Map<string, Element>()
  const parents = new Map<string, string>()
  const contexts = new Map<string, { id: number; sessionID?: string }>()
  // Frames that show an extension's document, which no agent frameID may reach: an extension's out-of-process frame by
  // the session it attached with (a web frame's own session may detach after its replacement attached), and a frame
  // whose document has an extension's origin.
  const extensionTargets = new Map<string, string>()
  const extensionContexts = new Set<string>()
  const extensionFrames = () => new Set([...extensionTargets.values(), ...extensionContexts])

  const attachFrames = (sessionID?: string) => attachChildren(cdp, sessionID)

  const activity = options.activity

  const notices = noticeActions(
    (notice, token) => options.refused(notice, token, destinationOrigin(contents.getURL())),
    {
      tab: options.menu.open,
      app: (url) => electron.shell.openExternal(url),
      copy: (url) => electron.clipboard.writeText(url),
    },
  )

  constructing.defer(notices.clear)
  const registerArtifactLinks = artifactLinks(
    cdp,
    () => st.artifactHost,
    (target) => notices.show({ reason: "popup", target, action: "tab" }),
  )
  const refused = (url: string) =>
    notices.show(navigationNotice(url, policy, activityOwner(activity), st.documentInput))

  // Whether this tab ends with a first navigation that left it nothing to show (window-open.ts).
  const leaves = (outcome: Unshown) =>
    closesUnshown(
      { opened: !!options.opened, committed: documentGeneration(st.documentState) > 0, owner: activityOwner(activity) },
      outcome,
    )

  cdp.on("Page.windowOpen", (event) => {
    st.popupReport = event
  })
  // Chromium's report that a clicked link's navigation goes to a new tab or window, sent just before that request.
  cdp.on("Page.frameRequestedNavigation", (event) => {
    if (event.reason === "anchorClick" && (event.disposition === "newTab" || event.disposition === "newWindow"))
      st.linkReport = event
  })
  // Running commands by run id: the controller that stops their remaining steps, and the wait an interruption ends.
  const runs = new Map<number, { controller: AbortController; interrupted: Interrupted; origin: "user" | "agent" }>()

  const choosers = guardFileChoosers(cdp, activity, (message) => {
    for (const run of runs.values()) {
      if (run.origin !== "agent") continue
      run.interrupted.reject(new Error(message))
      run.controller.abort()
    }
  })

  // Set the nested auto-attach policy before the new renderer can create its own children.
  const prepareFrame = async (sessionID: string) => {
    try {
      await Promise.all([
        attachFrames(sessionID),
        choosers.attach(sessionID),
        media.attach(sessionID),
        passkeys.attach(sessionID),
      ])
      await cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionID)
    } catch {
      // A detached target needs no resumption. A live one must not run unguarded or remain invisibly paused.
      if (!closed() && (extensionTargets.has(sessionID) || Array.from(sessions.values()).includes(sessionID)))
        end({ cause: "frame-unprepared" })
    }
  }

  cdp.on("Page.frameNavigated", ({ frame }) => {
    documents.set(frame.id, displayURL(frame.url))
    st.revision++
  })
  cdp.on("Page.frameDetached", ({ frameId, reason }) => {
    documents.delete(frameId)
    st.revision++

    // A swap moves the frame to another process, where it may now show an extension's document; keep what is known.
    if (reason === "remove") extensionContexts.delete(frameId)
  })

  const state = (display = false) =>
    documentTab(
      st.documentState,
      {
        id: options.id,
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward(),
      },
      display,
    )

  // The desktop log's account of this page ending or stalling: its origin, never its address or title.
  const journal = createPageLog({
    tab: options.id,
    write: options.log ?? (() => undefined),
    page: () => {
      const tab = documentTab(st.documentState, { id: options.id, canGoBack: false, canGoForward: false })

      return { address: tab.url, agentDriven: agentDriven(activity), loading: tab.loading }
    },
    memory: () =>
      contents.isDestroyed() ? undefined : processMemory(electron.app.getAppMetrics(), contents.getOSProcessId()),
  })

  // Every signal that stops the page comes through here: the log hears each one, the pane the first.
  const end = (cause: PageEnd) => {
    // A page the pane closed did not end. One that ended may still hear its process's own account.
    if (closed() && !journal.ended()) return
    const account = journal.end(cause)

    // The debugger also leaves a process that is gone, and may say so before Electron says why. Nothing runs in the
    // page then, so the pane waits with the log, for the same bounded moment, and hears the process's own account.
    if (cause.cause === "debugger-detached" && !contents.isDestroyed() && contents.isCrashed())
      return void account.then((recorded) => {
        if (!closed()) options.fail(recorded)
      })

    if (!closed()) options.fail(cause)
  }

  // Every state report goes through here, so a page that was disposed publishes nothing.
  // While a user's close asks the page's beforeunload on a blank load, the tab reports nothing: the blank page is not
  // where it is, and a close or a window that goes meanwhile keeps its real address for restore.

  const publish = (error?: string) => {
    if (!closed() && !st.quiet) options.publish(error)
  }

  const dispatch = (event: DocumentEvent) => {
    if (st.startingBlank && event.type !== "disposed") return
    const next = transitionDocument(st.documentState, event)
    st.documentState = next.state
    next.effects.forEach((effect) => {
      switch (effect.type) {
        case "reset-document":
          documents.clear()
          refs.clear()
          picked.clear()
          void hooks.dispatchPicker({ type: "document.changed" })
          break
        case "clear-diagnostics":
          diagnostics.clear()
          break
        case "show":
          // The renderer's layout requests may lag behind navigation; the page decides
          // whether there is a document worth exposing over the themed background.
          hooks.embedShow(effect.visible)
          break
        case "publish":
          publish()
          break
        case "detail":
          detail()
          break
        case "load-icon":
          // Never rejects: an icon that does not load is none.
          // Main's icon fetch is outside the page's network policy. Never proxy an artifact's candidates for it.
          void loadIcon(effect.favicons, st.artifactHost ? null : options.network).then((icon) =>
            dispatch({ type: "icon.loaded", attempt: effect.attempt, icon }),
          )
      }
    })
  }

  const dispatchDialog = (event: DialogGateEvent) => {
    const next = transitionDialogGate(st.dialogGate, event)
    st.dialogGate = next.state
    next.effects.forEach((effect) => {
      if (effect.type === "publish") {
        prompts.publish()

        return publish()
      }

      if (effect.type === "dismiss")
        return void cdp.send("Page.handleJavaScriptDialog", { accept: false }).catch(() => undefined)
      const run = runs.get(effect.runID)

      if (!run) return
      runs.delete(effect.runID)

      if (effect.abort) run.controller.abort()
      run.interrupted.reject(runStopError(effect.reason))
    })

    return next
  }

  // The user's answer to a page dialog, unless the agent answers it first.
  const answerDialog = async (rev: number, accept: boolean, text: string, stop: boolean) => {
    if (dispatchDialog({ type: "dialog.answering", revision: rev, by: "user" }).answer !== "accepted") return

    if (stop) dispatchDialog({ type: "dialog.suppressed" })
    await cdp.send("Page.handleJavaScriptDialog", { accept, promptText: text }).then(
      () => void dispatchDialog({ type: "dialog.handled", revision: rev, at: Date.now() }),
      () => void dispatchDialog({ type: "dialog.answer-failed", revision: rev }),
    )
  }

  // Page dialogs, permission requests, sign-ins and "Leave site?" wait for the user in the pane; see page-prompts.ts.
  const dialogs = takeDialogs(contents, {
    suppressed: () => selectSuppressed(st.dialogGate),
    opened: () => !!selectOpenDialog(st.dialogGate),
    // The dialog shows at once; its frame's origin names it once Electron reports it.
    framed: () => prompts.publish(),
    warn: (message) => options.warn?.(message),
  })

  // Set while a prompt hides the page's view and the page should get the keyboard back once the view shows.

  const prompts = createPagePrompts({
    contents,
    scope: options.serverPartition ? { kind: "server", partition: options.partition } : { kind: "profile" },
    sites: options.sites,
    // Sticky: site permissions, clipboard writes and where a prompt puts focus.
    agentDriven: () => agentDriven(activity),
    top: () => state().url,
    dialog: () => selectUserDialog(st.dialogGate),
    dialogFrame: () => dialogs.frame(),
    answerDialog: (rev, answer) => answerDialog(rev, answer.accept, answer.text, answer.stop),
    redo: (action) =>
      hooks.execute(action, [], new AbortController().signal, "user").then(
        () => undefined,
        () => undefined,
      ),
    close: () => options.closeTab?.(),
    // A page that held the keyboard before a prompt gets it back once its view shows again: a dialog's still hides the
    // view until the page draws, and a hidden view cannot take focus.
    focusPage: () => {
      st.refocus = !view.getVisible()

      if (!st.refocus) options.focusPage?.()
    },
    front: () => !!options.front?.(),
    returning: () => st.refocus,
    system: options.system,
    quiet: (value) => {
      st.quiet = value

      if (!value) publish()
    },
    report: (view) => {
      if (!closed()) options.prompt?.(view)
    },
  })

  // A page's getUserMedia waits for the pane before Blink opens a device, so macOS asks only after the user's Allow.
  const media = guardMediaRequests(cdp, (ask) => prompts.gate(ask))
  // A site's passkey or security-key request fails where nothing here could answer it: always on macOS and Linux, and on
  // Windows, whose own dialog would answer, in tabs the agent drives or could script. Once per page, the notice says
  // why and a running agent command stops with the reason.
  const native = process.platform === "win32"
  const passkeyPage = { noticed: false, interrupted: false }

  const passkeys = guardWebAuthn(cdp, {
    native,
    refused: (asker) => {
      // Another site's frame does not speak for the page: its request is refused without a word.
      if (!asker.mainFrame && (!asker.origin || asker.origin !== contents.mainFrame.origin)) return
      const address = URL.parse(displayURL(contents.getURL()))

      // Any agent command in flight stops, a `wait` included, which `agentRuns` leaves out.
      if (!passkeyPage.interrupted && Array.from(runs.values()).some((run) => run.origin === "agent")) {
        passkeyPage.interrupted = true
        prompts.interruptAgent(new CodedError(Browser.FailureCode.signInRequired, agentPasskeyRefusal(address?.host)))
      }

      if (passkeyPage.noticed) return
      passkeyPage.noticed = true
      const site = address?.hostname ? cookieSite(address.hostname) : undefined
      // On Windows only an enforced tab refuses, and a new tab of the person's would reach the system's dialog.
      const reason = native
        ? "browser.passkey.off"
        : agentDriven(activity)
          ? "browser.passkey.agent"
          : "browser.passkey"
      notices.show(site && site.length <= 255 ? { reason, site } : { reason })
    },
  })

  // A page that can never reach the system's dialog, or one the agent drove or could script, refuses in the browser
  // process before its first document loads. On Windows a failure to do so, whenever it happens, leaves it with the
  // system's dialog, so the tab fails.
  const restrictPasskeys = () => {
    if (native) options.restrictPasskeys?.()

    const enforcing = passkeys.enforce()

    if (native) void enforcing.catch(() => end({ cause: "passkeys-unrestricted" }))

    return enforcing
  }

  if (!native || agentDriven(options.activity) || options.passkeysRestricted?.())
    void restrictPasskeys().catch(() => undefined)

  constructing.defer(() => prompts.dispose())
  constructing.defer(() => dialogs.dispose())

  // Chromium uses the document URL as the title of untitled files; don't persist its internal origin as a title.
  const pageTitle = (address = state().url) => {
    const title = contents.getTitle()

    if (st.documentState.status !== "closed" && st.documentState.retry && (!title || title === "about:blank"))
      return st.documentState.title || st.documentState.retry

    return /^oc-preview:/i.test(title) ? address : title
  }

  contents.on("did-start-loading", () => dispatch({ type: "loading.started" }))
  contents.on("did-stop-loading", () => {
    dispatch({ type: "loading.stopped", title: pageTitle() })
    detail()

    // A page that ends before the pane's next sample still has its memory as it was once loaded.
    if (!closed()) journal.sample(processMemory(electron.app.getAppMetrics(), contents.getOSProcessId()))
  })
  contents.on("did-start-navigation", (event) => {
    // A load no frame started (the address bar, a link from the conversation, history) may redirect before it commits.
    // Input in the page it leaves is not input in the page that redirects.
    if (event.isMainFrame && !event.isSameDocument && !event.initiator) st.documentInput = false

    if (event.isMainFrame && !event.isSameDocument) journal.navigationStarted()
    hooks.navigationNativeStart(event)
    dispatch({
      type: "navigation.started",
      url: displayURL(event.url),
      isMainFrame: event.isMainFrame,
      isSameDocument: event.isSameDocument,
    })
  })
  // The status line's reason phrase is the site's own text: only the number is kept.
  contents.on("did-navigate", (_event, url, status) =>
    dispatch({ type: "navigation.committed", url: displayURL(url), status, title: pageTitle(displayURL(url)) }),
  )
  contents.on("did-navigate", () => {
    st.documentInput = false
    const url = contents.getURL()

    if (options.artifacts?.display(url)) st.artifactHost = new URL(url).host
    notices.clear()
    passkeyPage.noticed = false
    passkeyPage.interrupted = false
    st.popupReport = undefined
    st.linkReport = undefined
    st.press = undefined

    rendering.committed()
  })
  contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    // ERR_ABORTED is a load that was stopped, replaced or became a download, not one that failed.
    if (isMainFrame && code !== -3 && !closed()) journal.loadFailed(code, description, displayURL(url))
    dispatch({
      type: "navigation.failed",
      code,
      description:
        options.previewFailure?.(url) ?? (options.artifacts?.display(url) ? "browser.artifact.missing" : description),
      url,
      preview: preview(url),
      isMainFrame,
    })
  })
  contents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (!isMainFrame) return
    st.documentInput = false
    const report = (address: string) =>
      dispatch({ type: "navigation.in-page", url: address, title: pageTitle(address), isMainFrame })

    if (!/^(?:oc-preview|file):/i.test(url)) return report(url)
    const file = preview(url)

    if (!file) return
    // History API routes never pass the protocol handler. Keep the last validated address for virtual routes.
    const exists = file.startsWith("artifact:")
      ? options.artifacts?.exists(file)
      : options.workspace?.exists(url, options.signal)

    void Promise.resolve(exists)
      .catch(() => false)
      .then((target) => {
        if (target && !closed() && !contents.isDestroyed() && contents.getURL() === url) report(file)
      })
  })
  contents.on("dom-ready", () => dispatch({ type: "document.ready" }))
  contents.on("page-title-updated", () => dispatch({ type: "title.updated", title: pageTitle() }))
  contents.on("page-favicon-updated", (_event, favicons) => dispatch({ type: "icon.updated", favicons }))
  contents.on("focus", () => {
    if (!closed()) options.focused?.()
  })
  contents.on("render-process-gone", (_event, details) =>
    end({ cause: "renderer-gone", reason: details.reason, exitCode: details.exitCode }),
  )
  contents.debugger.on("detach", (_event, reason) => end({ cause: "debugger-detached", reason }))
  // The debugger's own report of a crash carries no reason; it is logged only when the process's report did not come first.
  cdp.on("Inspector.targetCrashed", (_event, sessionID) => {
    if (!sessionID && !closed()) void journal.end({ cause: "target-crashed" })
  })
  contents.on("unresponsive", () => {
    if (!closed()) journal.unresponsive()
  })
  contents.on("responsive", () => {
    if (!closed()) journal.responsive()
  })
  contents.on("content-bounds-updated", (event) => event.preventDefault())

  // Sub-frames keep Chromium's own rules so blob:/data: viewers and sandboxed previews still load,
  // except file: documents, which must stay inside the allowed roots at every depth.
  const resource = (url: string, origin: string) =>
    extensionResource(url, origin, (id) => contents.session.extensions.getExtension(id))

  const guard = (event: Electron.Event<Electron.WebContentsWillNavigateEventParams>) => {
    if (st.artifactHost && !event.url.startsWith(`oc-preview://${st.artifactHost}/`)) {
      event.preventDefault()

      if (event.isMainFrame && destinationOrigin(event.url))
        notices.show({
          reason: "popup",
          target: event.url.slice(0, 16384),
          action: event.url.length <= 16384 ? "tab" : undefined,
        })

      return
    }

    if (URL.parse(event.url)?.protocol === "chrome-extension:" && !resource(event.url, event.initiator?.origin ?? "")) {
      event.preventDefault()

      return refused(event.url)
    }

    if (event.url === "about:blank") return

    const local = /^file:/i.test(event.url) || event.url.toLowerCase().startsWith(`${previewScheme}:`)

    if (local && preview(event.url)) return

    if (
      !local &&
      (allowedDestination(event.url, policy) ||
        (!event.isMainFrame && /^(?:blob:|data:|about:srcdoc$)/i.test(event.url)))
    )
      return
    event.preventDefault()
    // The same reason a typed address gets, so a blocked link and a blocked address read alike.
    const notice = navigationNotice(event.url, policy, activityOwner(activity), st.documentInput)

    // Another app's link that a new tab was opened for is offered in the tab the person opened it from, as a click on
    // that link is, and the empty tab goes.
    if (event.isMainFrame && leaves(notice.reason === "external" ? "app" : "refused")) {
      options.opened?.refused(event.url)

      return options.opened?.close()
    }

    notices.show(notice)
  }

  contents.on("will-frame-navigate", guard)
  contents.on("will-redirect", guard)
  // A middle-click, Ctrl+click (Cmd on macOS) or Shift+click on a link, a `target="_blank"` link and `window.open` all
  // arrive here. A link opened with Cmd or Ctrl or the middle button stays behind the current tab, as in Chrome.
  contents.setWindowOpenHandler(({ url, disposition, postBody, referrer }) => {
    const opening = windowOpening({
      artifact: !!st.artifactHost,
      openable: url === "about:blank" || !!destinationOrigin(url) || resource(url, referrer.url) || !!preview(url),
      url,
      disposition,
      report: st.popupReport,
      link: st.linkReport,
      hovered: st.hovered,
      owner: activityOwner(activity),
      press: st.press,
      at: performance.now(),
    })

    // Each report stands for one request, and a st.press for at most one tab, as Chromium's activation is used up by the
    // tab it opens.
    st.popupReport = undefined
    st.linkReport = undefined
    st.press = undefined

    if (opening.type === "ask") {
      if (!postBody && destinationOrigin(url) && url.length <= 16384)
        notices.show({ reason: "popup", target: url, action: "tab" })

      return { action: "deny" }
    }

    if (opening.type === "refuse") {
      refused(url)

      return { action: "deny" }
    }

    if (opening.type === "block") {
      const target = displayURL(url)
      const replay = !postBody && target.length <= 16384 && (!!destinationOrigin(target) || !!preview(url))
      notices.show(
        replay ? { reason: "popup", target, action: "tab" } : { reason: "popup", target: target.slice(0, 16384) },
      )

      return { action: "deny" }
    }

    const workspace = options.workspace?.display(url)

    if (workspace && !postBody) {
      void options.menu.open(workspace, opening.background).catch(() => publish("browser.menu.failed"))

      return { action: "deny" }
    }

    return {
      action: "allow",
      outlivesOpener: true,
      overrideBrowserWindowOptions: {
        webPreferences: {
          nodeIntegration: false,
          nodeIntegrationInSubFrames: options.local === true,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          webviewTag: false,
          devTools: false,
          // Electron applies these preferences before the popup is adopted by our view.
          focusOnNavigation: false,
          partition: options.partition,
        },
      },
      createWindow: (popupOptions) => options.popup(popupOptions, opening.background, childActivity(activity), refused),
    }
  })

  // Called from the session's one download listener (`guardSession`) for a download this page started. One the user
  // started is left to the system's save flow, so it goes where they save it and the agent never reads it.
  const download = (item: Electron.DownloadItem) => {
    const owner = downloadOwner({
      ...activity,
      page: [contents.mainFrame.url, contents.mainFrame.origin],
      chain: item.getURLChain(),
    })

    if (owner === "user") {
      if (!leaves("download")) return

      // A new tab whose first navigation became a download has nothing to show. It closes once the download has its
      // place: while the person is still choosing in the save dialog, the item has no save path.
      const placed = () => {
        if (!leaves(item.getSavePath() || item.getState() !== "progressing" ? "download" : "download.choosing")) return
        item.off("updated", placed)
        item.off("done", placed)
        options.opened?.close()
      }

      item.on("updated", placed)
      item.on("done", placed)

      return
    }

    if (owner === "block") return item.cancel()

    try {
      const file = files.add(item.getFilename(), item.getMimeType() || "application/octet-stream", [
        ...sourceURLs(),
        ...item.getURLChain(),
      ])

      item.setSavePath(file.path)
      item.on("updated", () => {
        file.bytes = item.getReceivedBytes()

        if (file.bytes > Browser.MAX_FILE_BYTES) item.cancel()
      })
      item.once("done", (_event, status) => {
        file.bytes = item.getReceivedBytes()
        file.state = status === "completed" ? "completed" : "failed"
      })
    } catch {
      item.cancel()
      publish("download_failed")
    }
  }

  cdp.on("Runtime.executionContextCreated", ({ context }, sessionID) => {
    // SAFETY: CDP documents a page execution context's auxData as `{ frameId, isDefault, type }`.
    const aux = context.auxData as { frameId?: string; isDefault?: boolean } | undefined

    if (!aux?.frameId || !aux.isDefault) return

    // A frame that becomes an extension's document, as about:blank opened by one does, is no target for the agent.
    if (Browser.extensionOrigin(context.origin)) {
      contexts.delete(aux.frameId)
      extensionContexts.add(aux.frameId)
      const own = sessions.get(aux.frameId)

      // An out-of-process web frame that turned into one in place leaves the frame list and stops reporting its console
      // and network. It stays refused until the page removes it, even if it shows a web page again.
      if (own) {
        sessions.delete(aux.frameId)
        parents.delete(aux.frameId)
        void cdp.send("Target.detachFromTarget", { sessionId: own }).catch(() => undefined)
      }

      return
    }

    contexts.set(aux.frameId, { id: context.id, sessionID })
    extensionContexts.delete(aux.frameId)
  })
  cdp.on("Runtime.executionContextDestroyed", ({ executionContextId }, sessionID) => {
    contexts.forEach((context, key) => {
      if (context.id === executionContextId && context.sessionID === sessionID) contexts.delete(key)
    })
  })
  cdp.on("Runtime.executionContextsCleared", (_event, sessionID) => {
    contexts.forEach((context, key) => {
      if (context.sessionID === sessionID) contexts.delete(key)
    })
  })
  cdp.on("Target.attachedToTarget", ({ sessionId, targetInfo }, parentSessionID) => {
    // Paused at start by the auto-attach above; it must run, as it did before the tab guarded its children.
    if (targetInfo.type === "worker") return void releaseWorker(cdp, sessionId)

    if (targetInfo.type !== "iframe") return

    // An extension's frame, such as an autofill overlay, stays out of `sessions`: no frame list, snapshot, picker or
    // diagnostics reaches it. Site isolation gives it a process, and so a target, of its own. The context its first
    // document had in the embedding page's process is dropped, so its frameID cannot reach that page instead.
    if (
      Browser.extensionOrigin(targetInfo.url) ||
      (parentSessionID && extensionTargets.has(parentSessionID)) ||
      (targetInfo.parentFrameId && extensionContexts.has(targetInfo.parentFrameId))
    ) {
      extensionTargets.set(sessionId, targetInfo.targetId)
      contexts.delete(targetInfo.targetId)
      // Descendant iframe targets are excluded even if their own document is a web page. Do not enable diagnostics.
      void prepareFrame(sessionId)

      return
    }

    const parentID = targetInfo.parentFrameId ?? Array.from(sessions).find(([, id]) => id === parentSessionID)?.[0]

    if (parentID) parents.set(targetInfo.targetId, parentID)
    sessions.set(targetInfo.targetId, sessionId)
    // An isolated frame has its own renderer and needs its own UA and touch overrides.
    void Promise.all([
      device.frame(sessionId),
      diagnostics.enable(sessionId),
      cdp.send("Page.enable", {}, sessionId),
      prepareFrame(sessionId),
    ]).catch(() => undefined)
    void hooks.dispatchPicker({ type: "frame.attached", sessionID: sessionId })
  })
  // Each out-of-process frame runs its own picker; the frame under the pointer reports the click.
  cdp.on(
    "Overlay.inspectNodeRequested",
    ({ backendNodeId }, sessionID) =>
      void hooks.dispatchPicker({ type: "node.picked", backendID: backendNodeId, sessionID }),
  )
  cdp.on("Target.detachedFromTarget", ({ sessionId }) => {
    choosers.detach(sessionId)
    // Only the session that showed the extension's document clears it: the frame keeps its target ID across a swap, and
    // the web session it replaced may detach after the extension's attached.
    extensionTargets.delete(sessionId)
    sessions.forEach((id, frameID) => {
      if (id === sessionId) {
        sessions.delete(frameID)
        parents.delete(frameID)
      }
    })
  })
  cdp.on("Page.javascriptDialogOpening", (event) =>
    dispatchDialog({
      type: "dialog.opened",
      url: displayURL(event.url),
      dialogType: event.type,
      message: event.message.slice(0, Browser.MAX_TEXT),
      defaultPrompt: event.defaultPrompt ?? "",
      at: Date.now(),
    }),
  )
  cdp.on("Page.javascriptDialogClosed", () => {
    dialogs.closed()
    dispatchDialog({ type: "dialog.closed", at: Date.now() })
  })
  contents.on("did-navigate", () => dispatchDialog({ type: "document.committed" }))
  // Hidden tabs keep a desktop-sized viewport until the renderer lays the embed out.
  view.setBounds({ x: 0, y: 0, width: 1000, height: 700 })

  return {
    win,
    options,
    st,
    policy,
    initial,
    view,
    contents,
    pageLifetime,
    rendering,
    opening,
    preview,
    displayURL,
    detachNetwork,
    focusHost,
    zoom,
    closed,
    withFrames,
    cdp,
    sessions,
    device,
    metrics,
    report,
    setViewport,
    resize,
    detail,
    documents,
    sourceURLs,
    files,
    diagnostics,
    profiling,
    refs,
    picked,
    parents,
    contexts,
    extensionTargets,
    extensionContexts,
    extensionFrames,
    attachFrames,
    activity,
    notices,
    registerArtifactLinks,
    refused,
    leaves,
    runs,
    choosers,
    prepareFrame,
    state,
    journal,
    end,
    publish,
    dispatch,
    dispatchDialog,
    answerDialog,
    dialogs,
    prompts,
    media,
    passkeys,
    restrictPasskeys,
    pageTitle,
    resource,
    guard,
    download,
  }
}

export type BrowserPageCore = ReturnType<typeof createBrowserPageCore>

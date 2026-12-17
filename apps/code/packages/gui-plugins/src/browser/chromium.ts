import {
  Shared,
  leavable,
  pointerOperations,
  PageDetail,
  cookieURL,
  runStopError,
  type CreateBrowserPageOptions,
} from "./chromium-helpers"
import electron, { type BrowserWindow } from "electron"
import type { Browser } from "@mdevs/mai-plugin-browser/rpc"
import { needsWakeFrame } from "./agent-rendering"
import { abortError, waitFor } from "./cdp"
import { afterRefusal } from "./webauthn-gate"
import { processMemory } from "./page-log"
import { selectOpenDialog } from "./dialog-machine"
import { agentRefusal, childActivity, destinationOrigin, recordPageInput } from "./policy"
import { navigationNotice } from "./refusal-notice"
import { retryOnly } from "./page-machine"

import { createBrowserPageCore } from "./chromium-core"
import { createBrowserDomOps } from "./chromium-dom"
import { createBrowserPickerOps } from "./chromium-picker"
import { createBrowserNavOps } from "./chromium-nav"
import { createBrowserCommandOps } from "./chromium-commands"

export type { Shared, PageDetail }

export type BrowserPage = ReturnType<typeof createBrowserPage>

export function createBrowserPage(win: BrowserWindow, options: CreateBrowserPageOptions) {
  using constructing = new DisposableStack()
  let nav!: ReturnType<typeof createBrowserNavOps>
  let picker!: ReturnType<typeof createBrowserPickerOps>
  let commands!: ReturnType<typeof createBrowserCommandOps>

  const core = createBrowserPageCore(win, options, constructing, {
    embedShow: (visible) => nav.embed.show(visible),
    navigationNativeStart: (event) => nav.navigation.nativeStart(event),
    execute: (action, transfers, signal, origin) => commands.execute(action, transfers, signal, origin),
    dispatchPicker: (event) => picker.dispatchPicker(event),
  })
  const dom = createBrowserDomOps(core)
  picker = createBrowserPickerOps(core, dom)
  nav = createBrowserNavOps(core, constructing, picker)
  commands = createBrowserCommandOps(core, dom, picker, nav)

  const {
    st,
    policy,
    view,
    contents,
    pageLifetime,
    rendering,
    detachNetwork,
    focusHost,
    zoom,
    closed,
    withFrames,
    cdp,
    device,
    metrics,
    setViewport,
    resize,
    detail,
    files,
    profiling,
    refs,
    picked,
    activity,
    notices,
    runs,
    choosers,
    state,
    journal,
    dispatch,
    dispatchDialog,
    answerDialog,
    dialogs,
    prompts,
    media,
    passkeys,
    restrictPasskeys,
    download,
  } = core
  const { embed, openPage, personCommand, menu, navigation, ready } = nav
  const { dispatchPicker } = picker
  const { perform, mainDocument } = commands

  constructing.move()

  return {
    view,
    contents,
    nativeID: contents.id,
    /**
     * The top edge of the page's view in the window's content, once it has been placed, while the page fills the
     * pane's page area. Undefined with a device viewport, whose page sits inside that area, lower than its top.
     */
    areaTop: () =>
      metrics.applied().viewport.mode === "auto" && view.getBounds().height > 0 ? view.getBounds().y : undefined,
    state: () => state(true),
    childActivity: () => childActivity(activity),
    answerNotice: notices.answer,
    personCommand,
    openPage,
    reviewLink: (url: string) => notices.show(navigationNotice(url, policy, "conversation")),
    /** Refuses passkeys in the browser process from now on, for a tab the agent drives or a tab that can script one. */
    restrictPasskeys,
    ready,
    /** Keeps the page's process memory from `app.getAppMetrics()`, which lists a process only while it runs. */
    sampleMemory: (metrics: readonly Electron.ProcessMetric[]) => {
      if (!closed() && !contents.isDestroyed()) journal.sample(processMemory(metrics, contents.getOSProcessId()))
    },
    focusHost,
    setViewport,
    /** The host embed the renderer lays this page out with. */
    embed: embed.id,
    async inspect(enabled: boolean) {
      if (closed()) return
      await ready
      await dispatchPicker({ type: "inspect.set", enabled })
    },
    async highlight(ref?: Browser.Ref) {
      if (closed()) return
      await dispatchPicker({ type: "highlight.requested", target: ref ? picked.get(ref.replace(/^@/, "")) : undefined })
    },
    zoom(direction: "in" | "out" | "reset") {
      if (!closed()) zoom(direction)
    },
    async site() {
      if (closed() || retryOnly(st.documentState)) return { cookies: 0 }
      const url = contents.getURL()

      if (!destinationOrigin(url)) return { cookies: 0 }

      return { cookies: (await contents.session.cookies.get({ url })).length }
    },
    /**
     * Deletes what the page's site stored: the cookies its address can read, and its origin's storage. Resolves once
     * the page reloaded without them, so a count read next includes what the reload set again.
     */
    async clearSite() {
      if (closed() || retryOnly(st.documentState)) return
      const url = contents.getURL()
      const origin = destinationOrigin(url)

      if (!origin) return
      const cookies = await contents.session.cookies.get({ url })
      await Promise.all(cookies.map((cookie) => contents.session.cookies.remove(cookieURL(cookie), cookie.name)))
      await contents.session.clearStorageData({
        origin,
        storages: ["localstorage", "indexdb", "serviceworkers", "cachestorage", "filesystem", "shadercache"],
      })
      // The site's HTTP sign-in too. Chromium clears its auth cache only whole, so other sites ask again as well.
      await contents.session.clearAuthCache()

      if (closed()) return
      await options.menu.navigate("reload")
      // A slow page still cleared; the count then reads what it set so far.
      await waitFor(() => closed() || !contents.isLoading(), new AbortController().signal, 30_000).catch(
        () => undefined,
      )
    },
    /** Refreshes the page presentation, including Chromium's per-origin zoom. */
    detail,
    /** Takes a download this page started; see `guardSession`. */
    download,
    /** Answers this page's permission requests and checks; see `guardSession`. */
    permissions: prompts.permissions,
    /** The user's answer to what the tab waits for; only the window calls it. */
    answer: prompts.answer,
    /** Whether the user's close may go ahead, or the page asked "Leave site?". */
    leave: prompts.leave,
    /**
     * Runs one command, the agent's or the user's. The agent's never opens, reads or acts on an extension page, which
     * would run with that extension's privileges; every agent operation reaches the page through here.
     */
    async execute(command: Browser.Command, signal: AbortSignal, origin: "agent" | "user"): Promise<Browser.Result> {
      using active = new DisposableStack()
      active.defer(journal.operation(command.action.type, origin))

      const hidden =
        !view.getVisible() &&
        win.isVisible() &&
        !win.isMinimized() &&
        !(process.platform === "darwin" && electron.app.isHidden())
      const shouldPaint = () =>
        needsWakeFrame(
          command.action.type,
          st.documentState.status === "loaded" && !st.documentState.busy && !st.documentState.pending,
          !!selectOpenDialog(st.dialogGate),
        )

      const hold =
        origin === "agent"
          ? active.use(
              rendering.hold(
                hidden && shouldPaint()
                  ? async () => {
                      await ready

                      if (!shouldPaint() || agentRefusal({ type: "snapshot" }, mainDocument())) return
                      await withFrames(false, pageLifetime.signal, async (stop) => {
                        const frame = (await cdp.send("Page.getFrameTree")).frameTree.frame.id
                        const world = await cdp.send("Page.createIsolatedWorld", {
                          frameId: frame,
                          worldName: "mai-browser-paint",
                        })
                        abortError(stop)
                        await cdp.send("Runtime.evaluate", {
                          contextId: world.executionContextId,
                          expression:
                            "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))",
                          awaitPromise: true,
                        })
                      })
                    }
                  : undefined,
              ),
            )
          : undefined

      const saved = navigation.interrupt(
        command.action.type,
        st.documentState.status === "restoring" ? st.documentState.url : undefined,
        origin,
      )
      await Promise.all([ready, hold?.painted])
      const open =
        origin === "user" && leavable.includes(command.action.type) ? selectOpenDialog(st.dialogGate) : undefined

      // The user leaving the page dismisses its dialog, as a browser's address bar does.
      if (open) await answerDialog(open.revision, false, "", false)

      // Registers the run before any further await, and listens for its abort in the same turn, so a dialog or a
      // cancellation that arrives while it still inspects its target interrupts it.
      const reply = dispatchDialog({
        type: "run.started",
        actionType: command.action.type,
        aborted: signal.aborted,
      }).reply

      if (reply?.status !== "accepted") throw runStopError(reply?.reason ?? "closed")
      const runID = reply.runID
      // The action underneath the race keeps running after an interruption wins it; it checks this
      // signal before each further step.
      const run = { controller: new AbortController(), interrupted: Promise.withResolvers<never>(), origin }
      runs.set(runID, run)
      const cancel = () => dispatchDialog({ type: "run.cancelled", runID })
      signal.addEventListener("abort", cancel, { once: true })

      // A `wait` is the agent's command but only observes: the page gets no input from it, for up to 30 s. It is not
      // counted as the agent acting, so the person's own st.press, download or app link during it stays theirs.
      const acting = origin === "agent" && command.action.type !== "wait"

      if (origin === "agent") recordPageInput(activity, origin)

      if (acting) activity.agentRuns++

      // The user's navigation may stop for "Leave site?"; the agent's stops when the site asks the user to sign in.
      if (origin === "user" && leavable.includes(command.action.type)) prompts.intend(command.action)

      if (origin === "agent") prompts.agentStarted()
      const signIn = origin === "agent" ? prompts.agentWait(leavable.includes(command.action.type)) : undefined

      try {
        const intercepting = choosers.update()

        // Updating the file chooser intercept is a renderer call, which an open dialog blocks until it is answered.
        if (command.action.type === "dialog") void intercepting.catch(() => undefined)

        return await Promise.race([
          // The agent drives the tab from here on: refuse passkeys in the browser process before its action runs. The
          // refusal is the browser process's own command, which an open dialog does not block.
          afterRefusal(
            origin === "agent" ? restrictPasskeys : undefined,
            command.action.type === "dialog" ? Promise.resolve() : intercepting,
            () => {
              abortError(run.controller.signal)
              const act = () => perform(command, run.controller.signal, origin, saved)

              // A resize or screenshot between measuring a ref and clicking it would hit a different point.
              return pointerOperations.includes(command.action.type)
                ? metrics.exclusive(() => device.mouse(act))
                : act()
            },
          ),
          run.interrupted.promise,
          ...(signIn ? [signIn.promise] : []),
        ])
      } finally {
        signIn?.stop()
        signal.removeEventListener("abort", cancel)
        runs.delete(runID)
        dispatchDialog({ type: "run.finished", runID })

        if (acting) activity.agentRuns--

        if (origin === "agent") void choosers.update().catch(() => undefined)
      }
    },
    async dispose() {
      if (closed()) return
      pageLifetime.abort()
      notices.clear()
      // Even a failed cleanup of an embed, recorder or already detached debugger must not orphan its native page.
      using closing = new DisposableStack()
      closing.defer(() => {
        if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
      })
      dispatch({ type: "disposed" })
      menu.dispose()
      choosers.dispose()
      media.dispose()
      passkeys.dispose()
      options.artifacts?.dispose()
      options.workspace?.dispose()
      dispatchDialog({ type: "disposed" })
      prompts.dispose()
      dialogs.dispose()
      void dispatchPicker({ type: "disposed" })
      clearTimeout(st.pickerTimer)
      view.off("bounds-changed", resize)
      detachNetwork?.()
      await profiling.dispose()
      cdp.dispose()
      refs.clear()
      picked.clear()
      embed.dispose()

      await files.dispose()
    },
  }
}

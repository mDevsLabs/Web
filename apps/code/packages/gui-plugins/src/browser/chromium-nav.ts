import { navigationTurn, replacementNavigation } from "./navigation-turn"
import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import electron from "electron"
import { navigationDeadline, navigationProgressDeadline, type NavigationOutcome } from "./navigation-deadline"
import { CodedError, pageReports } from "./errors"
import { setupFailure } from "./page-log"
import { recordPageInput, committedLoad, destinationOrigin, localFileURL } from "./policy"
import { attachPageMenu } from "./native-page-menu"
import { reloadAddress } from "./preview"
import { pageHandoff } from "./address"
import { defaultBrowser } from "./default-browser"
import { FileVerificationError } from "./file-verification"
import { RESTORE_PROMPT } from "./page-prompts"
import { previewScheme } from "./scheme"

import type { BrowserPageCore } from "./chromium-core"
import type { BrowserPickerOps } from "./chromium-picker"

export function createBrowserNavOps(core: BrowserPageCore, constructing: DisposableStack, picker: BrowserPickerOps) {
  const {
    win,
    options,
    st,
    policy,
    initial,
    view,
    contents,
    pageLifetime,
    opening,
    displayURL,
    closed,
    cdp,
    sessions,
    files,
    diagnostics,
    attachFrames,
    activity,
    notices,
    registerArtifactLinks,
    choosers,
    state,
    end,
    publish,
    dispatch,
    prompts,
    media,
    passkeys,
    pageTitle,
  } = core

  const embed = options.embeds.create(view, win)
  constructing.defer(() => embed.dispose())

  const handoff = () => {
    if (closed() || contents.isDestroyed()) return
    const tab = state()
    const actual = contents.getURL()

    return pageHandoff(actual, displayURL(actual), tab.url, !!tab.loadError, options.local)
  }

  const openPage = async (expected: string) => {
    const target = handoff()

    if (!target || target.url !== expected) throw new Error("browser.menu.failed")

    if (target.kind === "web") return electron.shell.openExternal(target.url)

    const actual = contents.getURL()
    const launch = await defaultBrowser()

    const opened = await options.workspace?.external(actual, async (file) => {
      if (handoff()?.url !== expected || contents.getURL() !== actual) throw new Error("browser.menu.failed")
      await launch(file)
    })

    if (!opened) throw new Error("browser.menu.failed")
  }

  const personCommand = () => {
    recordPageInput(activity, "user")
    options.userInput()
    void choosers.update().catch(() => undefined)
  }

  const menu = attachPageMenu(win, contents, {
    ...options.menu,
    personCommand,
    canOpenPage: () => !!handoff(),
    openPage: () => openPage(state().url),
    open: (url) => {
      const current = contents.getURL()

      if (
        options.workspace?.host(current) &&
        /^(?:file|workspace):/.test(url) &&
        !options.workspace.permits(current, url)
      ) {
        notices.show({ reason: "browser.preview.restricted" })

        return Promise.resolve()
      }

      return options.menu.open(url)
    },
    policy: {
      get fileRoots() {
        return policy.fileRoots
      },
      get extensions() {
        return policy.extensions
      },
      remote: policy.remote,
      get previewHost() {
        return options.workspace?.host(contents.getURL())
      },
      local: options.local,
    },
    cdp,
    sessions: () => sessions.values(),
    available: () => st.nativeMenu && !closed() && view.getVisible() && activity.agentRuns === 0,
    failed: () => publish("browser.menu.failed"),
  })

  constructing.defer(() => menu.dispose())

  // A hidden page cannot be picked from, and a comment's frozen still already shows the
  // picked element, so hiding ends the picker, any pick in progress, and the highlight.
  embed.on("visible", (visible) => {
    if (visible) {
      // Not while a prompt still shows: the view shows between two dialogs, and the next one takes the keyboard.
      if (st.refocus && !prompts.showing()) {
        st.refocus = false
        options.focusPage?.()
      }

      return
    }

    menu.close()
    void picker.dispatchPicker({ type: "embed.hidden" })

    if (!closed()) options.hidden?.()
  })

  const navigation = navigationTurn(
    options.waitForFilters,
    (url) => {
      dispatch({ type: "navigation.started", url, isMainFrame: true, isSameDocument: false })
      dispatch({ type: "loading.started" })
    },
    () => {
      if (!closed()) dispatch({ type: "loading.stopped", title: pageTitle() })
    },
    (address) => {
      dispatch({ type: "navigation.held-stopped", address })
    },
  )

  const begin = (signal = options.signal, keepAddress = false) =>
    navigation.begin(AbortSignal.any([pageLifetime.signal, signal, options.signal]), keepAddress)

  const load = async (
    url: string,
    retry = false,
    commandSignal = options.signal,
    keepAddress = true,
    deadlineMs?: number,
  ): Promise<NavigationOutcome> => {
    const visit = begin(commandSignal, keepAddress)
    const destination = url.startsWith("artifact:")
      ? options.artifacts?.load(url)
      : localFileURL(url) || url.startsWith("workspace:")
        ? await options.workspace?.load(
            url,
            () => notices.show({ reason: "browser.preview.restricted" }),
            retry ? contents.getURL() : undefined,
          )
        : url

    if (!destination) return Promise.reject(new Error("Workspace preview is unavailable."))
    let outcome: NavigationOutcome = "completed"
    await visit(destination, async () => {
      outcome = await loadDestination(destination, url, deadlineMs)
    })

    return outcome
  }

  const loadDestination = (destination: string, url: string, deadlineMs?: number) => {
    if (options.artifacts?.display(destination)) {
      st.artifactHost = new URL(destination).host
      contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp")
      // On first restore Chromium has no renderer yet. Its binding cannot answer until loadURL starts it.
      // The script only offers links; the native navigation and network fences above apply before the load.
      void registerArtifactLinks(st.artifactHost).catch(() => options.warn?.("Artifact link offers are unavailable"))
    }

    let committed = false

    const commit = () => {
      committed = true

      // Only a successful navigation directed by browser chrome (this loadURL), not a renderer callback, may leave.
      if (!options.artifacts?.display(destination)) st.artifactHost = undefined
    }

    const stillLoading = () => !closed() && !contents.isDestroyed() && contents.isLoading()
    const onStop = () => next.stop(stillLoading())
    const onDestroyed = () => next.stop(false)

    contents.on("did-navigate", commit)
    const next = replacementNavigation()
    contents.on("did-start-navigation", next.start)
    contents.on("did-navigate", next.commit)
    contents.on("did-stop-loading", onStop)
    contents.once("destroyed", onDestroyed)

    return navigationProgressDeadline(
      contents.loadURL(destination).catch(async (error: Error) => {
        if (committedLoad(error, committed)) return

        if (destinationOrigin(destination) && (await next.after(error, stillLoading()))) return

        if (options.previewFailure?.(destination)) throw new FileVerificationError()

        if (destination.startsWith(`${previewScheme}://`))
          throw new CodedError(Browser.FailureCode.previewUnavailable, `The preview could not be loaded: ${url}`)

        if (!committed && "errno" in error && (error.errno === -2 || error.errno === -3))
          throw new CodedError(
            "navigation_failed",
            "No page committed. The navigation was cancelled, failed, or became a download. Check the tab and its downloads before navigating again.",
          )
        throw error
      }),
      () => committed,
      deadlineMs,
    ).finally(() => {
      next.stop(false)
      contents.off("destroyed", onDestroyed)
      contents.off("did-stop-loading", onStop)
      contents.off("did-navigate", next.commit)
      contents.off("did-start-navigation", next.start)
      contents.off("did-navigate", commit)
    })
  }

  const reload = async (signal = options.signal, ignoreCache = false) => {
    const tab = state()

    if (st.documentState.status !== "closed" && st.documentState.retry)
      return load(st.documentState.retry, true, signal)

    if (tab.loadError && /^(?:file|workspace|artifact):/.test(tab.url)) return void (await load(tab.url, true, signal))
    const actual = contents.getURL()

    if (options.workspace?.host(actual) && options.workspace.display(actual) === tab.url)
      return void (await load(tab.url, true, signal))
    const address = reloadAddress(
      actual,
      tab.url,
      options.workspace?.host(actual),
      policy.fileRoots ?? [],
      policy.remote,
    )

    if (address) return void (await load(address, true, signal))

    return begin(signal)(actual, () => (ignoreCache ? contents.reloadIgnoringCache() : contents.reload()))
  }

  const ready = navigationDeadline(
    Promise.all([
      files.ready,
      ...(initial === undefined
        ? []
        : [
            load(initial)
              .then(async () => {
                // Stop before the first load leaves no renderer to finish CDP setup. Start only the inert document;
                // its native events are not a navigation of the saved tab.
                if (st.documentState.status !== "restoring" || !st.documentState.retry || contents.getURL() || closed())
                  return
                st.startingBlank = true
                await contents.loadURL("about:blank").finally(() => {
                  st.startingBlank = false
                })
              })
              .catch((error: Error) => {
                if (!options.restore) throw error
                // A dev server may have stopped while this page was unloaded. Keep its tab available to retry. The tab
                // itself reports a load that failed or is still under way; anything else is said beside it.
                publish(pageReports(error) ? undefined : error.message)
              }),
          ]),
      diagnostics.enable(),
      choosers.attach(),
      media.attach(),
      passkeys.attach(),
      cdp.send("Page.enable"),
      cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: RESTORE_PROMPT, runImmediately: true }),
      cdp.send("DOM.enable"),
      attachFrames(),
    ]),
  )
    .then(() => undefined)
    .finally(() => opening?.[Symbol.dispose]())

  // A page that never became ready stopped too, and says what failed.
  void ready.catch((cause: unknown) => end(setupFailure(cause)))

  return {
    embed,
    handoff,
    openPage,
    personCommand,
    menu,
    navigation,
    begin,
    load,
    loadDestination,
    reload,
    ready,
  }
}

export type BrowserNavOps = ReturnType<typeof createBrowserNavOps>

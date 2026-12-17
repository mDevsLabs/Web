import { NodeHttpClient } from "@effect/platform-node"
import { homedir } from "node:os"
import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import { type BrowserWindow } from "electron"
import { Effect, ManagedRuntime, Option, Schema } from "effect"
import { createBrowserPage, type BrowserPage, type Shared } from "./chromium"
import { CodedError, keepsOpenedTab, missingArtifact, PageEndedError } from "./errors"
import { type BrowserNetwork } from "./network"
import {
  activityOwner,
  agentDriven,
  agentTabShow,
  agentRefusal,
  childActivity,
  createdActivity,
  normalizeURL,
  recordPageInput,
  recordTabFocus,
  refusal,
  restoreRefusal,
  type TabActivity,
} from "./policy"
import type { Profile } from "./profile"
import type { PaneEvent } from "./ipc"
import { createPageFind } from "./page-find"
import { type PageEnd } from "./page-log"
import {
  isCurrentPage,
  isFocusedPage,
  selectBinding,
  selectFileRoots,
  selectInventory,
  selectOwnedBinding,
  selectPageAttempt,
  selectTabSlot,
  transitionPane,
  type BindingEvent,
  type PaneEffect,
  type PaneMachineEvent,
  type PaneState,
} from "./pane-machine"
import { createBrowserRestoreStore } from "./restore"
import { createPasskeyGroups } from "./passkey-groups"
import { extensionResource } from "./profile/extension-api/resource"
import { workspaceFile, type WorkspaceSource } from "./workspace-file"
import { workspacePages } from "./workspace-pages"
import { artifactKind } from "@mdevs/mai-util/artifact"
import { fileTab, reusableFile, workspaceFileURL } from "./link"
import { createPreviews } from "./profile/previews"
import { pluginTabs } from "./plugin-tabs"
import { artifactPages } from "./artifact-preview"

export type Target = { readonly server: string; readonly session: string; readonly restore?: Browser.State }
export interface Handle {
  window: number
  win: BrowserWindow
  /** The session the binding shows, which the desktop log names beside a page that ended. */
  session: string
  partition: string
  /** The pages browse in the desktop profile itself, with this machine's network; else in a linked partition. */
  shared: boolean
  workspace?: () => ReturnType<typeof workspacePages>
  previewFailure: ReturnType<typeof createPreviews>["failure"]
  artifacts?: () => ReturnType<typeof artifactPages>
  source?: WorkspaceSource
  abort: AbortController
  registered: ReturnType<typeof Promise.withResolvers<void>>
  cleanup: () => void
  timer?: ReturnType<typeof setTimeout>
  network?: BrowserNetwork
  /** A remote server's partition: what a page waits for before it loads, while the sign-ins are first copied into it. */
  signedIn?: (signal: AbortSignal) => Promise<void> | undefined
  sendState?: (state: Browser.State) => void
  /** Pages by attempt. */
  pages: Map<number, BrowserPage>
  /**
   * Survives unloading the page, but not closing its tab or releasing the binding. A tab the agent drove is saved as
   * such, so it comes back agent-driven after a restart or a window reload.
   */
  activity: Map<Browser.TabID, TabActivity>
  background: Set<Browser.TabID>
  pluginTabs: ReturnType<typeof pluginTabs>
  /** Which tabs refuse passkeys together, by pop-up group; see `createPasskeyGroups`. */
  passkeys: ReturnType<typeof createPasskeyGroups>
  readonly storageKey: string
  /** Agent requests in flight by request ID. */
  requests: Map<string, AbortController>
}

/** The pane machine's current state; only `dispatch` replaces it. */
export type PaneMachine = { state: PaneState }
export const MEMORY_SAMPLE_MS = 30_000
export const makePaneRuntime = () => ManagedRuntime.make(NodeHttpClient.layerNodeHttp)
export type PaneRuntime = ReturnType<typeof makePaneRuntime>

export interface PaneOpsContext {
  readonly input: Parameters<typeof import("./pane").createBrowserPane>[0]
  readonly machine: PaneMachine
  readonly handles: Map<string, Handle>
  readonly owners: WeakMap<BrowserWindow, Map<string, Pick<Handle, "pluginTabs" | "background">>>
  readonly grants: WeakMap<BrowserPage, () => void>
  readonly searches: WeakMap<BrowserPage, ReturnType<typeof createPageFind>>
  readonly openingFiles: WeakMap<BrowserPage, string>
  readonly restore: ReturnType<typeof createBrowserRestoreStore>
  readonly shared: Shared
  readonly releasing: Set<Promise<void>>
  readonly disposals: WeakMap<BrowserPage, Promise<void>>
  readonly runtime: PaneRuntime
  readonly downloads: Profile["downloads"]
  readonly warned: Set<string>
}

export function createBrowserPaneOps(ctx: PaneOpsContext) {
  const {
    input,
    machine,
    handles,
    grants,
    searches,
    openingFiles,
    restore,
    shared,
    releasing,
    disposals,
    runtime,
    downloads,
    warned,
  } = ctx

  function dispatch(event: PaneMachineEvent) {
    const next = transitionPane(machine.state, event)
    machine.state = next.state
    next.effects.forEach(perform)
  }

  function dispatchBinding(binding: string, event: BindingEvent) {
    if (event.type === "tab.closed") {
      handles.get(binding)?.activity.delete(event.tabID)
      handles.get(binding)?.background.delete(event.tabID)
      handles.get(binding)?.pluginTabs.forget(event.tabID)
      handles.get(binding)?.passkeys.remove(event.tabID)
    }

    dispatch({ type: "binding", binding, event })

    // Extensions hear which tab is active in a window.
    if (event.type === "tab.focused" && handles.get(binding)?.shared) {
      const focused = page(binding, event.tabID)

      if (focused) input.profile.extensionTabs.activated(focused.contents.id)
    }
  }

  function perform(effect: PaneEffect) {
    if (effect.type === "save-restore") {
      const activities = Array.from(handles.values()).flatMap((handle) =>
        handle.storageKey === effect.storageKey ? [handle.activity] : [],
      )

      return restore.save(effect.storageKey, effect.snapshot, (tabID) =>
        activities.map((activity) => activity.get(tabID)).find((tab) => !!tab && agentDriven(tab)),
      )
    }

    if (effect.type === "remove-restore") return restore.remove(effect.storageKey)

    if (effect.type === "warn") return void runtime.runFork(Effect.logWarning(effect.message, effect.detail))
    const handle = handles.get(effect.binding)

    if (!handle) return

    if (effect.type === "start-timer") {
      handle.timer = setTimeout(() => dispatchBinding(effect.binding, { type: "register.timed-out" }), effect.ms)

      return
    }

    if (effect.type === "resolve-register") {
      clearTimeout(handle.timer)

      return handle.registered.resolve()
    }

    if (effect.type === "emit") {
      // A binding's last state says why it closed. The window lists no tab of a session another window took or the
      // server lacks, so the log names the reason, and how many tabs the window keeps for its next registration.
      if (effect.event.type === "state")
        input.log.write("info", "browser pane closed", {
          session: handle.session,
          reason: effect.event.error,
          kept: effect.event.state?.tabs.length ?? 0,
        })

      return emit(effect.binding, effect.event)
    }

    if (effect.type === "report") {
      emit(effect.binding, effect.event)

      return handle.sendState?.(inventory(effect.binding, "agent"))
    }

    if (effect.type === "abort-requests")
      return effect.requestIDs.forEach((requestID) =>
        handle.requests.get(requestID)?.abort(effect.ended && new PageEndedError(effect.ended)),
      )

    if (effect.type === "release-pages")
      return effect.attempts.forEach((attempt) => {
        const page = handle.pages.get(attempt)
        handle.pages.delete(attempt)

        if (page) release(page)
      })
    handles.delete(effect.binding)
    clearTimeout(handle.timer)
    handle.registered.reject(new Error("browser.pane.registration.closed"))
    handle.cleanup()
    handle.abort.abort()
  }

  function owned(window: number, binding: string) {
    if (!selectOwnedBinding(machine.state, window, binding)) throw new Error("browser.pane.unavailable")
  }

  /** To the window only, while the binding's handle exists; a close event goes out before its teardown. */
  function emit(binding: string, event: PaneEvent) {
    const handle = handles.get(binding)

    if (!handle || handle.win.isDestroyed() || handle.win.webContents.isDestroyed()) return
    input.emit(handle.window, { binding, event })
  }

  /** Extensions whose pages may open in the binding's tabs: the profile's, which only the profile partition loads. */
  function extensions(binding: string) {
    return handles.get(binding)?.shared ? input.profile.extensionIDs() : []
  }

  function release(page: BrowserPage) {
    try {
      searches.get(page)?.dispose()
      input.profile.permissions.delete(page.nativeID)
      grants.get(page)?.()
      downloads.delete(page.nativeID)
    } finally {
      const done = page.dispose()
      const settled = done.catch(() => undefined)
      disposals.set(page, done)
      releasing.add(settled)
      void settled.finally(() => releasing.delete(settled))
    }
  }

  function inventory(binding: string, audience: "window" | "agent" = "window"): Browser.State {
    const entry = selectBinding(machine.state, binding)

    return entry ? selectInventory(entry, audience) : { tabs: [], focusedTabID: null }
  }

  function remoteSource(binding: string) {
    const source = handles.get(binding)?.source

    return source?.type === "remote" ? source : undefined
  }

  function pagePolicy(binding: string) {
    return {
      fileRoots: selectFileRoots(machine.state, binding),
      extensions: extensions(binding),
      home: homedir(),
      remote: remoteSource(binding)?.prefix,
      artifacts: true,
    }
  }

  /** The tab's current page. */
  function page(binding: string, tabID: Browser.TabID) {
    const attempt = selectPageAttempt(machine.state, binding, tabID)

    return attempt === undefined ? undefined : handles.get(binding)?.pages.get(attempt)
  }

  /** The tab's page, created the first time the pane shows a restored or crashed tab or a command names it. */
  function load(binding: string, tabID: Browser.TabID, navigateTo?: string) {
    const existing = page(binding, tabID)

    if (existing) return existing
    const slot = selectTabSlot(machine.state, binding, tabID)

    if (slot?.status !== "unloaded") return undefined
    const tab = slot.tab
    const denied = restoreRefusal(tab.url, pagePolicy(binding))

    if (denied && navigateTo === undefined) {
      dispatchBinding(binding, { type: "restore.refused", tabID, reason: denied })
      throw new CodedError(
        Browser.FailureCode.previewUnavailable,
        denied === "browser.restore.outside"
          ? "This file is now outside the session’s workspace. Open a file in the current workspace instead."
          : "This saved address is no longer allowed in this session.",
      )
    }

    // The user can replace the refused address. Check the replacement before allocating even a blank page.
    if (denied && navigateTo !== undefined) normalizeURL(navigateTo, pagePolicy(binding))

    // A crashed tab's error belongs to its last page; the new page reports its own.
    return create(binding, {
      restore: {
        id: tab.id,
        url: denied ? "about:blank" : tab.url,
        title: tab.title,
        loading: false,
        canGoBack: false,
        canGoForward: false,
        generation: tab.generation,
      },
    })
  }

  function create(
    binding: string,
    options: {
      readonly restore?: Browser.Tab
      readonly initialize?: boolean
      readonly popupOptions?: Electron.BrowserWindowConstructorOptions
      readonly activity?: TabActivity
      /** The tab whose page opened this one, which joins its pop-up group. */
      readonly opener?: Browser.TabID
      /** Shows the opener's tab why an address this tab was opened for could not open. */
      readonly refused?: (url: string) => void
      /** The tab whose page or link opened this one, which it stands next to, and whether it takes the pane. */
      readonly beside?: { readonly tabID: Browser.TabID; readonly front: boolean }
    } = {},
  ) {
    const entry = selectBinding(machine.state, binding)
    const handle = handles.get(binding)

    if (entry?.status !== "attached" || !handle?.network)
      throw new Error("Browser network is not ready; no tab was opened.")
    const id = options.restore?.id ?? Browser.TabID.make(`tab_${crypto.randomUUID()}`)
    // Whoever makes the tab says whose it is (`createdActivity`). An agent command running in another tab does not.
    const activity = handle.activity.get(id) ?? options.activity ?? { agentRuns: 0 }
    handle.activity.set(id, activity)
    handle.passkeys.join(id, options.opener)
    const attempt = entry.nextAttempt
    const win = handle.win
    // Every callback is fenced to this page: a later page of the same tab has another attempt.
    const current = () => isCurrentPage(machine.state, binding, id, attempt)
    const focused = () => isFocusedPage(machine.state, binding, id, attempt)

    const fail = (ended: PageEnd) => {
      if (current())
        dispatchBinding(binding, {
          type: "tab.crashed",
          tabID: id,
          attempt,
          tab: page.contents.isDestroyed() ? undefined : page.state(),
          ended,
        })
    }

    const page = createBrowserPage(win, {
      id,
      activity,
      userInput: () => {
        if (current()) handle.pluginTabs.forget(id)
      },
      passkeysRestricted: () => handle.passkeys.restricted(id),
      // Every page of the group refuses from now on, or fails where it cannot; one created later refuses from its first
      // document.
      restrictPasskeys: () =>
        handle.passkeys.restrict(id).forEach((tabID) => {
          const attempt = selectPageAttempt(machine.state, binding, tabID)

          if (attempt !== undefined)
            void handle.pages
              .get(attempt)
              ?.restrictPasskeys()
              .catch(() => undefined)
        }),
      partition: handle.partition,
      network: handle.network,
      initialize: options.initialize,
      restore: options.restore,
      popupOptions: options.popupOptions,
      opened: options.refused && {
        close: () => {
          if (current()) dispatchBinding(binding, { type: "tab.closed", tabID: id, opener: options.opener })
        },
        refused: options.refused,
      },
      fileRoots: () => selectFileRoots(machine.state, binding),
      workspace: handle.workspace?.(),
      previewFailure: handle.previewFailure,
      artifacts: handle.artifacts?.(),
      remote: remoteSource(binding),
      local: handle.shared,
      // What a web page waits for before its load is issued: in the profile its content filters, in a remote server's
      // partition the first copy of the sign-ins, so a restored tab opens signed in.
      waitForFilters: handle.shared
        ? input.profile.waitForFilters
        : (url, signal) => (/^https?:\/\//i.test(url) ? handle.signedIn?.(signal) : undefined),
      signal: handle.abort.signal,
      extensions: () => extensions(binding),
      shared,
      menu: {
        t: input.t,
        extensions: (contents, params) => (handle.shared ? input.profile.extensionMenu(contents, params) : []),
        navigate: async (type) => {
          const action =
            type === "hardReload" ? ({ type: "reload", tabID: id, ignoreCache: true } as const) : { type, tabID: id }

          if (current()) await execute(binding, { action, files: [] }, handle.abort.signal, "user")
        },
        open: async (url, background) => {
          if (current())
            await execute(
              binding,
              { action: { type: "tabs.open", url, ...(background && { focus: false }) }, files: [] },
              handle.abort.signal,
              "user",
              "new",
              { activity: childActivity(activity), beside: id },
            )
        },
        verifier: input.verifier,
      },
      embeds: input.embeds,
      sites: input.sites,
      serverPartition: !handle.shared,
      prompt: (view) => {
        if (!current()) return

        // The page held the keyboard; the window's document takes it, so the prompt can.
        if (view?.focus && focused() && win.isFocused()) win.webContents.focus()
        emit(binding, { type: "prompt", tabID: id, prompt: view })
      },
      closeTab: () => {
        if (current()) dispatchBinding(binding, { type: "tab.closed", tabID: id })
      },
      focusPage: () => {
        if (focused() && win.isFocused() && page.view.getVisible()) page.contents.focus()
      },
      front: () => focused() && win.isFocused(),
      system: input.system,
      warn: (message) => {
        if (warned.has(message)) return
        warned.add(message)
        void runtime.runFork(Effect.logWarning(message))
      },
      fail,
      log: (level, message, data) => input.log.write(level, message, { session: handle.session, ...data }),
      refused: (notice, token, site) => {
        if (current()) emit(binding, { type: "refusal", tabID: id, notice, token, site })
      },
      publish: (error) => {
        if (current()) dispatchBinding(binding, { type: "tab.published", tabID: id, attempt, tab: page.state(), error })
      },
      inspect: (event) => {
        if (current()) emit(binding, { type: "inspect", tabID: id, ...event })
      },
      // The window files the icon under the URL from the preceding inventory update.
      detail: (value) => {
        if (current()) emit(binding, { type: "page", tabID: id, ...value })
      },
      zoomed: () => handles.get(binding)?.pages.forEach((page) => page.detail()),
      toolbar: input.toolbar,
      navigationDeadlineMs: input.navigationDeadlineMs,
      shortcut: (shortcut) => {
        if (!focused() || win.isDestroyed()) return
        page.focusHost()
        emit(binding, { type: "shortcut", ...shortcut })
      },
      focused: () => {
        if (focused()) emit(binding, { type: "focused", tabID: id })
      },
      hidden: () => {
        if (handle.shared) input.profile.extensionTabs.hidden(page.contents.id)
      },
      popup: (popupOptions, background, activity, refused) => {
        const agent = activityOwner(activity) === "agent"
        // The person's tab stands beside this one. The agent's goes to the end, as its own tabs do.
        const popup = create(binding, {
          initialize: false,
          popupOptions,
          activity,
          opener: id,
          refused,
          beside: agent ? undefined : { tabID: id, front: !background },
        })

        if (agent) {
          announce(binding, popup.state().id, "none", !background)

          return popup.contents
        }

        if (!background) dispatchBinding(binding, { type: "tab.focused", tabID: popup.state().id })

        return popup.contents
      },
    })

    // Construction succeeded; take ownership before registering with the profile, machine or window.
    using registering = new DisposableStack()
    registering.defer(() => {
      if (current()) return dispatchBinding(binding, { type: "tab.crashed", tabID: id, attempt })
      handle.pages.delete(attempt)
      release(page)
    })
    void page.ready.catch(() => undefined)

    if (handle.shared) {
      grants.set(page, input.profile.extensionTabs.register(extensionTab(binding, id, page, win, focused)))
    }

    handle.pages.set(attempt, page)
    searches.set(
      page,
      createPageFind(
        page.contents,
        (view) => {
          if (current()) emit(binding, { type: "find", tabID: id, view })
        },
        () => {
          if (focused() && win.isFocused() && page.view.getVisible()) page.contents.focus()
        },
      ),
    )
    downloads.set(page.contents.id, page.download)
    input.profile.permissions.set(page.contents.id, page.permissions)
    dispatchBinding(binding, {
      type: "tab.opened",
      tabID: id,
      attempt,
      tab: options.restore ?? page.state(),
      beside: options.beside,
    })
    // Straight to the window, not through the server report: the embed is local to this desktop.
    emit(binding, { type: "embed", tabID: id, embed: page.embed })
    // A page that does not become ready reports that itself, through `fail`.
    void page.ready.then(
      () => {
        if (current()) dispatchBinding(binding, { type: "tab.published", tabID: id, attempt, tab: page.state() })
      },
      () => undefined,
    )

    registering.move()

    return page
  }

  /**
   * A tab as extensions drive it, through the same paths and address policy as the window's and the agent's commands:
   * `chrome.tabs.create` opens a tab in this pane, `update` navigates or focuses it, `remove` closes it.
   */
  function extensionTab(
    binding: string,
    tabID: Browser.TabID,
    page: BrowserPage,
    win: BrowserWindow,
    focused: () => boolean,
  ) {
    const guarded = (url: string, caller: string) => {
      if (
        URL.parse(url)?.protocol === "chrome-extension:" &&
        !extensionResource(url, `chrome-extension://${caller}`, (id) =>
          page.contents.session.extensions.getExtension(id),
        )
      )
        throw new Error("Extensions can open only their own extension pages.")

      if (/^file:/i.test(url)) throw new Error("Extensions do not have file access.")
      const reason = refusal(url, {
        fileRoots: selectFileRoots(machine.state, binding),
        extensions: extensions(binding),
      })

      if (reason) throw new Error(`This browser does not open ${url}.`)

      return url
    }

    return {
      contents: page.contents,
      window: win,
      focused,
      open: async (url: string, active: boolean, caller: string) => {
        const opened = await execute(
          binding,
          { action: { type: "tabs.open", url: guarded(url, caller), focus: active }, files: [] },
          new AbortController().signal,
          "user",
          "new",
          { activity: page.childActivity() },
        )

        const created = Option.getOrUndefined(
          Schema.decodeUnknownOption(Schema.Struct({ id: Browser.TabID }))(opened.value),
        )
        const contents = created ? load(binding, created.id)?.contents : undefined

        if (!contents) throw new Error("The tab did not open.")

        return contents
      },
      focus: () => dispatchBinding(binding, { type: "tab.focused", tabID }),
      close: () => dispatchBinding(binding, { type: "tab.closed", tabID }),
      navigate: async (url: string, caller: string) => {
        await execute(
          binding,
          { action: { type: "navigate", tabID, url: guarded(url, caller) }, files: [] },
          new AbortController().signal,
          "user",
        )
      },
    }
  }

  /** Reports the page's state after a command, which may have changed it without a page event yet. */
  function announce(binding: string, tabID: Browser.TabID, reveal: "none" | "tab", active: boolean) {
    if (active) dispatchBinding(binding, { type: "tab.active", tabID })
    const handle = handles.get(binding)

    // A hidden or minimized window hears it too: its model selects the tab, so the page shows when the person returns.
    if (handle) emit(binding, { type: "activity", tabID, reveal: handle.background.has(tabID) ? "none" : reveal })
  }

  function refresh(binding: string, tabID: Browser.TabID, page: BrowserPage) {
    const attempt = selectPageAttempt(machine.state, binding, tabID)

    if (attempt === undefined || handles.get(binding)?.pages.get(attempt) !== page) return
    dispatchBinding(binding, { type: "tab.published", tabID, attempt, tab: page.state() })
  }

  async function execute(
    binding: string,
    command: Browser.Command,
    signal: AbortSignal,
    origin: "agent" | "user",
    intent: "present" | "new" = "new",
    from?: { readonly activity: TabActivity; readonly beside?: Browser.TabID },
    created?: (id: Browser.TabID) => void,
  ): Promise<Browser.Result> {
    const action = command.action

    const present = (tabID: Browser.TabID, reveal: "none" | "tab" = "none", active = true) => {
      if (origin === "user") return dispatchBinding(binding, { type: "tab.focused", tabID })
      announce(binding, tabID, reveal, active)
    }

    // The first load of a tab this command made or shows a file in. A tab that stays (`keepsOpenedTab`) is an ordinary
    // tab from here on, whatever its load came to: its command goes on as for one that loaded, so the tab is reported,
    // shown as asked, and held by whoever opened it. Returns why the load did not finish, if it did not. Any other
    // failure is thrown, and undoes a tab the command made.
    const firstLoad = (tab: BrowserPage, tabID: Browser.TabID, url: string) =>
      tab.execute({ action: { type: "navigate", tabID, url }, files: [] }, signal, origin).then(
        () => undefined,
        (error: Error) => {
          if (!keepsOpenedTab(error, origin)) throw error

          return error
        },
      )

    // The person's tab says by itself that its page still loads or failed. The agent is told, with the tab to go on
    // with: its open made a tab, though it has no page to answer with yet.
    const stillLoading = (unfinished: Error | undefined, tabID: Browser.TabID) => {
      if (unfinished && origin === "agent")
        throw new Error(
          `${unfinished.message} The tab stays open as ${tabID}: use that tabID with browser.wait, browser.reload or browser.tabs.close, and do not open the address again.`,
          { cause: unfinished },
        )
    }

    // Undoes a tab this command made and could show no page in. The log names it: no person and no close tool did.
    const rollback = (tabID: Browser.TabID, opened: BrowserPage) => {
      if (page(binding, tabID) !== opened) return
      input.log.write("warn", "browser tab closed: its open failed", {
        session: handles.get(binding)?.session,
        action: action.type,
        origin,
      })
      dispatchBinding(binding, { type: "tab.closed", tabID })
    }

    const acquire = (id: Browser.TabID) => {
      if (origin !== "agent") return load(binding, id, action.type === "navigate" ? action.url : undefined)
      const handle = handles.get(binding)
      const activity = handle?.activity.get(id) ?? { agentRuns: 0 }
      const current = page(binding, id)
      handle?.pluginTabs.forget(id)
      recordPageInput(activity, "agent")
      handle?.activity.set(id, activity)

      // The agent may only focus the tab, which runs no command on its page: the refusal starts now all the same, and
      // where it cannot, the page fails.
      void current?.restrictPasskeys().catch(() => undefined)

      return load(binding, id)
    }

    if (signal.aborted)
      throw new Error(
        "Browser request was cancelled. Do not repeat a mutating action until you have inspected its outcome.",
      )

    if (action.type === "tabs.list")
      return { value: inventory(binding, origin === "agent" ? "agent" : "window"), files: [] }

    // The address a tab loads this workspace file from, once the session is known to read it still.
    const fileURL = async (path: string) => {
      const roots = selectFileRoots(machine.state, binding)
      const remote = remoteSource(binding)
      const url = remote
        ? `${remote.prefix}${path.split("/").map(encodeURIComponent).join("/")}`
        : roots[0] && workspaceFileURL(roots[0], path)

      if (
        !url ||
        !(remote
          ? Number.isSafeInteger(await remote.stat(path, signal))
          : await workspaceFile(input.verifier, url, roots))
      )
        throw new CodedError(
          Browser.FailureCode.previewUnavailable,
          "The workspace file no longer exists or cannot be read by this session.",
        )
      signal.throwIfAborted()
      normalizeURL(url, pagePolicy(binding))

      return url
    }

    if (action.type === "preview") {
      if (artifactKind(action.path) === "html") {
        const url = await fileURL(action.path)
        const existing = fileTab(inventory(binding).tabs, url)

        if (existing) handles.get(binding)?.pluginTabs.forget(existing.id)
        const tab = existing ? acquire(existing.id) : create(binding, { activity: createdActivity(origin) })

        if (!tab) throw new Error("Workspace preview tab is unavailable.")
        using opening = new DisposableStack()
        const tabID = tab.state().id

        if (!existing) opening.defer(() => rollback(tabID, tab))
        const unfinished = await firstLoad(tab, tabID, url)
        refresh(binding, tabID, tab)
        // A workspace file is opened to show it to the person: it takes the pane even when another tab is selected there.
        present(tabID, "tab")
        opening.move()
        stillLoading(unfinished, tabID)

        return { value: { path: action.path, tabID, url: tab.state().url, tab: tab.state() }, files: [] }
      }

      // The window owns file tabs. A session that is not on screen does not open the file, now or later.
      const win = handles.get(binding)?.win

      if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized())
        emit(binding, { type: "preview", path: action.path })

      return { value: { path: action.path }, files: [] }
    }

    if (action.type === "tabs.open") {
      // The page refuses the agent's navigation to an extension page too; refusing first leaves no blank tab behind.
      const refused = origin === "agent" ? agentRefusal(action, { url: "about:blank", origin: "null" }) : undefined

      if (refused) throw new Error(refused)

      if (action.url !== undefined) normalizeURL(action.url, pagePolicy(binding))

      if (action.url?.startsWith("artifact:")) {
        const available = await handles.get(binding)?.artifacts?.().exists(action.url)
        signal.throwIfAborted()

        if (!available) throw origin === "agent" ? missingArtifact() : new Error("browser.artifact.missing")
      }

      const file = reusableFile(action.url, intent)

      if (file) {
        const existing = inventory(binding).tabs.find((tab) => {
          const live = page(binding, tab.id)

          return tab.url.split(/[?#]/, 1)[0] === file || (!!live && openingFiles.get(live) === file)
        })

        if (existing) {
          dispatchBinding(binding, { type: "tab.focused", tabID: existing.id })

          return { value: existing, files: [] }
        }
      }

      // A tab a page's own link or menu opened stands next to that page's tab; any other goes to the end.
      const opened = create(binding, {
        activity: createdActivity(origin, from?.activity),
        beside: from?.beside === undefined ? undefined : { tabID: from.beside, front: action.focus !== false },
      })

      const tabID = opened.state().id
      const shown = agentTabShow(action)

      if (origin === "agent" && shown.background) handles.get(binding)?.background.add(tabID)
      created?.(tabID)
      using opening = new DisposableStack()
      opening.defer(() => rollback(tabID, opened))

      if (file) openingFiles.set(opened, file)

      if (origin === "user" && action.focus !== false) present(tabID)

      try {
        await opened.ready

        // A new page already loads about:blank, so only another address needs a navigation.
        const unfinished = action.url === undefined ? undefined : await firstLoad(opened, tabID, action.url)
        refresh(binding, tabID, opened)

        if (origin === "agent") present(tabID, shown.reveal, action.focus !== false)
        opening.move()
        stillLoading(unfinished, tabID)

        return { value: opened.state(), files: [] }
      } finally {
        openingFiles.delete(opened)
      }
    }

    const slot = selectTabSlot(machine.state, binding, action.tabID)

    if (!slot)
      throw new Error(
        "Browser tab is unavailable. Call browser.tabs.list({}) and use an existing tabID from this session; a closed tab is not replaced automatically.",
      )

    if (action.type === "tabs.focus") {
      const restricted = origin === "agent" ? acquire(action.tabID) : undefined
      await restricted?.ready
      const activities = handles.get(binding)?.activity
      const activity = activities?.get(action.tabID) ?? { agentRuns: 0 }

      recordTabFocus(activity, origin)
      activities?.set(action.tabID, activity)

      if (origin === "user") {
        handles.get(binding)?.background.delete(action.tabID)
        dispatchBinding(binding, { type: "tab.focused", tabID: action.tabID, fromStrip: true })
      }

      if (origin === "agent") {
        handles.get(binding)?.background.delete(action.tabID)
        present(action.tabID, agentTabShow(action).reveal)
      }

      return { value: restricted?.state() ?? slot.tab, files: [] }
    }

    if (action.type === "tabs.close") {
      const closing = page(binding, action.tabID)
      dispatchBinding(binding, { type: "tab.closed", tabID: action.tabID })

      if (closing) await disposals.get(closing)

      return { value: inventory(binding, origin === "agent" ? "agent" : "window"), files: [] }
    }

    const url = action.type === "navigate.path" ? await fileURL(action.path) : undefined

    if (
      action.type === "navigate" ||
      action.type === "navigate.path" ||
      action.type === "back" ||
      action.type === "forward" ||
      action.type === "reload"
    )
      handles.get(binding)?.pluginTabs.forget(action.tabID)
    const target = acquire(action.tabID)

    if (!target) throw new Error("Browser tab is unavailable. Call browser.tabs.list({}) and use an existing tabID.")

    // The same navigation as a web address, checks on the tab's generation and site included, and shown as a file is.
    if (action.type === "navigate.path" && url) {
      await target.execute({ ...command, action: { type: "navigate", tabID: action.tabID, url } }, signal, origin)
      refresh(binding, action.tabID, target)
      present(action.tabID, "tab")

      return {
        value: { path: action.path, tabID: action.tabID, url: target.state().url, tab: target.state() },
        files: [],
      }
    }

    const result = await target.execute(command, signal, origin)
    refresh(binding, action.tabID, target)

    if (origin === "agent" && action.type === "navigate") present(action.tabID, "none", false)

    return result
  }

  return {
    dispatch,
    dispatchBinding,
    perform,
    owned,
    emit,
    extensions,
    release,
    inventory,
    remoteSource,
    pagePolicy,
    page,
    load,
    create,
    extensionTab,
    announce,
    refresh,
    execute,
  }
}

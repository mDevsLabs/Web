import { untrack } from "solid-js"
import type { Browser } from "@mdevs/mai-plugin-browser/rpc"
import type { ExperimentalBrowserTab } from "@mdevs/mai-plugin/gui/browser"
import { createKeyed, type SessionRef, type SetupContext } from "@mdevs/mai-plugin/gui"
import { readHref } from "./comment"
import { commandFailure, refusalText } from "./failure"
import { type InspectEvent, type Zoom } from "./connection"
import { pageKey } from "./history/page"
import { HISTORY_ANSWER } from "./history/suggest"
import type { SessionMessageInfo } from "@mdevs/mai-client/promise"
import { syncSessionLinks } from "./session-links"
import type definition from "./index"
import { workspacePrefix } from "./remote-address"
import { type FindAction, type PromptAnswer, type Viewport } from "./ipc"
import {
  addressFocusTab,
  sessionBrowser,
  sessionEmbed,
  sessionFailure,
  sessionPending,
  sessionRegistration,
  sessionSuspended,
  sessionTabs,
  sessionUnavailable,
  tabUnnamed,
  unseenActivity,
  revealGuard,
} from "./machine"

import { createModelRuntime, type Session, type PaneHandle } from "./model-runtime"

export type Model = ReturnType<typeof createModel>

export function createModel(ctx: SetupContext<typeof definition>) {
  const {
    sessions,
    layout,
    historyClient,
    history,
    links,
    githubPRs,
    state,
    setState,
    machine,
    panes,
    setPanes,
    visiblePane,
    drives,
    registrations,
    inspectors,
    recorded,
    key,
    dispatch,
    attach,
    windowShown,
    attached,
    openable,
    available,
    tab,
    registration,
    requireBinding,
    command,
    openURL,
    canOpen,
    openFile,
    ready,
  } = createModelRuntime(ctx)

  return {
    available,
    attached,
    openable,
    ready,
    canOpen,
    openFile,
    openURL,
    async createTab(sessionKey: string, owner: string, url: string) {
      if (sessions.current()?.key !== sessionKey) throw new Error("browser.pane.notOnScreen")
      const ref = sessions.list().find((item) => item.key === sessionKey)

      if (ref?.server.compatible) attach(ref)
      dispatch({ type: "session.wake", sessionKey, takes: false })
      const target = registrations.get(sessionKey)

      if (!target) throw new Error("browser.pane.unavailable")

      return target.registration.createTab(owner, url, () => sessions.current()?.key === sessionKey)
    },
    async closeOwned(sessionKey: string, owner: string, id: ExperimentalBrowserTab) {
      dispatch({ type: "session.wake", sessionKey, takes: false })
      const target = registrations.get(sessionKey)

      if (!target) return false

      return target.registration.closeTab(owner, id)
    },
    command,
    tab,
    /** Opens a tab for the user: on `url`, or blank, whose pane then focuses the address field. */
    open(session: SessionRef, url?: string) {
      if (!available(session)) return
      // Opening the browser here takes it back from another window, which would otherwise answer the command.
      dispatch({ type: "session.wake", sessionKey: session.key, takes: true })
      dispatch({
        type: "session.command",
        sessionKey: session.key,
        action: url === undefined ? { type: "tabs.open" } : { type: "tabs.open", url },
        focusAddress: url === undefined,
      })
    },
    /** Whether the user just opened this blank tab; true once, for the pane that focuses its address. */
    opened(session: Session, tabID: Browser.TabID) {
      if (addressFocusTab(untrack(machine), session.key) !== tabID) return false
      dispatch({ type: "address.focused", sessionKey: session.key, tabID })

      return true
    },
    /** The page's presentation details, once reported by its native tab. */
    page: (session: Session, tabID: string) => state.pages[session.key]?.[tabID],
    search: (session: Session, tabID: string) => state.chrome[session.key]?.[tabID]?.find,
    reviewLink(session: SessionRef, url: string) {
      if (!available(session)) return

      if (url.length > 2048) {
        ctx.toast.show({ title: ctx.t("refused.web") })

        return Promise.resolve()
      }

      return registration(session)
        ?.reviewLink(url)
        .then((id) => {
          if (!ctx.signal.aborted && sessions.current()?.key === session.key)
            layout.open(key(id), session, { tab: "select" })
        })
    },
    notice(session: Session, tabID: string) {
      const entry = state.chrome[session.key]?.[tabID]?.notice

      if (!entry) return
      // `entry.site` is the tab's origin when main made the notice. A passkey notice's own `site` is the registrable
      // domain the import searches for; never let one stand in for the other.
      const notice = entry.notice
      const conversation = "source" in notice && notice.source === "conversation"
      const origin = conversation
        ? ctx.t("notice.conversation")
        : entry.site
          ? ctx.t("notice.site", { site: entry.site })
          : ctx.t("notice.page")

      if (notice.reason === "external" || notice.reason === "popup")
        return {
          token: entry.token,
          origin,
          opensApp: notice.action === "open",
          text:
            notice.reason === "external"
              ? ctx.t("refused.scheme", { scheme: notice.target.split(":", 1)[0] })
              : ctx.t("refused.popup"),
          target: notice.target,
          label: notice.action && ctx.t(notice.action === "copy" ? "link.copy" : "refused.open"),
        }

      // Where the system's dialog works, a new tab does; elsewhere the action brings the site's sign-in from the user's
      // own browser, which the pane opens the import for, with the site chosen only in a tab of the person's.
      // The new tab opens the origin the tab was on when main made the notice, which the button names: never the
      // agent's path, and never an address the page changed since.
      if (notice.reason === "browser.passkey.off")
        return entry.site
          ? {
              token: entry.token,
              origin,
              text: ctx.t("refused.passkey.off"),
              label: ctx.t("refused.passkey.newTab"),
              title: entry.site,
              passkey: { newTab: entry.site },
            }
          : { token: entry.token, origin, text: ctx.t("refused.passkey.off") }

      if (notice.reason === "browser.passkey" || notice.reason === "browser.passkey.agent")
        return {
          token: entry.token,
          origin,
          text: ctx.t("refused.passkey"),
          label: ctx.t("refused.passkey.import"),
          passkey: { site: notice.site, choose: notice.reason === "browser.passkey" },
        }

      return { token: entry.token, origin, text: ctx.t(refusalText(notice.reason)) }
    },
    async answerNotice(session: Session, tabID: Browser.TabID, dismiss: boolean, copy?: boolean) {
      const notice = state.chrome[session.key]?.[tabID]?.notice

      if (!notice) return
      setState("chrome", session.key, tabID, "notice", undefined)
      const target = registration(session)

      if (!target) throw new Error("browser.pane.unavailable")
      await target.notice(tabID, notice.token, dismiss, copy)
    },
    /** What the tab waits on the user for. */
    prompt: (session: Session, tabID: string) => state.chrome[session.key]?.[tabID]?.prompt,
    /**
     * A tab the pane does not show waits on the user, which its strip tab shows. The layout decides, not the
     * desktop's focused tab: Review or a file in front hides the browser's focused tab too.
     */
    asking(session: Session, tabID: string) {
      const ref = drives.get(session.key)?.ref

      return !!ref && !!state.chrome[session.key]?.[tabID]?.prompt && layout.state(key(tabID), ref) !== "visible"
    },
    unseen: (session: Session, tabID: string) => unseenActivity(machine(), session.key, tabID),
    /** The tab keeps its new-tab label until its page names itself. */
    unnamed: (session: Session, tabID: string) => tabUnnamed(machine(), session.key, tabID),
    seen: (session: Session, tabID: Browser.TabID) =>
      dispatch({ type: "activity.seen", sessionKey: session.key, tabID }),
    revealGuard: (session: Session, tabID: string) => revealGuard(machine(), session.key, tabID),
    windowShown,
    /** The pane now shows the person the tab an agent's show request selected, which starts the guard's delay. */
    revealDrawn: (session: Session, token: number) =>
      dispatch({ type: "reveal.drawn", sessionKey: session.key, token }),
    answer(session: Session, tabID: Browser.TabID, id: number, answer: PromptAnswer) {
      return registration(session)?.answer(tabID, id, answer) ?? Promise.reject(new Error("browser.pane.unavailable"))
    },
    find(session: Session, tabID: Browser.TabID, action: FindAction) {
      return registration(session)?.find(tabID, action) ?? Promise.reject(new Error("browser.pane.unavailable"))
    },
    zoom(session: Session, tabID: Browser.TabID, zoom: Zoom) {
      registration(session)?.zoom(tabID, zoom)
    },
    async setViewport(session: Session, tabID: Browser.TabID, viewport: Viewport) {
      const current = requireBinding(session)
      current.choices.set(tabID, viewport)

      return current.registration.setViewport(tabID, viewport).catch((error) => {
        if (current.choices.get(tabID) === viewport) current.choices.delete(tabID)
        throw error
      })
    },
    async toggleViewport(session: Session, tabID: Browser.TabID, open: boolean) {
      const current = requireBinding(session)

      const page = state.pages[session.key]?.[tabID]

      if (open) {
        const choice = current.choices.get(tabID)

        if (choice?.mode !== "fixed" || page?.zoom !== 1) return

        return current.registration.setViewport(tabID, choice)
      }

      // A reattached page can already have a device. Keep that choice unless a newer edit is in flight.
      if (!current.choices.has(tabID) && page?.viewport.mode === "fixed") current.choices.set(tabID, page.viewport)

      return current.registration.setViewport(tabID, { mode: "auto" })
    },
    /** The page's cookie count; undefined while the pane cannot answer. */
    site: (session: Session, tabID: Browser.TabID) => registration(session)?.site(tabID),
    binding: (session: Session) => registration(session)?.binding,
    /** Deletes the page's cookies and stored data, and reloads it. */
    clearSite: (session: Session, tabID: Browser.TabID) => registration(session)?.clearSite(tabID),
    clearCache: (session: Session, tabID: Browser.TabID, address: string) =>
      registration(session)?.clearCache(tabID, address),
    revealFile: (session: Session, tabID: Browser.TabID) => registration(session)?.reveal(tabID),
    openPage: (session: Session, tabID: Browser.TabID, expected: string) =>
      registration(session)?.openPage(tabID, expected) ?? Promise.reject(new Error("browser.pane.unavailable")),
    /** Pages the browser showed, newest first. */
    visits: () =>
      history.value.visits.filter((visit) => {
        const session = sessions.current()

        if (visit.url.startsWith("file:")) return session?.server.builtin

        if (visit.session) return visit.session === session?.key

        return (
          !visit.url.startsWith("workspace:") || (!!session?.id && visit.url.startsWith(workspacePrefix(session.id)))
        )
      }),
    /**
     * Whether there may be history to clear: the window's list has pages, or this is the desktop app, where main's
     * history may hold pages the window never listed, as imported ones.
     */
    historyClearable: () => history.value.visits.length > 0 || !!ctx.desktop,
    /**
     * Forgets every page: the window's list, and main's history with the pages imported from other browsers. Answers
     * whether main's history went, so the pane never lets the person believe it did: false when main could not clear
     * it, or cannot be reached. On the web there is no history but the window's list.
     */
    clearHistory: () => {
      recorded.clear()
      history.set({ visits: [] })
      const main = historyClient()

      if (!main) return Promise.resolve(!ctx.desktop)

      return main.clear({ signal: ctx.signal }).then(
        () => true,
        () => false,
      )
    },
    /** The person is about to type an address: main reads its history into memory ahead of the first search. */
    prepareHistory: () =>
      void historyClient()
        ?.prepare({ signal: ctx.signal })
        .catch(() => undefined),
    /**
     * The pages of main's history that match what the person typed in the address field, best first. None while main
     * is away, as on the web.
     */
    searchHistory: (query: string, signal: AbortSignal) =>
      historyClient()?.search({ query, limit: HISTORY_ANSWER }, { signal: AbortSignal.any([ctx.signal, signal]) }) ??
      Promise.resolve([]),
    /** Forgets one page, as the person asked from the address field's suggestions. */
    forgetPage: (url: string) => {
      const key = pageKey(url)

      history.set({
        visits: history.value.visits.filter((visit) => visit.url !== url && (!key || pageKey(visit.url) !== key)),
      })
      void historyClient()
        ?.remove({ url }, { signal: ctx.signal })
        .catch(() => undefined)
    },
    pending: (session: SessionRef) => sessionPending(machine(), session),
    /** The browser could not open and has no tabs to show: the pane says so and offers `retry`. */
    unavailable: (session: Session) => sessionUnavailable(machine(), session.key),
    retry: (session: Session) => dispatch({ type: "session.retry", sessionKey: session.key }),
    /**
     * Tab IDs to list in the side panel: the desktop's inventory, limited to tabs stored in the strip. Until the first
     * inventory arrives, the stored tabs, so a restored selection holds; that inventory then prunes the ones it lacks.
     */
    tabs: (session: SessionRef, open: readonly string[]) => sessionTabs(machine(), session, open),
    /** Pages currently open in this session's browser, with their last reported icons. */
    openPages: (session: Session) =>
      (sessionBrowser(machine(), session.key)?.tabs ?? []).map((item) => ({
        url: item.url,
        title: item.title,
        icon: state.pages[session.key]?.[item.id]?.icon,
      })),
    /** Persisted per-session link cache. */
    sessionLinksStore: () => links.value,
    /** Incrementally caches links extracted from a session's messages. */
    syncSessionLinks: (session: SessionRef, messages: readonly SessionMessageInfo[]) => {
      const next = syncSessionLinks(links.value, session.key, messages, {
        sessionKey: session.key,
        sessionID: session.id,
        serverUrl: session.server.url,
        builtinServer: session.server.builtin,
      })

      if (next) links.set(next)
    },
    /** Cached public GitHub PR status and title, when loaded. */
    githubPR: (url: string) => githubPRs.read(url),
    /** Fetches public GitHub PR status and title into the model's TTL cache. */
    loadGitHubPR: (url: string) => githubPRs.load(url),
    /** The last failure's identity, which changes with every new one; the address field counts them as rejections. */
    error(session: Session) {
      const failure = sessionFailure(machine(), session.key)

      return failure ? `${failure.id}:${failure.code}` : undefined
    },
    /**
     * What to say above a tab's page about a command that did not work or an address the pane refused: never for a
     * load the page area explains, and only in the tab the command was for. `retry` sends the command again.
     */
    failure(session: Session, tabID: string) {
      const failure = sessionFailure(machine(), session.key)

      if (!failure) return
      const action = failure.action
      const view = commandFailure(failure.code, action?.type)

      if (view.surface === "none" || (action && "tabID" in action && action.tabID !== tabID)) return

      return {
        id: failure.id,
        text: ctx.t(view.text),
        lasting: view.lasting,
        retry: view.retry && action ? () => command(session, action) : undefined,
      }
    },
    dismissFailure: (session: Session, id: number) =>
      dispatch({ type: "failure.dismissed", sessionKey: session.key, id }),
    suspended: (session: Session) => sessionSuspended(machine(), session.key),
    /** The host embed of a tab's page, once main created the page. */
    embed: (session: Session, tabID: string) => sessionEmbed(machine(), session.key, tabID),
    /**
     * Creates a restored tab's page, which then reports its embed. Holds for the caller's scope: a new registration,
     * e.g. after a suspension, has no page for the tab and loads it again.
     */
    load(session: Session, tabID: Browser.TabID) {
      createKeyed(
        () => sessionRegistration(machine(), session.key),
        () => registration(session)?.load(tabID),
      )
    },
    closeTab(session: Session, tabID: string) {
      const item = tab(session, tabID)

      if (item) return command(session, { type: "tabs.close", tabID: item.id })
      // A tab drawn from the saved state, which the desktop has not reported yet: its attachment remembers the close.
      const ref = sessions.list().find((entry) => entry.key === session.key)

      if (ref?.server.compatible) attach(ref)
      dispatch({ type: "strip.tab.closed", sessionKey: session.key, tabID })
    },
    /** Closes a tab through the strip, as its close button does, so ⌘⇧T can reopen it. */
    close(session: SessionRef, tabID: string) {
      if (layout.state(key(tabID), session) === "closed") return this.closeTab(session, tabID)
      layout.close(key(tabID), session)
    },
    /** The strip selected a tab. `restored` is the selection it mounted with, not the person's choice. */
    focusTab(session: Session, tabID: string, restored: boolean) {
      const item = tab(session, tabID)

      if (!item) {
        // A tab drawn from the saved state, which the desktop has not reported yet. The desktop restores the tab it
        // had in front by itself, so only the person's pick of one waits for it.
        if (!restored) dispatch({ type: "strip.tab.selected", sessionKey: session.key, tabID })

        return
      }

      dispatch({ type: "activity.seen", sessionKey: session.key, tabID: item.id })

      if (item.id !== sessionBrowser(machine(), session.key)?.focusedTabID)
        command(session, { type: "tabs.focus", tabID: item.id })
    },
    /** The page's element picker starting, stopping, or picking an element. */
    onInspect(session: Session, listener: (event: InspectEvent) => void) {
      const set = inspectors.get(session.key) ?? new Set()
      set.add(listener)
      inspectors.set(session.key, set)

      return () => {
        set.delete(listener)

        if (!set.size) inspectors.delete(session.key)
      }
    },
    inspect(session: Session, tabID: Browser.TabID, enabled: boolean) {
      registration(session)?.inspect(tabID, enabled)
    },
    /** Flashes a picked element, or clears any highlight when ref is omitted. */
    highlight(session: Session, tabID: Browser.TabID, ref?: Browser.Ref) {
      registration(session)?.highlight(tabID, ref)
    },
    /** Shows the browser tab a comment names and flashes its element while the page still has it. */
    reveal(session: SessionRef, href: string) {
      const target = readHref(href)
      const item = target && tab(session, target.tabID)

      if (!item) return
      layout.open(key(item.id), session, { tab: "select" })

      if (target.ref) registration(session)?.highlight(item.id, target.ref)
    },
    pane: () => visiblePane() ?? panes()[0],
    mount(handle: PaneHandle) {
      setPanes((list) => [handle, ...list])

      return () => setPanes((list) => list.filter((item) => item !== handle))
    },
  }
}

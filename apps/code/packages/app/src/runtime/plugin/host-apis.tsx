import {
  batch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  getOwner,
  onCleanup,
  runWithOwner,
  untrack,
  type Accessor,
} from "solid-js"
import { useTheme } from "@mdevs/mai-ui/theme/context"
import { base64Encode } from "@mdevs/mai-util/encode"
import { uuid } from "@mdevs/mai-util/uuid"
import {
  type MountedSession,
  type NotifyOptions,
  type NotifyResult,
  type PanelSidebar,
  type PanelState,
  type ServerRef,
  type SessionRef,
  type SessionScreen,
  type ShellTab,
  type Tabs,
} from "@mdevs/mai-plugin/gui"
import { BuiltinPanel, BuiltinPromptGate, type BuiltinOpenOptions } from "@mdevs/mai-plugin/gui/builtin"
import { usePlatform } from "@/runtime/platform/platform"
import { same } from "@/runtime/persistence/equality"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerIncompatible } from "@/runtime/server/health-machine"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope"
import { findSessionTab, tabKey, useTabs, type Tab } from "@/shell/tabs/tabs"
import { openNotificationSession } from "@/shell/notifications/notification"
import { playSoundById } from "@/shell/notifications/sound"
import { useCurrentRoute, useLayout } from "@/shell/state/layout"
import { sessionPaneTab, sessionTabPane, type SessionPane } from "@/shell/state/session-tabs"
import { terminalFontFamily, useSettings } from "@/settings/model"
import { useSettingsSurface } from "@/settings/surface"
import { useCommand } from "@/shell/commands/command"
import { useIsRouting, useLocation } from "@solidjs/router"
import { closedEntry, createClosedTabs } from "./closed-tabs"
import {
  createProjectRequestState,
  createSideRegionState,
  selectPanelState,
  selectWaitingProjectServer,
  transitionProjectRequest,
  transitionSideRegion,
  type ProjectRequestEvent,
  type SideRegionEvent,
} from "./host-layout-machine"
import { usePluginHost } from "./host"
import { createLocatedWrites } from "./located"
import { settlePromptGates } from "./prompt-gate"
import { createSessionPanelMenu } from "./panel-menu"
import type { Region } from "./panels"
import type { Attached, HostApis } from "./host-apis-core"

export { createHostApis, PluginAttachmentProvider, usePluginAttachment, type HostApis } from "./host-apis-core"

/** Builds the session and layout attachment before readiness; its `attach` connects HostApis as the routes render. */
export function createPluginAttachment(apis: HostApis) {
  const global = useGlobal()
  const tabs = useTabs()
  const layout = useLayout()
  const route = useCurrentRoute()
  const settings = useSettings()
  const surface = useSettingsSurface()
  const host = usePluginHost()
  const command = useCommand()
  const location = useLocation()
  const platform = usePlatform()
  const theme = useTheme()
  const menu = createSessionPanelMenu()
  // The mounted session screen, from its first render, and its object for the session it routes once it has mounted;
  // one screen is mounted at a time.
  const [screen, setScreen] = createSignal<SessionScreen>()
  const [routedView, setRoutedView] = createSignal<Accessor<MountedSession>>()
  const refs = new Map<string, SessionRef>()

  const connection = (id: string) => global.servers.list().find((item) => ServerConnection.key(item) === id)
  const servers = useServers()

  // One ref per server id. A restarted server (e.g. an updated WSL server) gets a new controller under the same id,
  // so the ref follows the live controller instead of the one it was created with.
  const owner = getOwner()
  const serverRefs = new Map<string, ServerRef>()

  const server = (id: string): ServerRef | undefined => {
    if (!connection(id)) return
    const existing = serverRefs.get(id)

    if (existing) return existing
    const key = ServerConnection.Key.make(id)
    const first = global.serverCtx(key)

    // A server that rejected our credentials before this window used it has no controller to hand out yet.
    if (!first) return

    // The SDK types `client` and `data` as always present, so while the server signs in again the ref keeps the last
    // controller; `connected` reads the live one.
    const live = runWithOwner(owner, () =>
      createMemo<ServerCtx>((previous) => global.serverCtx(key) ?? previous, first),
    )!

    // What the app's server list already says, without a controller.
    const listed = () => connection(id) ?? live().sdk.server

    const ref: ServerRef = {
      id,
      get name() {
        return servers.label(listed()) || id
      },
      get url() {
        return live().sdk.url
      },
      get password() {
        return live().sdk.http.password
      },
      get client() {
        return live().sdk.api
      },
      get data() {
        return live().data
      },
      get local() {
        return servers.local(listed())
      },
      get builtin() {
        return ServerConnection.builtin(listed())
      },
      get compatible() {
        return !isServerIncompatible(global.servers.health[key])
      },
      get connected() {
        return global.serverCtx(key)?.sdk.connection.status() === "connected"
      },
    }

    serverRefs.set(id, ref)

    return ref
  }

  const sessions = createMemo(() => {
    const owned = new Set(tabs.store.filter((tab) => tab.type === "session").map(tabKey))
    Array.from(refs).forEach(([key, ref]) => {
      if (!owned.has(ref.tab)) refs.delete(key)
    })
    tabs.store.forEach((tab) => {
      if (tab.type !== "session") return
      const target = server(tab.server)

      if (!target) return
      Array.from(new Set([tab.sessionId, tab.routeSessionId ?? tab.sessionId])).forEach((id) => {
        const key = `${tab.server}\n${id}`

        if (refs.has(key)) return
        refs.set(key, {
          key,
          id,
          tab: tabKey(tab),
          server: target,
          get pending() {
            return target.data.session.creating(id)
          },
          get location() {
            return target.data.session.get(id)?.location
          },
        })
      })
    })

    return Array.from(refs.values())
  })

  const routed = createMemo(() => {
    const value = route()

    return value.type === "session" ? `${value.server}\n${value.sessionId}` : undefined
  })

  const current = createMemo(() => {
    const key = routed()
    const view = routedView()?.()

    return key && view?.key === key ? view : undefined
  })

  const scope = (id: string) => {
    if (!connection(id)) throw new Error(`Server ${id} is unavailable`)

    return servers.scope(ServerConnection.Key.make(id))
  }

  // The ref outlives the route that made it, so its root comes from the tab that owns it rather than its routed ID.
  const panelSessionID = (session: SessionRef) => {
    const tab = tabs.store.find((item) => tabKey(item) === session.tab)

    return tab?.type === "session" ? tab.sessionId : session.id
  }

  // The registry's scope is pure: an unlisted server's sessions (e.g. a stopped WSL server, whose tabs stay open) keep
  // their key, and no server controller starts for it. A child session the tab routes to shares its root session's
  // panels, so both go by the root's key.
  const stateKey = (session: SessionRef) => {
    const location = session.location

    if (!location) return

    return SessionStateKey.from(
      servers.scope(ServerConnection.Key.make(session.server.id)),
      SessionRouteKey.fromRoute(base64Encode(location.directory), panelSessionID(session)),
    )
  }

  // Each session's layout key, kept while its location is unknown (e.g. after the server re-authenticates).
  const stateKeys = createMemo<ReadonlyMap<string, string>>(
    (previous) =>
      new Map(
        sessions().flatMap((session) => {
          const value = stateKey(session) ?? previous.get(session.key)

          return value ? [[session.key, value] as const] : []
        }),
      ),
    new Map(),
  )

  // The strip is stored per directory, so a session that moves copies its strip to its new key: its tabs look the same
  // before and after the move. Synchronous, so no region renders the new key before the copy lands. A layout write
  // before desktop layout storage loads would stop it loading, so `lastKeys` keeps each session's first key until then.
  const lastKeys = new Map<string, string>()
  createComputed(() => {
    const next = stateKeys()
    Array.from(lastKeys.keys()).forEach((key) => {
      if (!next.has(key)) lastKeys.delete(key)
    })
    next.forEach((to, key) => {
      if (!lastKeys.has(key)) lastKeys.set(key, to)
    })

    if (!layout.ready()) return
    next.forEach((to, key) => {
      const from = lastKeys.get(key)

      if (!from || from === to) return
      layout.panel.copy(from, to)
      lastKeys.set(key, to)
    })
  })

  const shellTab = (session: SessionRef) =>
    findSessionTab(tabs.store, ServerConnection.Key.make(session.server.id), session.id)

  const sideOpened = (session: SessionRef) => !!tabs.region(shellTab(session), "side")

  // The side and split panes show with the side region; the bottom pane until the user hides it.
  const paneOpened = (session: SessionRef, pane: SessionPane) =>
    pane === "bottom" ? tabs.region(shellTab(session), "bottom", true) : sideOpened(session)

  // Shows the pane a stored tab landed in.
  const reveal = (session: SessionRef, value: string, key: string) =>
    tabs.setRegion(
      shellTab(session),
      sessionTabPane(layout.panel.state(value), key) === "bottom" ? "bottom" : "side",
      true,
    )

  // The keys a session tab's sessions go by: the session it shows and the one it routes.
  const tabSessions = (tab: Tab) =>
    tab.type === "session"
      ? [`${tab.server}\n${tab.sessionId}`, `${tab.server}\n${tab.routeSessionId ?? tab.sessionId}`]
      : []

  // Who each open side region belongs to: the panel whose `Layout.toggle` opened it, or the user. Read straight from
  // the shell tabs, so a session missing from `sessions()` (e.g. while its server signs in again) keeps its owner.
  const sideRegion = { state: createSideRegionState() }

  const dispatchSide = (event: SideRegionEvent) => {
    const next = transitionSideRegion(sideRegion.state, event)

    sideRegion.state = next.state
    next.effects.forEach((effect) =>
      tabs.setRegion(
        tabs.store.find((tab) => tabSessions(tab).includes(effect.session)),
        "side",
        false,
      ),
    )
  }

  createComputed(() => {
    const opened = new Set(tabs.store.flatMap((tab) => (tabs.region(tab, "side") ? tabSessions(tab) : [])))

    untrack(() => dispatchSide({ type: "sync", opened }))
  })

  // Keys are `${plugin}:${tab id}`.
  const provider = (key: string) => {
    const plugin = key.slice(0, key.indexOf(":"))

    return host.items(BuiltinPanel).find((item) => item.plugin === plugin)
  }

  const mountedSession = (session: SessionRef) => {
    const view = current()

    return view?.key === session.key ? view : undefined
  }

  // The side tabs a mounted session lists right now, plus `adding` as if it were stored; unmounted sessions have none.
  const listed = (session: SessionRef, value: string, adding?: string) => {
    const view = mountedSession(session)
    const currentScreen = screen()

    if (!view || !currentScreen) return []
    const all = layout.panel.state(value).all
    const stored = adding && !all.includes(adding) ? [...all, adding] : all

    return untrack(() =>
      host
        .items(BuiltinPanel)
        .filter((item) => item.value.region === "side")
        .flatMap((item) => {
          const prefix = `${item.plugin}:`
          const open = stored.flatMap((key) => (key.startsWith(prefix) ? [key.slice(prefix.length)] : []))

          return item.value
            .list({
              get session() {
                return mountedSession(session) ?? view
              },
              screen: currentScreen,
              open,
            })
            .map((tab) => ({ key: `${prefix}${tab.id}`, tab }))
        }),
    )
  }

  // Writes made before a session's location is known wait for it rather than being dropped. A session's writes run in
  // call order: one made while earlier ones wait, or by one of them, joins the end.
  const located = createLocatedWrites()

  const withLocated = (session: SessionRef, run: (value: string) => void) =>
    located.hold(session, () => {
      const value = stateKey(session)

      if (value) run(value)
    })

  // Kept per session beside its strip, so the new tab view still lists them after a reload.
  const closed = createClosedTabs({
    list(session) {
      const value = stateKey(session)

      return value ? layout.panel.closed(value) : []
    },
    write(session, entries) {
      const value = stateKey(session)

      if (value) layout.panel.setClosed(value, entries)
    },
  })

  // Opens a tab in the session's located strip `value`, and records whether that opened the side region for it.
  const openAt = (
    key: string,
    session: SessionRef,
    value: string,
    options: BuiltinOpenOptions | undefined,
    via: "open" | "toggle",
  ) => {
    const wasOpen = sideOpened(session)

    batch(() => {
      place(key, session, value, options)
      dispatchSide({
        type: "panel.opened",
        session: session.key,
        key,
        via,
        placement: options?.tab ?? "open",
        wasOpen,
        nowOpen: sideOpened(session),
      })
    })
  }

  // Opening the tab a pane already selects changes no selection, so a New tab view over it would stay. The region
  // hears of the open before the write, while the pane's selection is still the one on screen, and replaces that view
  // as a tab that becomes the selection does.
  const uncover = (session: SessionRef, key: string) => {
    if (mountedSession(session)) region()?.opening(key)
  }

  const place = (key: string, session: SessionRef, value: string, options: BuiltinOpenOptions | undefined) => {
    const placement = options?.tab ?? "open"

    // An append adds the tab quietly: no selection, no region change, no preview replacement.
    if (placement === "append") return layout.panel.append(value, key, options?.after)

    // A select keeps the narrow-screen view, as a background open does, and shows the tab's pane too.
    if (placement === "select")
      return batch(() => {
        uncover(session, key)
        layout.panel.append(value, key, options?.after)
        layout.panel.focus(value, key)
        reveal(session, value, key)
      })
    // Lists the opened tab too, so its own fields apply before it is stored. The next preview replaces a transient tab.
    const known = listed(session, value, key)
    const transient = new Set(known.flatMap((entry) => (entry.tab.transient ? [entry.key] : [])))
    const first = known.some((entry) => entry.key === key && entry.tab.first)
    batch(() => {
      uncover(session, key)

      // Pinned tabs are listed without being stored; opening one only selects it.
      if (known.some((entry) => entry.key === key && entry.tab.pinned)) layout.panel.focus(value, key)
      else if (placement === "preview") layout.panel.preview(value, key, transient)
      else layout.panel.open(value, key, transient, first)

      reveal(session, value, key)
    })
  }

  const open = (key: string, session: SessionRef, options?: BuiltinOpenOptions) =>
    withLocated(session, (value) => openAt(key, session, value, options, "open"))

  const closeAt = (key: string, session: SessionRef, value: string) => {
    const item = provider(key)
    const tab = listed(session, value).find((entry) => entry.key === key)?.tab
    const all = layout.panel.state(value).all
    const view = mountedSession(session)
    const currentScreen = screen()

    const entry =
      view &&
      tab &&
      currentScreen &&
      item &&
      closedEntry(key, item.value, { tab, session: view, screen: currentScreen })

    if (entry) closed.push(session, entry)
    batch(() => {
      layout.panel.close(value, key)

      // Closing the last tab closes the side region, which opens with a new tab next time.
      if (all.length === 1 && all[0] === key) tabs.setRegion(shellTab(session), "side", false)
    })

    if (view && tab && currentScreen) item?.value.close?.({ tab, session: view, screen: currentScreen })
  }

  const close = (key: string, session: SessionRef) => withLocated(session, (value) => closeAt(key, session, value))

  // The routed session's side region, which knows the fallback selection the stored state lacks.
  const [region, setRegion] = createSignal<Region>()
  // The session screen's inner sidebar preference, which its side panels share.
  const [sidebar, setSidebar] = createSignal<PanelSidebar>()

  const opened = createMemo(
    () => Array.from(new Set((region()?.entries() ?? []).flatMap((entry) => entry.tab.file ?? []))),
    [],
    { equals: same },
  )

  const state = (key: string, session: SessionRef): PanelState => {
    const value = stateKey(session)

    if (!value) return "closed"
    const panel = layout.panel.state(value)
    const mounted = mountedSession(session) ? region() : undefined
    const pane = mounted ? mounted.paneOf(key) : sessionTabPane(panel, key)
    const shown = mounted ? mounted.pane(pane).active() : sessionPaneTab(panel, pane)

    return selectPanelState({
      stored: panel.all.includes(key),
      selected: shown === key,
      covered: !!mounted?.newTab(pane),
      paneOpen: paneOpened(session, pane),
    })
  }

  const hide = (key: string, session: SessionRef) =>
    withLocated(session, (value) => {
      if (state(key, session) !== "visible") return
      const pane = mountedSession(session) ? region()?.paneOf(key) : sessionTabPane(layout.panel.state(value), key)
      tabs.setRegion(shellTab(session), pane === "bottom" ? "bottom" : "side", false)
    })

  // An open-project request waits until its server is listed (e.g. an SSH server that just connected), for at most
  // `PROJECT_REQUEST_TTL_MS`; a newer request replaces it.
  const picker = useDirectoryPicker()
  const [projectState, setProjectState] = createSignal(createProjectRequestState())
  let projectTimer: ReturnType<typeof setTimeout> | undefined

  const listedServer = (id: string) => servers.list.find((conn) => ServerConnection.key(conn) === id)

  const dispatchProject = (event: ProjectRequestEvent) => {
    const next = transitionProjectRequest(untrack(projectState), event)

    setProjectState(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "cancel.expire") return clearTimeout(projectTimer)

      if (effect.type === "schedule.expire")
        return void (projectTimer = setTimeout(
          () => dispatchProject({ type: "expire", attempt: effect.attempt }),
          effect.timeoutMs,
        ))
      const server = untrack(() => listedServer(effect.server))

      if (!server) return
      untrack(() =>
        picker({
          server,
          title: effect.title,
          onSelect: (value) => {
            const directory = Array.isArray(value) ? value[0] : value

            if (!directory) return
            const key = ServerConnection.key(server)
            void global.serverCtx(key)?.projects.add(directory)
            void tabs.newDraft({ server: key, directory })
          },
        }),
      )
    })
  }

  createEffect(() => {
    const server = selectWaitingProjectServer(projectState())

    if (server && listedServer(server)) untrack(() => dispatchProject({ type: "server.listed", server }))
  })

  if (owner)
    onCleanup(() => {
      dispatchProject({ type: "disposed" })
    })

  const toggle = (key: string, session: SessionRef) =>
    withLocated(session, (value) => {
      if (state(key, session) !== "visible") return openAt(key, session, value, undefined, "toggle")

      batch(() => {
        closeAt(key, session, value)
        dispatchSide({
          type: "panel.closed",
          session: session.key,
          key,
          empty: layout.panel.state(value).all.length === 0,
        })
      })
    })

  const setScroll = (session: SessionRef, key: string, next: { readonly x: number; readonly y: number }) =>
    withLocated(session, (value) => layout.panel.setScroll(value, key, next))

  // The tab the route shows: a session's, a draft's, or none (Home, Settings).
  const routedTab = () => {
    const value = route()

    if (value.type === "session") return findSessionTab(tabs.store, value.server, value.sessionId)

    if (value.type !== "draft") return

    return tabs.store.find((tab) => tab.type === "draft" && tab.draftID === value.draftID)
  }

  const shellTabs = createMemo((): readonly ShellTab[] => {
    const refs = new Map(sessions().map((ref) => [ref.key, ref]))
    const active = routedTab()

    return tabs.store.map((tab) => ({
      key: tabKey(tab),
      session: tab.type === "session" ? refs.get(`${tab.server}\n${tab.sessionId}`) : undefined,
      active: tab === active,
    }))
  })

  const findTab = (key: string) => tabs.store.find((tab) => tabKey(tab) === key)

  // Opens a session as the session list and the app's notifications do; an unlisted server opens nothing.
  const openSession: Tabs["open"] = (session, options) => {
    const conn = servers.list.find((item) => ServerConnection.key(item) === session.server)

    if (!conn) return
    const key = ServerConnection.key(conn)
    const shown = findSessionTab(tabs.store, key, session.id)

    // A tab that already routes the session, e.g. a subagent opened from its parent's tab, keeps its route.
    if (shown?.type === "session" && shown.routeSessionId === session.id) {
      if (options?.focus) tabs.select(shown)

      return
    }

    if (!options?.focus) return void tabs.addSessionTab({ server: key, sessionId: session.id })
    openNotificationSession(tabs, key, session.id)
  }

  const shell: Tabs = {
    list: shellTabs,
    open: openSession,
    focus(key) {
      const tab = findTab(key)

      if (tab) tabs.select(tab)
    },
    move(key, index) {
      const keys = tabs.store.map(tabKey).filter((item) => item !== key)

      if (keys.length === tabs.store.length) return
      const at = Math.min(Math.max(0, Math.trunc(index)), keys.length)
      tabs.reorder([...keys.slice(0, at), key, ...keys.slice(at)])
    },
    close(key) {
      const index = tabs.store.findIndex((tab) => tabKey(tab) === key)

      if (index !== -1) tabs.closeTab(index)
    },
  }

  // Runs a command as the palette does; a listed but disabled command does not run.
  const run = (id: string) => {
    const option = untrack(() => command.options.find((item) => item.id === id))

    if (!option?.onSelect || option.disabled) return false
    const select = option.onSelect
    void Promise.try(() => select("palette")).catch((cause: unknown) => console.error("[plugin]", cause))

    return true
  }

  // Follows the user's settings for the app's own notifications: Agent, or Errors for `error`. The coordinator shows a
  // keyed notification once across windows, and only while none of them has focus.
  const notify = async (plugin: string, options: NotifyOptions): Promise<NotifyResult> => {
    const error = options.variant === "error"

    const allowed = untrack(() => ({
      notification: error ? settings.notifications.errors() : settings.notifications.agent(),
      sound: options.sound !== false && (error ? settings.sounds.errorsEnabled() : settings.sounds.agentEnabled()),
      id: error ? settings.sounds.errors() : settings.sounds.agent(),
    }))

    const key = `plugin:${plugin}\0${options.id ?? uuid()}`
    const result = { notification: false, sound: false }
    const session = options.session

    if (session) {
      await global.sessionPreferences.ready.promise

      const root =
        global.serverCtx(ServerConnection.Key.make(session.server))?.data.session.root(session.id) ?? session.id

      if (
        global.sessionPreferences.muted(session.server, session.id) ||
        global.sessionPreferences.muted(session.server, root)
      )
        return result
    }

    await Promise.allSettled([
      allowed.sound &&
        global.notifications.sound(key, () => {
          result.sound = true

          return playSoundById(allowed.id)
        }),
      allowed.notification &&
        global.notifications.system(key, () => {
          result.notification = true

          return platform.notify(
            options.title,
            options.message,
            session && (() => openSession(session, { focus: true })),
          )
        }),
    ])

    return result
  }

  const mounted: Attached = {
    sessions,
    current,
    tabs: shell,
    run,
    notify,
    mode: theme.mode,
    screen,
    scope,
    scoped: layout.sessionState.track,
    project: (server, title) =>
      dispatchProject({ type: "request", server, title, listed: !!untrack(() => listedServer(server)) }),
    draft: (input) => {
      const server = servers.list.find((conn) => ServerConnection.key(conn) === input.server)

      if (server) void tabs.newDraft({ server: ServerConnection.key(server), directory: input.directory }, input.prompt)
    },
    command: (id) => void run(id),
    font: () => terminalFontFamily(settings.appearance.terminalFont()),
    routing: useIsRouting(),
    path: () => `${location.pathname}${location.search}`,
    keybind: command.keybindParts,
    matches: command.matches,
    servers: () => global.servers.list().map(ServerConnection.key),
    server,
    // SAFETY: a plugin names a page it contributed through `SettingsPage`, which settings lists as a plugin tab.
    settings: (page) => surface.open(page as Parameters<typeof surface.open>[0]),
    layout: {
      ready: layout.ready,
      open,
      close,
      toggle,
      hide,
      state,
      stored(plugin, session) {
        const value = stateKey(session)

        if (!value) return []
        const prefix = `${plugin}:`

        return layout.panel
          .state(value)
          .all.flatMap((key) => (key.startsWith(prefix) ? [key.slice(prefix.length)] : []))
      },
      side: {
        opened: sideOpened,
        toggle: (session) => tabs.setRegion(shellTab(session), "side", !sideOpened(session)),
        menu,
        width: layout.panelWidth.get,
        resize: layout.panelWidth.set,
      },
      // Open is the stored preference's default, which holds until a session screen shows the preference.
      sidebar: { opened: () => sidebar()?.opened() ?? true },
      scroll: {
        get(session, key) {
          const value = stateKey(session)

          return value ? layout.panel.scroll(value, key) : undefined
        },
        set: setScroll,
      },
    },
  }

  return {
    /**
     * Mounts the interface for the HostApis; returns its detach. Called as the routes first render, which waits for
     * every plugin to settle, so writes and dialogs made before then apply after that render.
     */
    attach: () => apis.attach(mounted),
    /** The routed `MountedSession`. */
    current,
    /**
     * What a send to a session waits for before its request goes out: the `BuiltinPromptGate` of every plugin that
     * ships with the app, which prepares the session for its next step. A session no open tab owns has no gate.
     */
    ready(server: string, sessionID: string) {
      const session = untrack(sessions).find((item) => item.key === `${server}\n${sessionID}`)

      if (!session) return Promise.resolve()

      return settlePromptGates(
        untrack(() => host.items(BuiltinPromptGate)),
        host.builtin,
        session,
      )
    },
    closed,
    /** Opens and selects a side tab by key, as a reopened closed tab comes back. */
    openTab: (key: string, session: SessionRef) => open(key, session, { tab: "select" }),
    region(value: Region) {
      setRegion(() => value)

      return () => {
        if (region() === value) setRegion(undefined)
      }
    },
    /** The session screen's inner sidebar preference, which `Layout.sidebar` reads. */
    sidebar(value: PanelSidebar) {
      setSidebar(() => value)

      return () => {
        if (sidebar() === value) setSidebar(undefined)
      }
    },
    /** Workspace files the routed session's side tabs show, in strip order, and the selected one. */
    files: {
      opened,
      active: () => region()?.selected()?.tab.file,
    },
    /** A screen started rendering: `Screen.current` returns it only while its session matches the route. */
    screen(value: SessionScreen) {
      setScreen(() => value)

      return () => {
        if (screen() === value) setScreen(undefined)
      }
    },
    /** A session screen mounted: `Sessions.current` reads its object for the routed session. */
    mount(view: Accessor<MountedSession>) {
      setRoutedView(() => view)

      return () => {
        if (routedView() === view) setRoutedView(undefined)
      }
    },
    /** Starts loading every plugin's declared session stores for a session the screen routes. */
    preload(view: MountedSession) {
      untrack(() => host.preload(view))
    },
  }
}

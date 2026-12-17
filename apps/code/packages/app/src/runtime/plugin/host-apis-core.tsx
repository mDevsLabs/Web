import {
  batch,
  createMemo,
  createSignal,
  getOwner,
  on,
  onCleanup,
  runWithOwner,
  untrack,
  type Accessor,
} from "solid-js"
import { createStore, produce, type Store } from "solid-js/store"
import type { Schema } from "effect"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { toaster } from "@mdevs/mai-ui/toast"
import { writeClipboard } from "@mdevs/mai-session-ui/copy"
import { base64Encode } from "@mdevs/mai-util/encode"
import {
  type App,
  type Layout,
  type MountedSession,
  type NotifyOptions,
  type NotifyResult,
  type ServerRef,
  type SessionRef,
  type SessionScreen,
  type Storage,
  type StorageScope,
  type Tabs,
} from "@mdevs/mai-plugin/gui"
import { type BuiltinOpenOptions, type BuiltinStoreFrom, type BuiltinStoreOptions } from "@mdevs/mai-plugin/gui/builtin"
import { usePlatform } from "@/runtime/platform/platform"
import { startDragOut } from "@/runtime/platform/drag-out"
import { Persist, persisted, removePersisted } from "@/runtime/persistence/storage"
import { SessionRouteKey, SessionStateKey, type ServerScope } from "@/runtime/server/scope"
import { showToast } from "@/shell/notifications/toast"
import { terminalFontFamily } from "@/settings/model"
import { fitsSidePane } from "@/session/session-panel-width"
import { formatKeybindParts } from "@/shell/commands/command"
import { createMediaQuery } from "@solid-primitives/media"
import { useLanguage } from "@/runtime/i18n/language"
import {
  createHostApiAttachState,
  selectAttachAttempt,
  selectAttached,
  selectDraining,
  transitionHostApiAttach,
  type HostApiAttachEvent,
} from "./attach-machine"
import { panelsMoving } from "@/shell/panel-motion"
import { createEmbeds } from "./embeds"
import { type HostApiFactories } from "./host"
import { createLocatedWrites } from "./located"
import {
  deferredHandle,
  globalStoreTarget,
  persistedHandle,
  renamedFrom,
  renamedStoreName,
  storeImports,
  storeName,
} from "./stores"
import { ui } from "./ui"

export type Attached = {
  sessions: Accessor<readonly SessionRef[]>
  current: Accessor<MountedSession | undefined>
  tabs: Tabs
  screen: Accessor<SessionScreen | undefined>
  scope: (server: string) => ServerScope
  /** Records a session-scoped store so layout pruning drops it with the session. */
  scoped: (name: string) => void
  layout: Omit<Layout, "narrow" | "settings" | "project" | "draft" | "command" | "stored" | "side" | "open"> & {
    open(key: string, session: SessionRef, options?: BuiltinOpenOptions): void
    stored(plugin: string, session: SessionRef): readonly string[]
    /** `width` and `resize` take the panel's host key, `${plugin}:${panel id}`. */
    side: Layout["side"]
  }
  settings: (page?: string) => void
  project: (server: string, title: string) => void
  draft: Layout["draft"]
  command: (id: string) => void
  run: (id: string) => boolean
  notify: (plugin: string, options: NotifyOptions) => Promise<NotifyResult>
  font: Accessor<string>
  mode: Accessor<"light" | "dark">
  routing: Accessor<boolean>
  path: Accessor<string>
  keybind: (command: string) => readonly string[]
  matches: (command: string, event: KeyboardEvent) => boolean
  servers: Accessor<readonly string[]>
  server: (id: string) => ServerRef | undefined
}

/**
 * HostApis the host owns. Session and layout attach once the app interface mounts; until then their reads return
 * their documented defaults and their writes wait, then apply in call order.
 */
export function createHostApis() {
  const platform = usePlatform()
  const dialog = useDialog()
  const language = useLanguage()
  const narrow = () => false
  const systemDark = createMediaQuery("(prefers-color-scheme: dark)")
  // A plain signal: the interface holds live functions and SDK clients, which a store would wrap in proxies.
  const [attachState, setAttachState] = createSignal(createHostApiAttachState<Attached>())
  // A memo, so readers rerun when the interface mounts or detaches, not on every queued write.
  const attached = createMemo(() => selectAttached(attachState()))
  const removed = new Set<(value: { server: string; directory: string }) => void>()
  const memory = new Map<string, ReturnType<Storage["memory"]>>()
  const current = () => attached()
  // Removals of a session's store wait for its location, as layout writes do.
  const located = createLocatedWrites()

  const dispatchAttach = (event: HostApiAttachEvent<Attached>) => {
    const next = transitionHostApiAttach(untrack(attachState), event)

    setAttachState(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "schedule.drain") return queueMicrotask(() => drain(effect.attempt))

      if (effect.type === "drop") return effect.items.forEach((item) => item.onDrop?.())

      // Promise.try runs each write synchronously and isolates a throw, such as an unlisted server, from the later ones.
      void Promise.try(() => effect.run(effect.attached)).catch((cause: unknown) => console.error("[plugin]", cause))
    })

    return next.queued
  }

  // Each step takes the next write off the queue before running it, so a throw cannot stall the writes behind it.
  const drain = (attempt: number) =>
    batch(() => {
      while (selectDraining(untrack(attachState), attempt)) dispatchAttach({ type: "drain.next", attempt })
    })

  // Runs a write now when the interface is mounted and nothing waits before it; otherwise once it mounts. Returns a
  // cancel for a write that waits; `onDrop` runs instead of the write when it is dropped.
  const write = (run: (value: Attached) => void, onDrop?: () => void) => {
    const id = dispatchAttach({ type: "write", run, onDrop })

    return () => {
      if (id !== undefined) dispatchAttach({ type: "cancel", id })
    }
  }

  // Writes still waiting when the plugin root goes away are dropped.
  if (getOwner()) onCleanup(() => dispatchAttach({ type: "disposed" }))

  const embeds = createEmbeds({
    bridge: platform.plugins,
    zoom: () => platform.webviewZoom?.() ?? 1,
    dialog: () => !!dialog.active,
    moving: panelsMoving,
  })

  // A server or session store's key needs the server's scope, which the mounted interface provides.
  const target = (
    plugin: string,
    key: string,
    scope: Exclude<StorageScope, "global">,
    from: BuiltinStoreFrom | readonly BuiltinStoreFrom[] | undefined,
    builtin: boolean,
    connected: Attached,
  ) => {
    const name = storeName(plugin, key)
    const renamed = renamedStoreName(plugin, key)
    // Only a built-in stored values before the rename.
    const older = (at: { readonly storage?: string; readonly key: string }) => (builtin ? [renamedFrom(at)] : [])

    if ("session" in scope) {
      const location = scope.session.location

      if (!location) throw new Error("Session storage requires a session location")
      // Pruning a session drops its value under both names.
      connected.scoped(name)
      connected.scoped(renamed)
      const server = connected.scope(scope.session.server.id)
      const directory = base64Encode(location.directory)
      const session = SessionStateKey.from(server, SessionRouteKey.fromRoute(directory, scope.session.id))
      const at = (store: string) => Persist.serverSession(server, directory, scope.session.id, store)

      return { ...at(name), copyFrom: [...older(at(renamed)), ...storeImports(from, session)] }
    }

    const server = connected.scope(scope.server)
    const directory = scope.directory

    const at = (store: string) =>
      directory === undefined
        ? Persist.serverGlobal(server, store)
        : Persist.serverWorkspace(server, base64Encode(directory), store)

    return { ...at(name), copyFrom: [...older(at(renamed)), ...storeImports(from)] }
  }

  const apis: HostApiFactories = {
    storage: (plugin, owner, _context, _register, builtin) => ({
      store<S extends Schema.ConstraintCodec<object, unknown>>(key: string, options: BuiltinStoreOptions<S>) {
        const open = (at: Parameters<typeof persisted>[0]) => {
          const pair = persisted(at, options.schema, options.initial, platform)

          return persistedHandle({ store: pair[0], set: pair[1], init: pair[3].promise })
        }

        const scope = options.scope

        // Persistence owns effects and resources; code after an await in setup has no owner.
        return runWithOwner(getOwner() ?? owner, () => {
          if (!scope || scope === "global") return open(globalStoreTarget(plugin, key, options.from, builtin))

          const scoped = (connected: Attached | undefined) =>
            connected && open(target(plugin, key, scope, options.from, builtin, connected))

          // A server store opens once the interface mounts. A session store also waits for the session's location, and
          // opens again in a new directory; the store a run opened disposes with the next run.
          if (!("session" in scope)) return deferredHandle(createMemo(on(attached, scoped)))

          const directory = createMemo(() => scope.session.location?.directory)

          return deferredHandle(
            createMemo(
              on([attached, directory], ([connected, value]) => (value === undefined ? undefined : scoped(connected))),
            ),
          )
        })!
      },
      memory<T extends object>(key: string, options: { readonly initial: T }) {
        const name = `${plugin}.${key}`
        const existing = memory.get(name)

        if (existing) {
          // SAFETY: a memory key is one plugin's store, which that plugin always opens with the same shape.
          return existing as readonly [Store<T>, (mutation: (draft: T) => void) => void]
        }

        const [store, setStore] = createStore(options.initial)
        const value = [store, (mutation: (draft: T) => void) => setStore(produce(mutation))] as const

        memory.set(name, value)

        return value
      },
      remove(key, options) {
        const scope = options?.scope

        if (!scope || scope === "global")
          return removePersisted(globalStoreTarget(plugin, key, options?.from, builtin), platform)

        const run = (connected: Attached) =>
          removePersisted(target(plugin, key, scope, options?.from, builtin, connected), platform)

        // A session's store is found through its location: the removal waits for it, behind the session's earlier
        // held removals, as layout writes do.
        write((connected) => {
          if (!("session" in scope) || (scope.session.location && !located.pending(scope.session.key)))
            return run(connected)
          located.hold(scope.session, () => write(run))
        })
      },
    }),
    system: () => ({
      async copy(text) {
        if (platform.writeClipboardText) return platform.writeClipboardText(text)

        if (!(await writeClipboard(text))) throw new Error(language.t("common.requestFailed"))
      },
      async save(file) {
        if (platform.saveFile) return platform.saveFile({ defaultPath: file.name }, file.content)
        const url = URL.createObjectURL(new Blob([file.content], { type: "application/octet-stream" }))
        const link = document.createElement("a")
        link.href = url
        link.download = file.name
        link.click()
        URL.revokeObjectURL(url)

        return true
      },
      openExternal(url) {
        if (/^(?:https?:\/\/|mailto:)/i.test(url) && URL.canParse(url)) platform.openExternal(url)
      },
    }),
    desktop: () =>
      platform.platform === "desktop"
        ? {
            os: platform.os ?? "linux",
            zoom: () => platform.webviewZoom?.() ?? 1,
            launch: (path, app) => platform.openPath?.(path, app) ?? Promise.resolve(),
            reveal: (path) => platform.revealPath?.(path) ?? Promise.resolve(false),
            installed: (app) => platform.checkAppExists?.(app) ?? Promise.resolve(false),
            forceFocus: (enabled) => platform.setForceFocus?.(enabled) ?? Promise.resolve(),
            dragOut: (event, path) => startDragOut(platform, event, path),
            async pick(options) {
              if (options?.directory) {
                const picked = await platform.openDirectoryPickerDialog({
                  title: options.title,
                  multiple: options.multiple,
                })

                return picked === null ? [] : [picked].flat()
              }

              if (!platform.openFilePathPickerDialog) throw new Error("The file picker is unavailable")

              return (
                (await platform.openFilePathPickerDialog({
                  title: options?.title,
                  multiple: options?.multiple,
                  extensions: options?.extensions && [...options.extensions],
                })) ?? []
              )
            },
          }
        : undefined,
    app: () => ({
      name: "mai",
      version: platform.version ?? "",
      // SAFETY: the build sets VITE_MAI_CODE_CHANNEL to one of the release channels, or leaves it unset locally.
      channel: (import.meta.env.VITE_MAI_CODE_CHANNEL ?? "local") as App["channel"],
      platform: platform.platform,
      packaged: platform.plugins?.packaged ?? false,
    }),
    locale: () => ({
      locale: language.intl,
      direction: language.direction,
      setDirection: language.setDirection,
    }),
    // Before the interface mounts, the default mono font and the system's color scheme.
    appearance: () => ({
      font: () => current()?.font() ?? terminalFontFamily(undefined),
      mode: () => current()?.mode() ?? (systemDark() ? "dark" : "light"),
    }),
    router: () => ({
      routing: () => current()?.routing() ?? false,
      path: () => current()?.path() ?? "",
    }),
    keybinds: () => ({
      keybind: (command) => current()?.keybind(command) ?? [],
      keys: (bind) => formatKeybindParts(bind, language.t),
      matches: (command, event) => current()?.matches(command, event) ?? false,
    }),
    servers: () => ({
      list: () => current()?.servers() ?? [],
      get: (id) => current()?.server(id),
    }),
    workspaces: (_plugin, _owner, _context, register) => ({
      on(_event, handler) {
        removed.add(handler)

        return register(() => {
          removed.delete(handler)
        })
      },
    }),
    sessions: () => ({
      list: () => current()?.sessions() ?? [],
      current: () => current()?.current(),
    }),
    // Before the interface mounts, no tabs are listed and writes wait for it.
    tabs: () => ({
      list: () => current()?.tabs.list() ?? [],
      open: (session, options) => write((value) => value.tabs.open(session, options)),
      focus: (key) => write((value) => value.tabs.focus(key)),
      move: (key, index) => write((value) => value.tabs.move(key, index)),
      close: (key) => write((value) => value.tabs.close(key)),
    }),
    toast: (_plugin, owner, _context, register) => ({
      show(options) {
        const id = showToast({
          title: options.title,
          description: options.description,
          variant: options.variant,
          icon: options.icon,
          duration: options.duration,
          persistent: options.persistent,
          actions: options.actions?.map((action) => ({
            label: action.label,
            // Promise.try isolates a throw, so the toast still closes.
            onClick: () =>
              void Promise.try(() => action.run()).catch((cause: unknown) => console.error("[plugin]", cause)),
          })),
        })

        const dismiss = () => void toaster.dismiss(id)

        // Under the plugin's root owner, so the toast closes with the plugin, not with the component that showed it.
        return { dismiss: runWithOwner(owner, () => register(dismiss)) ?? dismiss }
      },
    }),
    // The user's notification settings live in the app interface, so a notification waits for it to mount. One that
    // the plugin going away or the host dropping it ends first resolves as not shown.
    attention: (plugin, _owner, context) => ({
      notify: (options) =>
        new Promise((resolve) => {
          const skip = () => {
            context.signal.removeEventListener("abort", abort)
            resolve({ notification: false, sound: false })
          }

          const abort = () => {
            cancel()
            skip()
          }

          if (context.signal.aborted) return skip()
          context.signal.addEventListener("abort", abort, { once: true })

          const cancel = write((value) => {
            if (context.signal.aborted) return skip()
            context.signal.removeEventListener("abort", abort)
            void value.notify(plugin, options).then(resolve)
          }, skip)
        }),
    }),
    // No command is registered before the interface mounts.
    commands: () => ({ run: (id) => untrack(attached)?.run(id) ?? false }),
    screen: () => ({
      current: () => {
        const attached = current()

        return attached?.current() ? attached.screen() : undefined
      },
    }),
    // Before the interface mounts, reads return what an empty layout holds and writes wait for it.
    layout: (plugin) => ({
      narrow,
      fitsSide: () => fitsSidePane(document.querySelector("[data-pane-row]")?.getBoundingClientRect().width ?? 0),
      ready: () => current()?.layout.ready() ?? false,
      open: (key, session, options) => write((value) => value.layout.open(key, session, options)),
      close: (key, session) => write((value) => value.layout.close(key, session)),
      toggle: (key, session) => write((value) => value.layout.toggle(key, session)),
      hide: (key, session) => write((value) => value.layout.hide(key, session)),
      state: (key, session) => current()?.layout.state(key, session) ?? "closed",
      stored: (session) => current()?.layout.stored(plugin, session) ?? [],
      side: {
        opened: (session) => current()?.layout.side.opened(session) ?? false,
        toggle: (session) => write((value) => value.layout.side.toggle(session)),
        menu: () => current()?.layout.side.menu() ?? [],
        width: (panel) => current()?.layout.side.width(`${plugin}:${panel}`),
        resize: (panel, width) => write((value) => value.layout.side.resize(`${plugin}:${panel}`, width)),
      },
      sidebar: { opened: () => current()?.layout.sidebar.opened() ?? true },
      scroll: {
        get: (session, key) => current()?.layout.scroll.get(session, key),
        set: (session, key, value) => write((connected) => connected.layout.scroll.set(session, key, value)),
      },
      settings: (page) => write((value) => value.settings(page)),
      project: (server, title) => write((value) => value.project(server, title)),
      draft: (input) => write((value) => value.draft(input)),
      command: (id) => write((value) => value.command(id)),
    }),
    embeds: () => embeds,
    ui: () => ui,
  }

  return {
    apis,
    /**
     * Runs `run` now while the app interface is mounted and no write waits; otherwise after the interface's first
     * render, behind the writes made before it. The returned function cancels a run that still waits.
     */
    whenMounted: (run: () => void) => write(() => run()),
    /** Writes that wait, and writes made during the interface's first render, run after that render in call order. */
    attach(value: Attached) {
      dispatchAttach({ type: "attach", attached: value })
      const attempt = selectAttachAttempt(untrack(attachState))

      return () => void dispatchAttach({ type: "detach", attempt })
    },
    workspaceRemoved(value: { server: string; directory: string }) {
      removed.forEach((handler) => handler(value))
    },
  }
}

export type HostApis = ReturnType<typeof createHostApis>

export { PluginAttachmentProvider, usePluginAttachment } from "./attachment"

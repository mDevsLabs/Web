import type { Schema } from "effect"
import type { JSX } from "solid-js"
import type { Store } from "solid-js/store"
import type { Cleanup, OS, Persisted, StoreFrom } from "./core.js"
import type { IconName, Link, SessionPanelMenuItem } from "./registries.js"

import type { ServerRef, SessionRef } from "./host-apis-workspace.js"

/**
 * Where a panel key stands in a session.
 * - `closed`: not in the strip.
 * - `open`: in the strip, not the tab its pane shows.
 * - `active`: the tab its pane shows, with the pane hidden (the side region closed, or the bottom pane hidden).
 * - `visible`: the tab its pane shows, on screen.
 */
export type PanelState = "closed" | "open" | "active" | "visible"

/** How `Layout.open` places a tab. */
export interface OpenOptions {
  /**
   * How the tab lands in the strip. Defaults to `open`.
   * - `open`: select it, reusing the preview slot.
   * - `preview`: select it as the new preview tab.
   * - `append`: add it at the end without selecting it, changing neither the region nor the preview tab.
   * - `select`: add it at the end and select it, keeping the preview tab. Like `background`, it keeps the
   *   narrow-screen view, and opens the side region.
   */
  readonly tab?: "open" | "preview" | "append" | "select"
  /**
   * On narrow screens, keep the current view, and open the side region so the tab shows when the window
   * is wide. Pass it when the user stays where they are (a palette pick, a composer chip) or the agent opened the tab.
   * Defaults to false.
   */
  readonly background?: boolean
}

/**
 * The session layout: side panel tabs, scroll offsets, and the settings and project dialogs. Panel keys are
 * `${plugin}:${tab id}`. Nothing throws before the app interface mounts: `ready()` is false, reads return what an
 * empty layout holds (each says its default), and writes (`open`, `close`, `toggle`, `hide`, `side.toggle`, `scroll.set`,
 * `settings`, `project`) wait and apply in call order once it mounts.
 */
export interface Layout {
  /** Viewport under 768px. Reactive. */
  narrow(): boolean
  /** Stored layout (tabs, scroll) has loaded; false before the app interface mounts. Reactive. */
  ready(): boolean
  /**
   * Opens a panel tab. Works for sessions that are not mounted. Opening a tab its panel does not list, or a
   * `transient` tab, stores nothing. Writes (`open`, `close`, `toggle`, `scroll.set`) made while `session.location`
   * is unknown wait until it is known, and apply in order.
   *
   * @param key - `${plugin}:${tab id}`.
   * @param session - The session whose strip changes.
   * @param options - How the tab lands; see `OpenOptions`.
   */
  open(key: string, session: SessionRef, options?: OpenOptions): void
  /**
   * Removes a tab from the strip and calls its panel's `close`.
   *
   * @param key - `${plugin}:${tab id}`.
   * @param session - The session whose strip changes.
   */
  close(key: string, session: SessionRef): void
  /**
   * Closes a visible tab, else opens it. Closing the last panel the side region was opened for also closes the region.
   *
   * @param key - `${plugin}:${tab id}`.
   * @param session - The session whose strip changes.
   */
  toggle(key: string, session: SessionRef): void
  /**
   * Hides the pane that shows a visible tab without closing the tab: the side region for a tab in the side panes, the
   * bottom pane for a tab the user moved there. Does nothing unless `state` is "visible". Opening the tab again shows
   * its pane.
   *
   * @param key - `${plugin}:${tab id}`.
   * @param session - The session whose pane hides.
   */
  hide(key: string, session: SessionRef): void
  /**
   * Where a key stands. "closed" while the session's location is unknown and before the app interface mounts.
   * Reactive.
   *
   * @param key - `${plugin}:${tab id}`.
   * @param session - Any session.
   */
  state(key: string, session: SessionRef): PanelState
  /**
   * This plugin's tab ids stored in the session's side strip, mounted or not. Empty while the session's location
   * is unknown, as `state` is then "closed", and before the app interface mounts. Reactive.
   *
   * @param session - Any session.
   */
  stored(session: SessionRef): readonly string[]
  /** The side region. */
  readonly side: {
    /**
     * The side region is open; false before the app interface mounts. Reactive.
     *
     * @param session - Any session.
     */
    opened(session: SessionRef): boolean
    /**
     * Opens or closes the side region.
     *
     * @param session - Any session.
     */
    toggle(session: SessionRef): void
    /**
     * The + menu's items: every plugin's `session.panel` `MenuItem`, in `order`. Use it to list them on a page of
     * your own, such as a new tab page. Empty before the app interface mounts. Reactive.
     *
     * @example
     * ```ts
     * const launchers = () => ctx.layout.side.menu().filter((item) => !item.primary && !item.opened)
     * ```
     */
    menu(): readonly SessionPanelMenuItem[]
    /**
     * The side region width the user dragged to, or `resize` stored, while one of your panel's tabs shows; undefined
     * when none is stored, as before the app interface mounts. Reactive.
     *
     * @param panel - Your `Panel`'s id.
     */
    width(panel: string): number | undefined
    /**
     * Stores the side region width for your panel, as a drag on one of its tabs does; it applies while the side pane
     * shows one of the panel's tabs, and the user's next drag replaces it. Waits until the app interface mounts.
     *
     * @param panel - Your `Panel`'s id.
     * @param width - CSS pixels. The host keeps the conversation at its minimum width and the region at its own.
     *
     * @example
     * ```ts
     * ctx.layout.side.resize("quota", 360)
     * ```
     */
    resize(panel: string, width: number): void
  }
  /**
   * The inner sidebar preference every side panel shares, which `usePanel().sidebar` also reads inside a panel render.
   * One value for the app, for code outside a render such as a tab's fields. Reactive.
   */
  readonly sidebar: {
    /** The inner sidebar is open; true until a session screen shows the preference. Reactive. */
    opened(): boolean
  }
  /** Scroll offsets the host stores per session and key. */
  readonly scroll: {
    /**
     * The stored offset; undefined when none is stored, the location is unknown, or the app interface is not mounted.
     *
     * @param session - Any session.
     * @param key - Your own key, e.g. a panel key.
     */
    get(
      session: SessionRef,
      key: string,
    ):
      | {
          /** Horizontal offset in CSS pixels. */
          readonly x: number
          /** Vertical offset in CSS pixels. */
          readonly y: number
        }
      | undefined
    /**
     * Stores an offset. Waits while the session's location is unknown.
     *
     * @param session - Any session.
     * @param key - Your own key, e.g. a panel key.
     * @param value - The offset.
     */
    set(
      session: SessionRef,
      key: string,
      value: {
        /** Horizontal offset in CSS pixels. */
        readonly x: number
        /** Vertical offset in CSS pixels. */
        readonly y: number
      },
    ): void
  }
  /**
   * Opens Settings.
   *
   * @param page - A `SettingsPage` id you contributed, or a host page tab; defaults to `general`.
   */
  settings(page?: string): void
  /**
   * Opens a project on a server: a directory picker titled `title`, then a new draft. Waits until the server is listed.
   *
   * @param server - The server's `ServerRef.id`.
   * @param title - The picker's title.
   */
  project(server: string, title: string): void
  /**
   * Opens a new draft session in a directory on a server with its prompt filled in, for the user to review and send.
   * The draft opens in its own tab, as a new session from Home does. Does nothing when the app does not list the
   * server.
   *
   * @param input - Where the draft runs and what it asks.
   *
   * @example
   * ```ts
   * ctx.layout.draft({ server: session.server.id, directory, prompt: ctx.t("setup.prompt") })
   * ```
   */
  draft(input: {
    /** The server's `ServerRef.id`. */
    readonly server: string
    /** The directory the new session runs in. */
    readonly directory: string
    /** The prompt the draft starts with. */
    readonly prompt: string
  }): void
}

/**
 * Where `Storage.store` keeps a value.
 * - `"global"`: one value for the app. The default.
 * - `{ server, directory? }`: one value per server, or per workspace directory on it. Opens once the app interface
 *   mounts; until then `value` is undefined and `update` waits.
 * - `{ session }`: one value per session. Also waits for the session's location, and opens again in a new directory;
 *   a declared `Store.session` does the same for every session.
 */
export type StorageScope =
  | "global"
  | {
      /** The server's `ServerRef.id`. */
      readonly server: string
      /** A workspace directory on that server; omit it for one value per server. */
      readonly directory?: string
    }
  | {
      /** The session. */
      readonly session: SessionRef
    }

/** What `Storage.store` opens. */
export interface StoreOptions<S extends Schema.ConstraintCodec<object, unknown>> {
  /** Decodes the stored JSON, as `StoreDeclaration.schema` does. */
  readonly schema: S
  /** The value before anything is stored, and after `remove`. */
  readonly initial: S["Type"]
  /** Where the value lives. Defaults to `"global"`. */
  readonly scope?: StorageScope
  /**
   * Imports an older key of the same storage once (the raw stored key, e.g. `"plugin.acme.recent"`), or the first of
   * several that holds a value. See `StoreFrom`.
   */
  readonly from?: StoreFrom | readonly StoreFrom[]
}

/**
 * Window storage, in the plugin's namespace (`plugin.<id>.<key>`). Synced across windows. On desktop it loads
 * over IPC, so a value is undefined until it loads; on the web it is synchronous.
 */
export interface Storage {
  /**
   * Opens a durable, schema-decoded store. For keys only known at runtime, such as one per server and directory;
   * declare `stores` in the definition for keys known up front. Derive nothing from it, such as a request, before
   * `value` is defined.
   *
   * @param key - The store's key in your namespace.
   * @param options - Its schema, initial value, scope and older homes.
   */
  store<S extends Schema.ConstraintCodec<object, unknown>>(key: string, options: StoreOptions<S>): Persisted<S["Type"]>
  /**
   * Window-local state that survives plugin reloads, but not a window reload. The first open of a key creates it;
   * later opens return the same store and ignore `initial`.
   *
   * @param key - The store's key in your namespace.
   * @param options - The store's options.
   * @returns The store and its setter, which edits a draft.
   */
  memory<T extends object>(
    key: string,
    options: {
      /** The value the first open creates. */
      readonly initial: T
    },
  ): readonly [Store<T>, (mutation: (draft: T) => void) => void]
  /**
   * Deletes the value, so opening the key again reads its `initial`. Pass the store's `scope` and `from`: an older key
   * `from` names is deleted too, so it is never imported again. A server or session store's removal waits, in call
   * order, until the app interface mounts and the session's location is known.
   *
   * @param key - The store's key in your namespace.
   * @param options - The store's scope and older homes.
   */
  remove(
    key: string,
    options?: {
      /** The store's scope. Defaults to `"global"`. */
      readonly scope?: StorageScope
      /** The store's `from`. */
      readonly from?: StoreFrom | readonly StoreFrom[]
    },
  ): void
}

/** System services that work on every platform. */
export interface System {
  /**
   * Copies text to the clipboard.
   *
   * @param text - The text to copy.
   */
  copy(text: string): Promise<void>
  /**
   * Saves a file: a save dialog on desktop, a download on the web.
   *
   * @param file - The suggested name and the content.
   * @returns False when the user cancelled the desktop dialog; always true on the web.
   */
  save(file: {
    /** The suggested file name. */
    readonly name: string
    /** The file's content. */
    readonly content: string
  }): Promise<boolean>
  /**
   * Opens an HTTP, HTTPS or mail URL in the system application. Files and other schemes are not launched. For links
   * inside the app, use `Links.open`.
   *
   * @param url - The URL to open.
   */
  openExternal(url: string): void
}

/** Desktop-only abilities; `ctx.desktop` is undefined on the web. */
export interface Desktop {
  /** The operating system. */
  readonly os: OS
  /** The window's zoom factor; 1 is 100%. */
  zoom(): number
  /**
   * Opens a path with an app, or with the default app.
   *
   * @param path - An absolute path.
   * @param app - The app's name or path; omit it for the default app.
   */
  launch(path: string, app?: string): Promise<void>
  /**
   * Shows a path in the system file manager.
   *
   * @param path - An absolute path.
   * @returns False when it could not.
   */
  reveal(path: string): Promise<boolean>
  /**
   * Whether an app is installed.
   *
   * @param app - The app's name.
   */
  installed(app: string): Promise<boolean>
  /**
   * Asks the user for files or folders with the system's open dialog. Desktop only: a browser never tells the page
   * where a picked file is.
   *
   * @param options - What to pick.
   * @returns The absolute paths the user picked, in the order the dialog reports them; empty when the user cancelled.
   *   Rejects when the dialog cannot open.
   *
   * @example
   * ```ts
   * const [folder] = (await ctx.desktop?.pick({ directory: true, title: ctx.t("pick.folder") })) ?? []
   * ```
   */
  pick(options?: PickOptions): Promise<readonly string[]>
}

/** What `Desktop.pick` asks for. */
export interface PickOptions {
  /** Picks folders instead of files. Defaults to false. */
  readonly directory?: boolean
  /** Lets the user pick more than one. Defaults to false. */
  readonly multiple?: boolean
  /** The dialog's title; the system's default title when omitted. Not every system shows it. */
  readonly title?: string
  /** File extensions to offer, without the dot (e.g. `["json"]`); every file when omitted. Ignored for folders. */
  readonly extensions?: readonly string[]
}

/** The interface language and its writing direction. */
export interface Locale {
  /** BCP 47 locale of the interface language, for Intl formatting. Reactive. */
  locale(): string
  /**
   * The writing direction. Reactive.
   * - `ltr`: left to right.
   * - `rtl`: right to left.
   */
  direction(): "ltr" | "rtl"
}

/** The user's appearance settings. */
export interface Appearance {
  /**
   * The CSS font family the user chose; the default mono font before the app interface mounts. Reactive.
   *
   * @param kind - `mono`, the terminal font.
   */
  font(kind: "mono"): string
  /**
   * The color scheme the interface shows: the user's choice in Settings › Appearance, with "System" resolved to the
   * system's current scheme. Before the app interface mounts, the system's scheme. Reactive.
   * - `light`: dark text on light backgrounds.
   * - `dark`: light text on dark backgrounds.
   *
   * @example
   * ```ts
   * const background = () => (ctx.appearance.mode() === "dark" ? "#000" : "#fff")
   * ```
   */
  mode(): "light" | "dark"
}

/** The app's route. */
export interface Router {
  /** A route transition is in progress. Reactive. */
  routing(): boolean
  /** The current route path with its query string; "" before the app interface mounts. Reactive. */
  path(): string
}

/** The effective keybinds of published commands. */
export interface Keybinds {
  /**
   * Display parts of a published command's effective keybind, e.g. ["Ctrl", "K"]. Empty when unbound. Reactive.
   *
   * @param command - A published command id, `${plugin}.${id}`.
   */
  keybind(command: string): readonly string[]
  /**
   * Display parts of a chord the app does not own, e.g. "mod+shift+c" that a page handles itself.
   *
   * @param bind - A chord in keybind syntax.
   */
  keys(bind: string): readonly string[]
  /**
   * The event matches a published command's effective keybind.
   *
   * @param command - A published command id.
   * @param event - The keyboard event.
   */
  matches(command: string, event: KeyboardEvent): boolean
}

/** The servers the app lists. */
export interface Servers {
  /** Ids of the servers the app lists (`ServerRef.id`). Reactive. */
  list(): readonly string[]
  /**
   * A listed server's ref, already authenticated for this window: the desktop's own server included, whose credentials
   * stay in the main process. The same ref for the same id; read its `client` each time you call it. Reactive.
   *
   * @param id - The server's id, as `list()` returns it.
   * @returns Undefined while the app does not list the server, before the app interface mounts, and while a server
   * that rejects the app's credentials has not connected in this window yet.
   *
   * @example
   * ```ts
   * const builtin = () => ctx.servers.list().map((id) => ctx.servers.get(id)).find((server) => server?.builtin)
   * const info = () => builtin()?.client.server.info()
   * ```
   */
  get(id: string): ServerRef | undefined
}

/** Workspace lifecycle events. */
export interface Workspaces {
  /**
   * Listens to an event. The listener is removed with the current owner, else with the plugin.
   *
   * @param event - `remove`: the user removed a workspace directory from a server.
   * @param handler - Receives the server's id and the directory.
   * @returns Removes the listener.
   */
  on(
    event: "remove",
    handler: (value: {
      /** The server's `ServerRef.id`. */
      readonly server: string
      /** The removed directory. */
      readonly directory: string
    }) => void,
  ): Cleanup
}

/** Routes local links to the plugins that handle them. */
export interface Links {
  /**
   * Routes a local link to the LinkHandler with the highest priority that matches it.
   *
   * @param link - The link to open.
   * @returns False when no handler matches.
   */
  open(link: Link): boolean
  /**
   * Whether a link's target exists, so text that names it can be styled as a link. Asks the LinkHandler `open` would
   * use. Untracked: calling it inside an effect does not subscribe that effect.
   *
   * @param link - The candidate link.
   * @returns False when no handler matches, the handler has no `exists`, or the target does not exist.
   */
  exists(link: Link): boolean | Promise<boolean>
}

/** One dialog `Dialogs.open` opened. */
export interface DialogHandle {
  /**
   * Closes this dialog, wherever it is in the stack; another dialog stays open. A dialog that still waits for the app
   * interface never shows. Does nothing once the dialog closed, including when it never opened because its plugin
   * went away first.
   */
  close(): void
}

/**
 * Dialogs. The render runs with this plugin's context. A dialog closes when the owner that opened it ends (the
 * component or `createKeyed` run), else when the plugin goes away.
 */
export interface Dialogs {
  /**
   * Opens a dialog above the open ones. Opening is deferred to a transition, so a dialog opened while its owner ends
   * never shows. Before the app interface mounts, as during setup, the dialog waits and shows after the interface's
   * first render, behind the writes made before it: never behind the startup screen, and never before the restored
   * route takes focus. A render that throws closes the dialog and records the error.
   *
   * @param render - Renders the dialog's content; receives the dialog's handle, so the content can close itself.
   * @param options - How the dialog opens.
   * @returns The dialog's handle.
   *
   * @example
   * ```ts
   * const dialog = ctx.dialogs.open((dialog) => <Confirm onDone={dialog.close} />)
   * ```
   */
  open(
    render: (dialog: DialogHandle) => JSX.Element,
    options?: {
      /** Closes every open dialog first, the host's and other plugins' too. Defaults to false. */
      readonly replace?: boolean
    },
  ): DialogHandle
  /** Some dialog is open. Reactive. */
  active(): boolean
  /**
   * Asks the user to confirm an action, in the app's own confirmation dialog. Opens as `open` does, with the same
   * lifetime: it waits for the app interface, and closes with the owner that asked, else with the plugin.
   *
   * @param options - The question and its buttons.
   * @returns True only when the user chose the confirm button. False when they chose cancel, pressed Escape or clicked
   *   outside, when another dialog replaced it, and when it closed or never opened because its owner or plugin went
   *   away.
   *
   * @example
   * ```ts
   * if (await ctx.dialogs.confirm({ title: ctx.t("end.title"), confirm: ctx.t("end"), danger: true })) end()
   * ```
   */
  confirm(options: ConfirmOptions): Promise<boolean>
  /**
   * Tells the user something they must acknowledge, in a dialog with one button. Opens and closes as `confirm` does.
   *
   * @param options - What the dialog says.
   * @returns Resolves once the dialog closes, however it closes.
   *
   * @example
   * ```ts
   * await ctx.dialogs.alert({ title: ctx.t("export.done"), description: path })
   * ```
   */
  alert(options: AlertOptions): Promise<void>
  /**
   * Asks the user for a line of text, in the app's own dialog. Enter submits. Opens and closes as `confirm` does.
   *
   * @param options - The question, the field and its button.
   * @returns The text the user submits, which is never empty: the submit button and Enter do nothing while the field
   *   is empty. Undefined when the user cancels, dismisses the dialog, or it closes with its owner.
   *
   * @example
   * ```ts
   * const invite = await ctx.dialogs.prompt({ title: ctx.t("join.title"), placeholder: "https://…" })
   * ```
   */
  prompt(options: PromptOptions): Promise<string | undefined>
  /**
   * Asks the user to pick one option from a searchable list, in the app's own dialog, as the command palette lists
   * commands. Opens and closes as `confirm` does.
   *
   * @param options - The title, the search field and the options.
   * @returns The picked option's `value`; undefined when the user dismisses the dialog or it closes with its owner.
   *
   * @example
   * ```ts
   * const url = await ctx.dialogs.select({ title: ctx.t("links"), options: links.map((url) => ({ title: url, value: url })) })
   * ```
   */
  select<T>(options: SelectOptions<T>): Promise<T | undefined>
}

/** What `Dialogs.confirm` asks. */
export interface ConfirmOptions {
  /** The question, as the dialog's title. */
  readonly title: string
  /** More detail under the title, such as what the action cannot undo. Omit it for none. */
  readonly description?: string
  /** The confirm button's label. Defaults to the app's "Confirm". */
  readonly confirm?: string
  /** The cancel button's label. Defaults to the app's "Cancel". */
  readonly cancel?: string
  /**
   * Styles the confirm button as destructive, for an action that deletes or ends something, and starts focus on
   * Cancel. Defaults to false.
   */
  readonly danger?: boolean
}

/** What `Dialogs.alert` says. */
export interface AlertOptions {
  /** The headline, as the dialog's title. */
  readonly title: string
  /** More detail under the title. Omit it for none. */
  readonly description?: string
  /** The button's label. Defaults to the app's "OK". */
  readonly ok?: string
}

/** What `Dialogs.prompt` asks. */
export interface PromptOptions {
  /** The question, as the dialog's title. */
  readonly title: string
  /** More detail under the title. Omit it for none. */
  readonly description?: string
  /** The field's placeholder. Omit it for none. */
  readonly placeholder?: string
  /** The field's initial text, selected so typing replaces it. Defaults to "". */
  readonly value?: string
  /**
   * Hides what the user types, for a password or a token. The host neither stores nor logs the value. Defaults to
   * false.
   */
  readonly secret?: boolean
  /** The submit button's label. Defaults to the app's "Submit". */
  readonly submit?: string
}

/** One option of `Dialogs.select`. */
export interface SelectOption<T> {
  /** The option's label; search matches it. */
  readonly title: string
  /** What `select` resolves with when the user picks this option. */
  readonly value: T
  /** A muted second line; search matches it too. Omit it for none. */
  readonly description?: string
  /** The heading the option lists under. Options of one group list together, in the order first seen. */
  readonly group?: string
}

/** What `Dialogs.select` asks. */
export interface SelectOptions<T> {
  /** The dialog's title. */
  readonly title: string
  /** The search field's placeholder. Defaults to the app's "Search". */
  readonly placeholder?: string
  /** The options, in display order. */
  readonly options: readonly SelectOption<T>[]
  /** The value of the option to highlight first, compared with `===`. Defaults to the first option. */
  readonly current?: T
}

/** A button on a toast. */
export interface ToastAction {
  /** The button's label. */
  readonly label: string
  /** Runs when the user clicks it; the toast then closes. A throw is logged to the console and the toast still closes. */
  run(): void
}

/** What `Toasts.show` shows. */
export interface ToastOptions {
  /** The headline. */
  readonly title: string
  /** More detail under the title. Omit it for none. */
  readonly description?: string
  /**
   * The toast's tone. Defaults to `default`.
   * - `default`: neutral information.
   * - `success`: something finished; shows a check icon unless `icon` is set.
   * - `error`: something failed.
   * - `loading`: something is in progress. Pair it with `persistent` and dismiss it when the work ends.
   */
  readonly variant?: "default" | "success" | "error" | "loading"
  /** An icon before the title. Omit it for none, or the variant's own. */
  readonly icon?: IconName
  /** Milliseconds before the toast closes itself. Ignored when `persistent` is true. Defaults to the app's 5 seconds. */
  readonly duration?: number
  /** Stays until the user or `dismiss` closes it, instead of closing after `duration`. Defaults to false. */
  readonly persistent?: boolean
  /** Buttons on the toast, in order. Omit it for none. */
  readonly actions?: readonly ToastAction[]
}

/** One toast `Toasts.show` showed. */
export interface ToastHandle {
  /** Closes the toast. Does nothing once it closed. */
  dismiss(): void
}

/**
 * The app's toasts: short messages in a corner of the window that do not take focus. Every toast of a plugin that is
 * still showing closes when the plugin goes away (disabled, reloaded or removed), so no button outlives the code it
 * runs; a toast does not close with the component or `createKeyed` run that showed it.
 */
export interface Toasts {
  /**
   * Shows a toast at once, also before the app interface mounts: it appears as soon as the window shows its toasts.
   * Showing a toast equal to one still showing (same title, description, variant, duration, persistence and action
   * labels) replaces that one instead of stacking a copy.
   *
   * @param options - What the toast shows.
   * @returns The toast's handle.
   */
  show(options: ToastOptions): ToastHandle
}

/** What `Attention.notify` sends. */
export interface NotifyOptions {
  /** The notification's headline. */
  readonly title: string
  /** The notification's body. Omit it for none. */
  readonly message?: string
  /**
   * Which of the user's notification settings it follows, both the system notification and the sound. Defaults to
   * `default`.
   * - `default`: Settings › Notifications › Agent ("complete or needs attention") and its sound.
   * - `error`: Settings › Notifications › Errors and its sound.
   */
  readonly variant?: "default" | "error"
  /** The session the notification is about: clicking the notification opens and shows it, as `Tabs.open` does. */
  readonly session?: {
    /** The server's `ServerRef.id`. */
    readonly server: string
    /** The session's id on that server. */
    readonly id: string
  }
  /** Plays the sound the user chose for `variant`, when its sound is on. False never plays one. Defaults to true. */
  readonly sound?: boolean
  /**
   * Shows the notification and plays its sound at most once across the app's windows, each of which runs its own
   * instance of the plugin: the first window to send an id wins, and later sends with that id do nothing. Use an id
   * of the event, such as a run's id. Omit it to always notify.
   */
  readonly id?: string
}

/** What `Attention.notify` did. */
export interface NotifyResult {
  /**
   * The app asked the system to show the notification. False when the user turned it off for `variant`, when one of
   * the app's windows has focus, or when another window already sent `id`. The system may still hide one it was
   * asked to show, for example when the user denied a browser's permission.
   */
  readonly notification: boolean
  /** The sound started. False when `sound` is false, the user turned it off for `variant`, or `id` was sent before. */
  readonly sound: boolean
}

/** Gets the user's attention while they look elsewhere, with the same rules as the app's own notifications. */
export interface Attention {
  /**
   * Sends a system notification while no window of the app has focus, and plays a sound, each only when the user's
   * notification settings for `variant` allow it. Clicking the notification brings the window forward and opens
   * `session`, when given. Before the app interface mounts, it waits for it.
   *
   * @param options - What to send.
   * @returns What it did; never rejects.
   */
  notify(options: NotifyOptions): Promise<NotifyResult>
}

/** The commands the app runs from its command palette, keybinds and slash menu. */
export interface Commands {
  /**
   * Runs a command as choosing it in the command palette does: a published plugin command (`${plugin}.${id}`, any
   * plugin's) or one of the app's own. The app's command ids are not a stable API and may change between releases.
   * A command that is listed but disabled does not run. A command that runs async work is not awaited.
   *
   * @param id - The command's id.
   * @returns False when no enabled command has the id, and before the app interface mounts, when the app has
   *   registered no commands yet.
   */
  run(id: string): boolean
}

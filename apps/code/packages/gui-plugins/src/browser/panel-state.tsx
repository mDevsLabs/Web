import { showToast } from "@mdevs/mai-ui/toast"
import { createEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { debounce } from "@solid-primitives/scheduled"
import { createMemo, createSignal, getOwner, onCleanup, onMount, runWithOwner, untrack, type Accessor } from "solid-js"
import type { Browser } from "@mdevs/mai-plugin-browser/rpc"
import {
  createKeyed,
  usePanel,
  usePlugin,
  type ComposerNote,
  type PanelTab,
  type MountedSession,
  type SessionScreen,
} from "@mdevs/mai-plugin/gui"
import { addressParts, externalAction, externalPage, loopback } from "./address"
import { FileSource } from "../file/contract"
import { remotePath, workspacePrefix } from "./remote-address"
import { type AddressControls } from "./address-field"
import { commentNote, pageNote } from "./comment"
import { SiteChooserDialog } from "./site-chooser"
import type definition from "./index"
import type { Model } from "./model"
import {
  capturesEscape,
  initialOverlayState,
  overlayComment,
  overlayNote,
  overlayView,
  transitionOverlay,
  type OverlayContext,
  type OverlayEvent,
} from "./overlay-machine"
import { loadFailure } from "./failure"
import type { FindAction, PromptAnswer } from "./ipc"
import { blocking } from "./prompts"
import { BrowserProfile, type ProfileExtension } from "./profile/ipc"
import {
  initialViewportToolbar,
  transitionViewportToolbar,
  viewportToolbarView,
  type ViewportToolbarEvent,
} from "./viewport-toolbar-machine"
import { viewportLayout } from "./viewport-layout"

export const RECENT = 5

/** How long a notice about a command that did not work stays before it goes by itself. */
export const FAILURE_NOTICE_MS = 8_000

export const sendLabels = { send: "comment.send", steer: "comment.steer", queue: "comment.queue" } as const

export const mac = /(Mac|iPhone|iPad)/.test(navigator.platform)

/** An element a component reads after render, such as a button a native view anchors to. */
export type ElementRef = { element?: HTMLElement }

/** The site information's two controls that lead to its other view; each takes the keyboard when the view changes. */
export type SiteViews = { open?: HTMLButtonElement; back?: HTMLButtonElement }

export interface BrowserPaneRefs {
  root?: HTMLElement
  options?: HTMLElement
  findInput?: HTMLInputElement
  preview?: HTMLDivElement
  backdrop?: HTMLDivElement
}

export interface BrowserPaneProps {
  tab: Accessor<PanelTab>
  session: MountedSession
  screen: SessionScreen
  model: Model
}

export function createBrowserPaneState(props: BrowserPaneProps, refs: BrowserPaneRefs) {
  const plugin = usePlugin<typeof definition>()
  const keybinds = plugin.keybinds
  const desktop = plugin.desktop
  const embeds = plugin.embeds
  const system = plugin.system
  const panel = usePanel()
  const visible = () => panel.visible()
  const state = () => props.model.tab(props.session, props.tab().id)
  const address = () => (state()?.url === "about:blank" ? "" : (state()?.url ?? ""))
  const failed = () => !!state()?.loadError

  // The page that did not load, as the page area explains it.
  const loadFailed = createMemo(() => {
    const error = state()?.loadError

    return error === undefined ? undefined : loadFailure(error)
  })

  const serverFile = () => /^(workspace|artifact):/.test(address())
  const offline = () => serverFile() && !props.session.server.connected
  const suspended = () => offline() || props.model.suspended(props.session)
  const command = (action: Browser.Action) => props.model.command(props.session, action)
  const profile = plugin.use(BrowserProfile)
  const fileSource = plugin.use(FileSource)

  const sourcePath = () => {
    const url = address()

    if (!url.startsWith("file:///")) {
      const prefix = workspacePrefix(props.session.id ?? "")

      return remotePath(url, prefix) ? url.slice(prefix.length).split(/[?#]/, 1)[0] : undefined
    }

    return url
  }

  const source = () => {
    const provider = fileSource()
    const path = sourcePath()

    return provider.status === "active" && path ? () => provider.value.open(props.session, path) : undefined
  }

  // The pane offers to import sign-ins until the user imports or declines once, and keeps the offer's confirmation of
  // an import until the user closes it.
  const [confirming, setConfirming] = createSignal(false)
  const offering = () => !plugin.stores.preferences.value.welcomed || confirming()

  const extensions = () => {
    const current = profile()

    return current.status === "active" ? (current.value.state()?.extensions ?? []) : []
  }

  // The extensions button, which an extension's popup opens under.
  const extensionsButton: ElementRef = {}

  // An extension's button opens its popup or tells it of the click; one without a button opens its refs.options page.
  const chooseExtension = (extension: ProfileExtension) => {
    if (!visible()) return
    const current = profile()
    const rect = extensionsButton.element?.getBoundingClientRect()
    // Where the page area starts, under the toolbar and any bar below it: a popup starts there too, as in every
    // browser. A device viewport sits inside that area, smaller and inset, and the popup belongs to the button in
    // the toolbar, not to the device: it stays under the bars and may cover the device's page.
    const pageTop = refs.preview?.getBoundingClientRect().top
    const binding = props.model.binding(props.session)
    const tab = state()

    const fallback = () => {
      const page = extension.options ?? extension.popup

      if (page) props.model.openURL(props.session, page)
    }

    if (current.status !== "active" || !rect || pageTop === undefined || !binding || !tab) return fallback()
    const anchor = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    // In a right-to-left layout the button is at the left end of the bar, and the popup opens to its right.
    const rtl = !!extensionsButton.element?.matches(":dir(rtl)")
    void current.value.click({ id: extension.id, binding, tabID: tab.id, anchor, pageTop, rtl }).then((handled) => {
      if (!handled) fallback()
    }, fallback)
  }

  const page = () => {
    const tab = state()

    return tab ? props.model.page(props.session, tab.id) : undefined
  }

  const [available, setAvailable] = createSignal({ width: 0, height: 0 })
  const [toolbar, setToolbar] = createSignal(initialViewportToolbar)
  const [overlay, setOverlay] = createSignal(initialOverlayState)

  // The address field, once it renders: a submitted address keeps the empty state hidden until the page reports.
  const [addressField, setAddressField] = createSignal<AddressControls>()

  const empty = () => !address() && !state()?.loading && !addressField()?.navigating()
  // The desktop page hides blank and loading documents itself; only hide here
  // while the pane shows its own empty or failed state over the embed.
  const shown = () => visible() && !empty() && !failed() && !suspended()

  const embed = () => {
    const tab = state()

    return tab ? props.model.embed(props.session, tab.id) : undefined
  }

  // `tabID` is the tab whose find bar took the key or click, which answers for no other tab.
  const find = (action: FindAction, tabID = state()?.id) => {
    const tab = state()

    // Nothing to search while a dialog blocks the page; the bar would also sit beside the dialog's focus trap.
    if (!tab || tab.id !== tabID || (action.type !== "close" && promptKey(true))) return

    if (action.type === "open" && refs.findInput?.isConnected) {
      refs.findInput.focus()
      refs.findInput.select()

      return
    }

    void props.model.find(props.session, tab.id, action).catch(() => showToast({ title: plugin.t("find.failed") }))
  }

  // A command that did not work, or an address the pane refused. With no page to keep, it shows where the page would
  // be; otherwise as a line above the page, which goes by itself unless it is a refusal the person should read.
  const failure = createMemo(() => {
    const tab = state()

    return tab ? props.model.failure(props.session, tab.id) : undefined
  })

  const pageFailure = () => {
    const current = failure()

    return current && !current.lasting && empty() && !suspended() ? current : undefined
  }

  const barFailure = () => (pageFailure() ? undefined : failure())

  createKeyed(
    () => {
      const current = barFailure()

      return current && !current.lasting ? current.id : undefined
    },
    (id) => {
      const timer = setTimeout(() => props.model.dismissFailure(props.session, id), FAILURE_NOTICE_MS)
      onCleanup(() => clearTimeout(timer))
    },
  )

  // What the tab on screen waits on the user for: a bar above a page that keeps working, or a dialog over the still of
  // a page it blocks. Each prompt mounts afresh, so its fields start from its own values.
  const prompt = () => {
    const tab = state()

    return tab && !suspended() ? props.model.prompt(props.session, tab.id) : undefined
  }

  // A prompt is its tab's: each tab counts its prompts from 1, so without the tab the first prompt of two tabs would
  // be one prompt here, and a bar would stay mounted, with its input protection spent, when the tab on screen changes.
  const promptKey = (modal: boolean) => {
    const tab = state()
    const current = prompt()

    return tab && current && blocking(current) === modal ? `${tab.id}:${current.ask.kind}:${current.id}` : undefined
  }

  const drawn = () => shown() && prompt()?.ask.kind !== "dialog"
  createKeyed(
    () => visible() && state()?.id,
    (id) => props.model.seen(props.session, id),
  )
  const revealGuard = () => props.model.revealGuard(props.session, props.tab().id)
  // One computation under the pane's owner. Written inline as the embed's prop, the condition compiles to a getter that
  // makes a new one on every read, and the embed reads it from callbacks that have no owner to dispose them.
  const pageVisible = createMemo(() => drawn() && revealGuard() === undefined)
  // An agent's show request put this tab under the person's pointer. Until the guard ends, the page is hidden and the
  // tab's bars, notices and dialogs answer no click or key. The keyboard stays where it is: an inert pane would drop
  // it, and what the person was typing in the address field would go to the composer and from there to the agent.
  const guarded = createMemo(() => revealGuard() !== undefined)

  // The guard's delay starts when the person can see this tab: the pane shows it, in a window that is not hidden.
  createKeyed(
    () => visible() && props.model.windowShown() && revealGuard(),
    (token) => props.model.revealDrawn(props.session, token),
  )

  // Focus moves to a prompt only when the user was in the pane or its page, never from the composer, and never to the
  // prompt of a tab an agent has just shown: the keyboard stays where the person was typing.
  const promptFocus = () => !guarded() && (!!prompt()?.focus || !!refs.root?.contains(document.activeElement))

  // What a prompt that just mounted under `promptKey` answers: the request it was drawn for, in its session and tab,
  // whichever tab is on screen by the time the press arrives.
  const answer = () => {
    const session = untrack(() => props.session)
    const tab = untrack(state)
    const current = untrack(prompt)

    if (!tab || !current) return () => undefined

    return (value: PromptAnswer) =>
      void props.model
        .answer(session, tab.id, current.id, value)
        .catch(() => showToast({ title: plugin.t("prompt.failed") }))
  }

  const inspectable = () => !!address() && !failed() && !suspended()
  const windowZoom = () => desktop?.zoom() ?? 1

  const fixedViewport = () => {
    const viewport = page()?.viewport

    return inspectable() && viewport?.mode === "fixed" ? viewport : undefined
  }

  const fit = createMemo(() => {
    const viewport = fixedViewport()
    const area = available()

    if (!viewport || area.width <= 0 || area.height <= 0) return

    return viewportLayout(viewport, area, windowZoom())
  })

  const size = () => fit() ?? available()
  // One computation, as `pageVisible` is: a fixed device viewport shows its page only once it has a place.
  const embedVisible = createMemo(() => pageVisible() && (!fixedViewport() || !!fit()))
  const tabID = createMemo(() => state()?.id)

  // A new visit to the same tab must not receive the old visit's failure toast.
  const toolbarTarget = createMemo(() => {
    const id = tabID()

    return id ? { sessionKey: props.session.key, tabID: id } : undefined
  })

  const toolbarContext = () => ({ target: toolbarTarget(), available: visible() && inspectable(), page: page() })
  const toolbarView = createMemo(() => viewportToolbarView(toolbar(), toolbarContext()))
  const toolbarVisible = () => toolbarView().visible
  const notice = () => toolbarView().notice

  const toggleTimeout = debounce(
    (attempt: number) => dispatchToolbar({ type: "timeout", attempt, context: toolbarContext() }),
    10_000,
  )

  const dispatchToolbar = (event: ViewportToolbarEvent) => {
    const next = transitionViewportToolbar(untrack(toolbar), event)
    setToolbar(next.state)
    const effect = next.effect

    if (!effect) return

    if (effect.type === "notify-failed") return showToast({ title: plugin.t("viewport.error") })
    const { attempt, target, open } = effect
    toggleTimeout(attempt)
    void props.model.toggleViewport({ key: target.sessionKey }, target.tabID, open).then(
      () => dispatchToolbar({ type: "succeeded", attempt }),
      () => dispatchToolbar({ type: "failed", attempt, context: toolbarContext() }),
    )
  }

  const toggleToolbar = () => dispatchToolbar({ type: "toggled", context: toolbarContext() })
  onCleanup(() => dispatchToolbar({ type: "disposed" }))

  const overlayed = createMemo(() => overlayView(overlay(), props.session.key, state()?.id))
  const picking = () => overlayed().picking
  const comment = createMemo(() => overlayComment(overlay(), props.session.key, state()?.id))
  const note = createMemo(() => overlayNote(overlay(), props.session.key, state()?.id))

  // Where the pane is when an event happens; the overlay machine checks what it owns against it.
  const context = (): OverlayContext => ({
    sessionKey: props.session.key,
    tab: state(),
    visible: visible(),
    inspectable: inspectable(),
  })

  const attach = (send: boolean, note: ComposerNote) => {
    props.screen.composer.attach(note)

    if (send) props.screen.composer.send(note.commentID)
  }

  const dispatchOverlay = (event: OverlayEvent) => {
    const next = transitionOverlay(untrack(overlay), event)
    setOverlay(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "set-inspect")
        return props.model.inspect({ key: effect.sessionKey }, effect.tabID, effect.enabled)

      if (effect.type === "clear-highlight") return props.model.highlight({ key: effect.sessionKey }, effect.tabID)

      // The owning screen's composer serves the session the pane shows.
      if (effect.type === "attach-comment")
        return attach(
          effect.send,
          commentNote({
            origin: plugin.id,
            tabID: effect.tabID,
            url: effect.url,
            subtitle: plugin.t("comment.annotation"),
            element: {
              ref: effect.live ? effect.element.ref : undefined,
              selector: effect.element.selector,
              label: effect.element.label,
              role: effect.element.role,
              name: effect.element.name,
              text: effect.element.text,
            },
            comment: effect.comment,
          }),
        )

      attach(
        effect.send,
        pageNote({
          origin: plugin.id,
          tabID: effect.tabID,
          url: effect.url,
          title: effect.title,
          label: effect.title || addressParts(effect.url).host || effect.url,
          comment: effect.comment,
        }),
      )
    })
  }

  const recent = () => props.model.visits().slice(0, RECENT)

  const pageTarget = () => {
    const tab = state()
    const session = props.session
    const url = tab?.url ?? ""
    const id = tab?.id
    const generation = tab?.generation
    const failed = () => plugin.toast.show({ variant: "error", title: plugin.t("menu.failed") })
    const current = () =>
      props.session.key === session.key &&
      state()?.id === id &&
      state()?.generation === generation &&
      state()?.url === url

    return {
      source: source(),
      serverFile: serverFile(),
      open:
        externalPage(url, session.server.local) &&
        (!tab?.loadError || externalAction(url, session.server.local) === "browser"),
      reveal: externalAction(url, session.server.local) === "reveal",
      openPage() {
        if (!id || !current()) return failed()
        void props.model.openPage(session, id, url).catch(failed)
      },
      revealFile() {
        if (!id || !current()) return failed()
        void props.model.revealFile(session, id)?.catch(failed)
      },
    }
  }

  const [menuPage, setMenuPage] = createSignal<ReturnType<typeof pageTarget>>()

  const closeOverlay = () => dispatchOverlay({ type: "overlay.cancelled" })
  const toggleInspect = () => dispatchOverlay({ type: "picker.toggled", context: context() })

  const focusAddress = () => addressField()?.focus()

  // Cookies came in: the offer stays to say so, and the page loads again with them, so a signed-out site opens signed
  // in.
  const imported = () => {
    const tab = state()
    setConfirming(true)

    if (tab && address()) command({ type: "reload", tabID: tab.id })
  }

  // A passkey sign-in this browser cannot do: the import opens on the page's site, chosen already only in a tab of the
  // person's. The notice stays until an import brought cookies, which then load the page again; a cancelled import
  // leaves it, to try again.
  const owner = getOwner()

  const importSignIn = (tabID: Browser.TabID, passkey: { site?: string; choose: boolean }) =>
    runWithOwner(owner, () =>
      plugin.dialogs.open((dialog) => (
        <SiteChooserDialog
          site={passkey.site ? { name: passkey.site, choose: passkey.choose } : undefined}
          imported={() => {
            void props.model.answerNotice(props.session, tabID, true).catch(() => undefined)
            command({ type: "reload", tabID })
          }}
          close={() => dialog.close()}
        />
      )),
    )

  const submitOverlay = (value: string) => dispatchOverlay({ type: "overlay.submitted", value, context: context() })

  const sendOverlay = createMemo(() => {
    const delivery = props.screen.composer.delivery()

    return {
      label: plugin.t(sendLabels[delivery ?? "send"]),
      keys: [mac ? "⌘" : plugin.t("common.key.ctrl"), "⏎"],
      disabled: delivery === undefined,
      onSubmit: (value: string) =>
        dispatchOverlay({ type: "overlay.submitted", value, context: context(), send: true }),
    }
  })

  const openNote = () => dispatchOverlay({ type: "note.opened", context: context() })

  const zoomed = () => !!address() && (page()?.zoom ?? 1) !== 1

  // Keep the grip gutters in the measured layout while an annotation freezes the page.
  const resizable = () => toolbarVisible() && !zoomed() && embed()

  const dimensions = () => ({
    width: Math.round((available().width * windowZoom()) / (page()?.zoom ?? 1)),
    height: Math.round((available().height * windowZoom()) / (page()?.zoom ?? 1)),
  })

  const viewportMessage = () => {
    if (notice() === "failed") return plugin.t("viewport.fitFailed")

    if (notice() === "zoom") return plugin.t("viewport.zoomExit")

    if (zoomed()) return plugin.t("viewport.zoomPrompt")
  }

  const zoomPage = (direction: "in" | "out" | "reset") => {
    const tab = state()

    if (tab) props.model.zoom(props.session, tab.id, direction)
  }

  const copyLink = () => {
    const url = address()

    if (!url || serverFile()) return
    void system.copy(url).then(
      () => showToast({ title: plugin.t("common.copied") }),
      () => showToast({ title: plugin.t("link.copyFailed") }),
    )
  }

  // What can help on the error page: loading again, and for a certificate problem on this computer's own address the
  // system browser, where a development certificate is often trusted.
  const failureActions = () => {
    const view = loadFailed()
    const tab = state()

    if (!view || !tab) return []
    const url = address()
    const local = view.kind === "insecure" && URL.canParse(url) && loopback(new URL(url).hostname)

    return [
      ...(view.reload
        ? [{ label: plugin.t("action.reload"), run: () => command({ type: "reload", tabID: tab.id }) }]
        : []),
      ...(local && pageTarget().open ? [{ label: plugin.t("external.open"), run: () => pageTarget().openPage() }] : []),
    ]
  }

  // Snapshot the surface in native DIPs at pick time so the spotlight scales with the still.
  const pickedRect = createMemo(() => comment()?.element.rect)

  const capture = createMemo(() => {
    const rect = pickedRect()

    if (!rect) return
    const surface = untrack(size)
    const zoom = untrack(windowZoom)

    return { rect, width: surface.width * zoom, height: surface.height * zoom }
  })

  const spotlight = () => {
    const original = capture()

    if (!original?.width || !original.height) return
    const rect = original.rect
    const x = size().width / original.width
    const y = size().height / original.height

    return { x: rect.x * x, y: rect.y * y, width: rect.width * x, height: rect.height * y }
  }

  // The page area under the toolbar and its bars. An extension's popup opens at its top edge.
  const [origin, setOrigin] = createSignal({ x: 0, y: 0 })

  // The spotlight scrolls with the still. Translate its page coordinates to the visible pane for the editor.
  const trackPage = (surface: HTMLDivElement) => {
    const port = refs.preview

    if (!port) return

    const measure = () => {
      if (!refs.backdrop) return
      const page = surface.getBoundingClientRect()
      const pane = refs.backdrop.getBoundingClientRect()

      setOrigin({ x: page.left - pane.left, y: page.top - pane.top })
    }

    onMount(measure)
    createResizeObserver([surface, port], measure)
    createEventListener(port, "scroll", measure, { passive: true })
  }

  const placement = () => {
    const rect = spotlight()

    if (!rect) return
    const pane = available()
    const gap = 8
    const width = Math.max(0, Math.min(320, pane.width - gap * 2))
    // The editor scrolls rather than growing past the surface, so its actions stay reachable.
    const surfaceHeight = Math.max(0, pane.height - gap * 2)
    // Pick the opening side from its first measurement, then grow upward from that bottom edge.
    const initialHeight = Math.min(comment()?.editorInitialHeight || 80, surfaceHeight)
    const y = origin().y + rect.y
    const left = Math.min(Math.max(gap, origin().x + rect.x), Math.max(gap, pane.width - width - gap))
    const below = Math.max(gap, y + rect.height + gap)
    const above = y - gap - initialHeight

    const openingTop =
      below + initialHeight <= pane.height - gap
        ? below
        : above >= gap
          ? above
          : Math.max(gap, pane.height - initialHeight - gap)

    const bottom = Math.min(openingTop + initialHeight, pane.height - gap)
    const maxHeight = Math.max(0, bottom - gap)
    const height = Math.min(comment()?.editorHeight || initialHeight, maxHeight)
    const top = Math.max(gap, bottom - height)

    return { left, top, width, maxHeight }
  }

  onCleanup(
    props.model.mount({
      visible,
      address,
      reload: (ignoreCache) => {
        const tab = state()

        if (tab) command({ type: "reload", tabID: tab.id, ignoreCache })
      },
      close: () => {
        const tab = state()

        if (tab) props.model.close(props.session, tab.id)
      },
      inspectable,
      inspect: toggleInspect,
      toggleToolbar: () => {
        toggleToolbar()
        // The toggle is an item of the refs.options menu, so the shortcut leaves the keyboard where choosing that item
        // does: on the menu's button, which stays when a closing toolbar takes the focused control with it.
        refs.options?.focus({ preventScroll: true, focusVisible: true })
      },
      focusAddress,
      find: () => find({ type: "open" }),
      findMatch: (type) => find({ type }),
      // Dispatched inside the pane, so keybinds scoped to it, such as closing the browser tab, apply.
      press: (event) => {
        if (!visible()) return
        refs.root?.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: event.key,
            code: event.code,
            ctrlKey: event.ctrl,
            metaKey: event.meta,
            shiftKey: event.shift,
            altKey: event.alt,
            bubbles: true,
            cancelable: true,
            composed: true,
          }),
        )
      },
      // A focusin inside the pane, so the app's focus tracking sees the page's focus as the side panel's.
      focused: () => refs.root?.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true })),
    }),
  )

  // The pane stays mounted when another session is routed; it listens to the routed session's picker.
  createKeyed(
    () => props.session.key,
    (sessionKey) =>
      onCleanup(
        props.model.onInspect({ key: sessionKey }, (event) =>
          dispatchOverlay({
            type: "inspect.reported",
            sessionKey,
            tabID: event.tabID,
            active: event.active,
            element: event.element,
            context: context(),
          }),
        ),
      ),
  )

  // A tab the user just opened starts in its address field, once its blank page is on screen. Syncs DOM focus.
  createKeyed(
    () => (visible() && empty() ? state()?.id : undefined),
    (tabID) => {
      if (props.model.opened(props.session, tabID)) focusAddress()
    },
  )

  // Syncs main's native picker and highlight with the page on screen: the overlay machine stops a picker whose tab was
  // switched away, hidden or made uninspectable, and closes a comment or note whose tab was switched away.
  createKeyed(
    () => ({ sessionKey: props.session.key, tabID: state()?.id, visible: visible(), inspectable: inspectable() }),
    () => dispatchOverlay({ type: "context.changed", context: context() }),
    {
      equals: (previous, next) =>
        previous.sessionKey === next.sessionKey &&
        previous.tabID === next.tabID &&
        previous.visible === next.visible &&
        previous.inspectable === next.inspectable,
    },
  )
  onCleanup(() => dispatchOverlay({ type: "disposed" }))
  // The page does not have focus while the picker waits for a hover, so Escape reaches the app.
  createEventListener(
    window,
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !capturesEscape(untrack(overlay))) return
      event.preventDefault()
      event.stopPropagation()
      dispatchOverlay({ type: "escape.pressed" })
    },
    { capture: true },
  )

  createResizeObserver(
    () => refs.preview,
    (rect) => setAvailable({ width: rect.width, height: rect.height }),
  )

  return {
    plugin,
    keybinds,
    embeds,
    system,
    panel,
    visible,
    state,
    address,
    failed,
    loadFailed,
    serverFile,
    offline,
    suspended,
    command,
    profile,
    source,
    setConfirming,
    offering,
    extensions,
    extensionsButton,
    chooseExtension,
    page,
    available,
    addressField,
    setAddressField,
    empty,
    shown,
    embed,
    find,
    pageFailure,
    barFailure,
    prompt,
    promptKey,
    guarded,
    promptFocus,
    answer,
    inspectable,
    windowZoom,
    fixedViewport,
    fit,
    size,
    embedVisible,
    tabID,
    toolbarContext,
    toolbarVisible,
    notice,
    dispatchToolbar,
    toggleToolbar,
    overlayed,
    picking,
    comment,
    note,
    context,
    attach,
    dispatchOverlay,
    recent,
    pageTarget,
    menuPage,
    setMenuPage,
    closeOverlay,
    toggleInspect,
    focusAddress,
    imported,
    importSignIn,
    submitOverlay,
    sendOverlay,
    openNote,
    zoomed,
    resizable,
    dimensions,
    viewportMessage,
    zoomPage,
    copyLink,
    failureActions,
    capture,
    spotlight,
    trackPage,
    placement,
  }
}

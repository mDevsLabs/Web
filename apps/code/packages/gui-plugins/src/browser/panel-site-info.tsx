import { Popover } from "@kobalte/core/popover"
import { Button } from "@mdevs/mai-ui/button"
import { Icon } from "@mdevs/mai-ui/icon"
import type { IconName } from "@mdevs/mai-ui/icons/catalog"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { showToast } from "@mdevs/mai-ui/toast"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { createMemo, createSignal, onCleanup, Show, type JSX } from "solid-js"
import { usePlugin } from "@mdevs/mai-plugin/gui"
import { addressParts, connection } from "./address"
import {
  initialSiteState,
  SITE_CLEAR_TIMEOUT_MS,
  SITE_LOAD_TIMEOUT_MS,
  siteView,
  transitionSite,
  type SiteEffect,
  type SiteEvent,
} from "./site-machine"
import type { SiteViews } from "./panel-state"

/** The title of a row of the address field's list: a page's own, or the text a search row searches for. */
const connections = {
  secure: { icon: "lock", title: "site.secure", description: "site.secure.description" },
  insecure: { icon: "outline-hexagonal-warning", title: "site.insecure", description: "site.insecure.description" },
  local: { icon: "monitor", title: "site.local", description: "site.local.description" },
  file: { icon: "folder", title: "site.file", description: "site.file.description" },
  workspace: { icon: "folder", title: "preview.workspace", description: "site.file.description" },
} as const

/**
 * What the page can do and what can reach it, under the site button at the address field's start: its connection,
 * its stored data, the permissions it never gets, the agent's access, and the network it loads through.
 */
export function SiteInformation(props: {
  url: string
  server: string | undefined
  /** The page's cookie count; undefined while the pane cannot answer. */
  site: () => Promise<{ cookies: number }> | undefined
  clear: () => Promise<void> | undefined
  clearCache: () => Promise<void> | undefined
}) {
  const plugin = usePlugin()
  const [siteState, setSiteState] = createSignal(initialSiteState)
  // Whether a pointer opened the popover, so closing it returns focus without a focus ring.
  const [pointer, setPointer] = createSignal(false)
  const view = createMemo(() => siteView(siteState()))
  // The second view, "Site settings"; the popover opens on the first.
  const [detailed, setDetailed] = createSignal(false)
  // The control that leads to the other view, which takes the keyboard when the view changes.
  const views: SiteViews = {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let trigger: HTMLButtonElement | undefined

  const showDetails = (shown: boolean) => {
    setDetailed(shown)
    queueMicrotask(() => (shown ? views.back : views.open)?.focus({ preventScroll: true }))
  }

  const dispatch = (event: SiteEvent) => {
    const next = transitionSite(siteState(), event)
    setSiteState(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: SiteEffect) => {
    if (effect.type === "notify-clear-failed") return showToast({ title: plugin.t("site.clearFailed") })
    const attempt = effect.attempt
    const phase = effect.type === "load" ? "loading" : "clearing"
    clearTimeout(timer)
    timer = setTimeout(
      () => dispatch({ type: "timeout", phase, attempt }),
      effect.type === "load" ? SITE_LOAD_TIMEOUT_MS : SITE_CLEAR_TIMEOUT_MS,
    )

    if (effect.type === "load") {
      const pending = props.site()

      if (!pending) return dispatch({ type: "load.failed", attempt })
      void pending.then(
        (value) => dispatch({ type: "load.succeeded", attempt, cookies: value.cookies }),
        () => dispatch({ type: "load.failed", attempt }),
      )

      return
    }

    const pending = effect.type === "clear-cache" ? props.clearCache() : props.clear()

    if (!pending) return dispatch({ type: "clear.failed", attempt })
    void pending.then(
      () => dispatch({ type: "clear.succeeded", attempt }),
      () => dispatch({ type: "clear.failed", attempt }),
    )
  }

  onCleanup(() => {
    clearTimeout(timer)
    dispatch({ type: "disposed" })
  })

  const kind = () => {
    const value = connection(props.url)

    return value ? connections[value] : undefined
  }

  // Only web pages have cookies and ask for permissions; a workspace file has neither.
  const web = () => {
    const value = connection(props.url)

    return !!value && value !== "file" && value !== "workspace"
  }

  const cookieDetail = () => {
    const current = view()

    if (current.failed) return plugin.t("site.cookies.failed")

    return current.cookies === undefined ? undefined : plugin.plural("site.cookies.count", current.cookies)
  }

  return (
    <Popover
      open={view().open}
      placement="bottom-start"
      gutter={8}
      shift={-10}
      modal={false}
      onOpenChange={(open) => {
        if (!open) setDetailed(false)
        dispatch({ type: "open.changed", open })
      }}
    >
      <Tooltip placement="top" value={plugin.t("site.info")}>
        <Popover.Trigger
          ref={trigger}
          as={IconButton}
          type="button"
          onPointerDown={() => setPointer(true)}
          onKeyDown={() => setPointer(false)}
          variant="ghost-muted"
          size="small"
          aria-label={plugin.t("site.info")}
          icon={<Icon name="sliders" />}
        />
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          data-component="browser-site"
          // Escape leaves "Site settings" for the first view before it closes the popover.
          onEscapeKeyDown={(event: KeyboardEvent) => {
            if (!detailed()) return
            event.preventDefault()
            showDetails(false)
          }}
          data-browser-popup
          // The panel takes focus itself rather than its close button, so a pointer opening shows no focus ring there.
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault()

            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
          }}
          // Focus returns to the trigger on close, which Chromium rings after Escape; a pointer opening keeps it unringed.
          onCloseAutoFocus={(event: Event) => {
            if (!pointer()) return
            event.preventDefault()
            const active = document.activeElement

            // An outside press already moved focus where it belongs.
            if (active && active !== document.body && !active.closest('[data-component="browser-site"]')) return
            trigger?.focus({ preventScroll: true, focusVisible: false })
          }}
        >
          {/* Two views in one popover: what a person wants to know first, then everything else one step away. */}
          <Show
            when={detailed()}
            fallback={
              <>
                <div data-slot="browser-site-row">
                  <span data-slot="browser-site-icon">
                    <Icon name="outline-globe" />
                  </span>
                  <Popover.Title data-slot="browser-site-host" dir="ltr">
                    {addressParts(props.url).host || props.url}
                  </Popover.Title>
                </div>
                <div data-slot="browser-site-separator" aria-hidden="true" />
                <Show when={kind()}>
                  {(value) => (
                    <SiteRow
                      icon={value().icon}
                      title={plugin.t(value().title)}
                      detail={plugin.t(value().description)}
                    />
                  )}
                </Show>
                <button
                  ref={views.open}
                  type="button"
                  data-slot="browser-site-row"
                  data-action="browser-site-settings"
                  onClick={() => showDetails(true)}
                >
                  <span data-slot="browser-site-icon">
                    <Icon name="outline-sliders" />
                  </span>
                  <span class="min-w-0 flex-1 text-start">{plugin.t("site.settings")}</span>
                  <span data-slot="browser-site-icon" class="rtl:-scale-x-100">
                    <Icon name="outline-chevron-right" />
                  </span>
                </button>
              </>
            }
          >
            <div data-slot="browser-site-row">
              {/* The back control stands in the icon column and the heading in the text column, as in every row. */}
              <span data-slot="browser-site-icon">
                <IconButton
                  ref={views.back}
                  type="button"
                  variant="ghost-muted"
                  size="small"
                  class="rtl:-scale-x-100"
                  aria-label={plugin.t("site.back")}
                  onClick={() => showDetails(false)}
                  icon={<Icon name="outline-arrow-left" />}
                />
              </span>
              <span class="flex min-w-0 flex-1 items-baseline gap-2">
                <Popover.Title class="m-0 shrink-0" style={{ font: "inherit" }}>
                  {plugin.t("site.settings")}
                </Popover.Title>
                <span data-slot="browser-site-detail" dir="ltr" class="min-w-0 flex-1 truncate text-end">
                  {addressParts(props.url).host}
                </span>
              </span>
            </div>
            <div data-slot="browser-site-separator" aria-hidden="true" />
            <Show when={web()}>
              <SiteRow icon="outline-cookie" title={plugin.t("site.cookies")} detail={cookieDetail()}>
                <Button
                  size="small"
                  variant="neutral"
                  disabled={view().actionDisabled}
                  onClick={() => dispatch(view().failed ? { type: "retry" } : { type: "clear.clicked" })}
                >
                  {plugin.t(view().failed ? "common.retry" : "site.cookies.clear")}
                </Button>
              </SiteRow>
              {/* What it does not do stands under it, so nobody fears losing a sign-in. */}
              <SiteRow
                icon="file-document"
                title={plugin.t("site.cache")}
                detail={plugin.t("site.clearCache.description")}
              >
                <Button
                  size="small"
                  variant="neutral"
                  aria-label={plugin.t("site.clearCache")}
                  disabled={view().actionDisabled || view().failed}
                  onClick={() => dispatch({ type: "clear-cache.clicked" })}
                >
                  {plugin.t("site.cookies.clear")}
                </Button>
              </SiteRow>
              <SiteRow
                icon="outline-eye-slash"
                title={plugin.t("site.permissions")}
                detail={plugin.t("site.permissions.description")}
              />
            </Show>
            <SiteRow icon="select-element" title={plugin.t("site.agent")} detail={plugin.t("site.agent.description")} />
            <Show when={props.server}>
              {(server) => <SiteRow icon="server" title={plugin.t("site.network", { server: server() })} />}
            </Show>
          </Show>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  )
}

function SiteRow(props: { icon: IconName; title: string; detail?: string; children?: JSX.Element }) {
  return (
    <div data-slot="browser-site-row">
      <span data-slot="browser-site-icon">
        <Icon name={props.icon} />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span>{props.title}</span>
        <Show when={props.detail}>{(detail) => <span data-slot="browser-site-detail">{detail()}</span>}</Show>
      </div>
      {props.children}
    </div>
  )
}

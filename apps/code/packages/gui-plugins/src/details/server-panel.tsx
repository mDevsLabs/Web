import { Icon } from "@mdevs/mai-ui/icon"
import { MenuScroll } from "@mdevs/mai-ui/menu-scroll"
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { createKeyed, usePlugin } from "@mdevs/mai-plugin/gui"
import { createFlyoutMotion } from "./flyout-motion"
import {
  flyoutActive,
  flyoutAnchor,
  flyoutPane,
  initialFlyoutState,
  sameAnchor,
  transitionFlyout,
  type FlyoutAnchor,
  type FlyoutEvent,
  type FlyoutState,
  type Service,
} from "./flyout-machine"

import {
  services,
  ServiceProps,
  ServiceSource,
  useMcp,
  usePlugins,
  useSkills,
  ServiceBody,
  ServiceFooter,
  focusables,
  insideTriangle,
} from "./server-panel-hooks"
import { McpControllers } from "./server-panel-mcp"
export type { McpControllers } from "./server-panel-mcp"

export function SessionServerPanel(props: ServiceProps & { mcp: McpControllers }) {
  const ctx = usePlugin()
  const name = () => (ctx.servers.list().length < 2 ? ctx.t("server") : props.session.server.name)

  return (
    <Show
      when={props.directory}
      keyed
      fallback={
        <section class="session-summary-card" data-section="server">
          <ServerHeading name={name()} />
        </section>
      }
    >
      {(directory) => (
        // Another server starts its lists and flyout afresh.
        <Show when={props.session.server.id} keyed>
          <ServiceMenu
            session={props.session}
            directory={directory}
            shown={props.shown}
            name={name()}
            mcp={props.mcp}
            onClose={props.onClose}
          />
        </Show>
      )}
    </Show>
  )
}

function ServerHeading(props: { name: string }) {
  return (
    <h2 class="session-summary-row session-summary-heading">
      <span dir="auto" class="session-summary-label">
        {props.name}
      </span>
    </h2>
  )
}

function ServiceMenu(props: ServiceProps & { name: string; mcp: McpControllers }) {
  const ctx = usePlugin()
  const id = createUniqueId()
  const motion = createFlyoutMotion()

  const [flyoutState, setFlyoutState] = createSignal<FlyoutState>(initialFlyoutState)

  // Each list's measured height, and whether it scrolls.
  const [sizes, setSizes] = createStore<{
    heights: Partial<Record<Service, number>>
    overflow: Partial<Record<Service, boolean>>
  }>({ heights: {}, overflow: {} })

  const sources: Record<Service, ServiceSource> = {
    mcp: useMcp(props, props.mcp, () => dispatch({ type: "close", focusRow: false })),
    plugins: usePlugins(props),
    skills: useSkills(props),
  }

  // Memos, so a pointer aiming across rows, which replaces the state on each new target, rewrites nothing on screen.
  const active = createMemo(() => flyoutActive(flyoutState()))
  const pane = createMemo(() => flyoutPane(flyoutState()))
  const anchor = createMemo(() => flyoutAnchor(flyoutState()), undefined, { equals: sameAnchor })

  const height = () => {
    const current = pane()

    return (current ? (sizes.heights[current] ?? 0) : 0) + 4
  }

  // Beside its row, kept inside the viewport.
  const offset = () => Math.max(-anchor().above, Math.min(anchor().row - 2, anchor().below - height()))

  const rows: Partial<Record<Service, HTMLButtonElement>> = {}
  const panes: Partial<Record<Service, HTMLElement>> = {}
  const scrollers: Partial<Record<Service, HTMLElement>> = {}
  let flyout: HTMLDivElement | undefined
  let surface: HTMLDivElement | undefined
  // The flyout's containing block in the viewport, measured when a list opens and on scroll or resize, so pointer
  // moves never read layout.
  const bounds = { left: 0, right: 0, top: 0 }
  // The two latest pointer positions at least 2px apart, which give the pointer's heading.
  const trail = { x: 0, y: 0, px: 0, py: 0 }
  let aimTimer: ReturnType<typeof setTimeout> | undefined

  // Places the flyout beside a row: where the row sits in the containing block, and the room around it. Undefined
  // while the flyout or the row is not laid out.
  const measure = (service: Service): FlyoutAnchor | undefined => {
    const row = rows[service]
    const box = flyout?.offsetParent

    if (!row || !box || !surface) return
    const base = box.getBoundingClientRect()

    bounds.left = base.left
    bounds.right = base.right
    bounds.top = base.top

    return {
      row: row.getBoundingClientRect().top - base.top,
      above: base.top - 16,
      below: window.innerHeight - 16 - base.top,
    }
  }

  const dispatch = (event: FlyoutEvent) => {
    const previous = untrack(flyoutState)
    const next = transitionFlyout(previous, event)

    // Focus returns to the row before the list goes inert, so it never falls to the document.
    next.effects.forEach((effect) => {
      if (effect.type === "focus-row") rows[effect.service]?.focus()
    })

    if (next.state !== previous)
      commit(
        next.state,
        next.effects.some((effect) => effect.type === "snap-open"),
      )

    next.effects.forEach((effect) => {
      if (effect.type === "schedule-aim") {
        clearTimeout(aimTimer)
        aimTimer = setTimeout(
          () => dispatch({ type: "aim.due", attempt: effect.attempt, anchor: measure(effect.target) }),
          effect.delayMs,
        )
      }

      if (effect.type === "cancel-aim") clearTimeout(aimTimer)

      if (effect.type === "refresh") sources[effect.service].refresh()

      if (effect.type === "focus-pane") {
        const element = panes[effect.service]

        if (element) (focusables(element)[0] ?? element).focus()
      }
    })
  }

  // The first open lands beside its row at its list's height; later switches glide and resize.
  const commit = (state: FlyoutState, snap: boolean) => {
    if (!snap || !flyout || !surface) return void setFlyoutState(state)
    flyout.style.transition = "none"
    surface.style.transition = "none"
    setFlyoutState(state)
    void flyout.offsetHeight
    flyout.style.removeProperty("transition")
    surface.style.removeProperty("transition")
  }

  // Moving between rows switches at once, except while the pointer heads for the open flyout across other rows.
  const hover = (event: PointerEvent) => {
    if (event.pointerType === "touch") return

    if (Math.hypot(event.clientX - trail.x, event.clientY - trail.y) >= 2) {
      trail.px = trail.x
      trail.py = trail.y
      trail.x = event.clientX
      trail.y = event.clientY
    }

    const current = active()

    // A closed flyout opens when the pointer enters a row, so a pointer resting where Escape closed it stays put.
    if (!current) return
    const target = event.target

    const service =
      target instanceof Node ? services.find((item) => rows[item.type]?.contains(target))?.type : undefined

    const heading = !!service && service !== current && aiming(event)

    dispatch({
      type: "row.moved",
      service,
      aiming: heading,
      anchor: service && service !== current && !heading ? measure(service) : undefined,
    })
  }

  // Whether the pointer's last step points into the open flyout: inside the triangle from its previous position to
  // the flyout's near edge.
  const aiming = (event: PointerEvent) => {
    // The flyout sits against the containing block's inline start, where it is heading rather than where it is.
    const edge = ctx.locale.direction() === "rtl" ? bounds.right : bounds.left
    const top = bounds.top + offset()

    return insideTriangle(
      { x: event.clientX, y: event.clientY },
      { x: trail.px, y: trail.py },
      { x: edge, y: top - 8 },
      { x: edge, y: top + height() + 8 },
    )
  }

  const keydown = (event: KeyboardEvent) => {
    const target = event.target

    if (!(target instanceof HTMLElement)) return
    const rtl = ctx.locale.direction() === "rtl"
    const into = rtl ? "ArrowLeft" : "ArrowRight"
    const back = rtl ? "ArrowRight" : "ArrowLeft"
    const row = services.findIndex((item) => rows[item.type] === target)

    if (row !== -1) {
      if (event.key === into) {
        event.preventDefault()
        const service = services[row].type
        dispatch({ type: "row.activated", service, focus: true, shown: props.shown, anchor: measure(service) })
      }

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
      event.preventDefault()
      const next = services[(row + (event.key === "ArrowDown" ? 1 : services.length - 1)) % services.length].type
      rows[next]?.focus()
      // An open flyout follows the focused row.
      dispatch({ type: "row.moved", service: next, aiming: false, anchor: active() ? measure(next) : undefined })

      return
    }

    const current = pane()
    const element = current ? panes[current] : undefined

    if (!element?.contains(target)) return

    if (event.key === back) {
      event.preventDefault()
      dispatch({ type: "close", focusRow: true })

      return
    }

    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const items = focusables(element)
    const index = items.findIndex((item) => item === target || item.contains(target))
    const step = event.key === "ArrowDown" ? 1 : -1
    items[index === -1 ? 0 : (index + step + items.length) % items.length]?.focus()
  }

  // Hiding the details closes the flyout, so a pending aim cannot reopen it and each list refreshes on the next open.
  createKeyed(
    () => props.shown,
    () => undefined,
    { otherwise: () => dispatch({ type: "hidden" }) },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  // While a list is open: Escape closes only the flyout, before the details popover's own Escape handling sees it,
  // and scrolling or resizing measures the flyout's place again.
  createKeyed(
    () => active() !== undefined,
    () => {
      const remeasure = () => {
        const service = active()

        if (service) dispatch({ type: "remeasured", anchor: measure(service) })
      }

      const escape = (event: KeyboardEvent) => {
        const focused = document.activeElement

        if (event.key !== "Escape" || !focused || !flyout?.offsetParent?.contains(focused)) return
        event.preventDefault()
        event.stopPropagation()
        dispatch({ type: "close", focusRow: !!flyout?.contains(focused) })
      }

      document.addEventListener("keydown", escape, true)
      document.addEventListener("scroll", remeasure, { capture: true, passive: true })
      window.addEventListener("resize", remeasure)
      onCleanup(() => {
        document.removeEventListener("keydown", escape, true)
        document.removeEventListener("scroll", remeasure, true)
        window.removeEventListener("resize", remeasure)
      })
    },
  )

  // Measures each list, so the flyout clips to the one on show and knows when it scrolls.
  const observer = new ResizeObserver((entries) =>
    entries.forEach((entry) => {
      const service = services.find((item) => panes[item.type]?.contains(entry.target))?.type
      const element = service ? panes[service] : undefined
      const scroller = service ? scrollers[service] : undefined

      if (!service || !element || !scroller) return
      setSizes("heights", service, element.offsetHeight)
      setSizes("overflow", service, scroller.scrollHeight > scroller.clientHeight + 1)
    }),
  )

  onCleanup(() => observer.disconnect())

  return (
    <>
      <section class="session-summary-card" data-section="server" onKeyDown={keydown}>
        <ServerHeading name={props.name} />
        <div
          class="session-summary-rows"
          onPointerMove={hover}
          onPointerLeave={() => dispatch({ type: "aim.cancelled" })}
        >
          <For each={services}>
            {(service) => {
              const source = sources[service.type]

              return (
                <button
                  ref={(element) => (rows[service.type] = element)}
                  type="button"
                  class="session-summary-row session-service-trigger"
                  data-expanded={active() === service.type || undefined}
                  aria-expanded={active() === service.type}
                  aria-controls={`${id}-${service.type}`}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "touch" || active() !== undefined) return
                    dispatch({
                      type: "row.entered",
                      service: service.type,
                      shown: props.shown,
                      anchor: measure(service.type),
                    })
                  }}
                  onClick={(event) =>
                    dispatch({
                      type: "row.activated",
                      service: service.type,
                      focus: event.detail === 0,
                      shown: props.shown,
                      anchor: measure(service.type),
                    })
                  }
                >
                  <Icon name={service.icon} class="shrink-0 text-v2-icon-icon-muted" />
                  <span class="session-summary-label">{ctx.t(service.label)}</span>
                  <Show when={source.view.status === "ready"}>
                    <Show when={source.failed}>
                      <span class="session-service-dot" data-status="failed" aria-hidden="true" />
                    </Show>
                    <Show when={source.count}>
                      <span class="session-service-count" aria-hidden="true">
                        {source.count}
                      </span>
                    </Show>
                  </Show>
                  <Icon
                    name="chevron-right"
                    class="session-summary-menu-indicator session-service-chevron shrink-0 text-v2-icon-icon-muted"
                  />
                </button>
              )
            }}
          </For>
        </div>
      </section>
      <div
        ref={flyout}
        class="session-service-flyout"
        data-open={active() !== undefined || undefined}
        data-motion={motion() || undefined}
        inert={active() === undefined || undefined}
        style={{ transform: `translateY(${offset()}px)` }}
        onKeyDown={keydown}
        onPointerEnter={() => dispatch({ type: "aim.cancelled" })}
      >
        <div class="session-service-flyout-body">
          <div ref={surface} class="session-service-flyout-surface" style={{ "--flyout-height": `${height()}px` }}>
            <For each={services}>
              {(service) => {
                const source = sources[service.type]

                return (
                  <div
                    ref={(element) => {
                      panes[service.type] = element
                      observer.observe(element)
                    }}
                    id={`${id}-${service.type}`}
                    class="session-service-pane"
                    role="group"
                    tabIndex={-1}
                    aria-label={ctx.t(service.label)}
                    aria-busy={source.view.busy}
                    data-service={service.type}
                    data-active={pane() === service.type || undefined}
                    data-overflow={sizes.overflow[service.type] || undefined}
                    inert={pane() !== service.type || undefined}
                  >
                    <MenuScroll
                      class="min-h-0"
                      viewportClass="session-service-scroll"
                      viewportRef={(element) => (scrollers[service.type] = element)}
                    >
                      <div ref={(element) => observer.observe(element)} class="session-service-pane-content">
                        <ServiceBody source={source}>
                          <source.Body />
                        </ServiceBody>
                      </div>
                    </MenuScroll>
                    <ServiceFooter source={source} />
                  </div>
                )
              }}
            </For>
          </div>
        </div>
      </div>
    </>
  )
}

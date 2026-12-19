import { type Virtualizer, type VirtualItem } from "@tanstack/solid-virtual"
import { ScrollView } from "@mdevs/mai-ui/scroll-view"
import { Icon } from "@mdevs/mai-ui/icon"
import { Predicate } from "effect"
import { TimelineRow } from "@mdevs/mai-session-ui/timeline/projection"
import { useLanguage } from "@/runtime/i18n/language"
import { createMemo, createSignal, onCleanup, onMount, Show, type Accessor, type JSX } from "solid-js"
import { Key } from "@solid-primitives/keyed"
import type { createTimelineProjection } from "./projection"
import { prefersReducedMotion } from "@mdevs/mai-ui/motion"
import type { TimelineFollow } from "./follow"

export const fallbackItemSize = 60

export const pendingMarkdown = '[data-component="markdown"]:not([data-markdown-ready])'

export const upwardKeys = new Set(["up", "page-up", "home"])

export const settledEvent = { type: "scroll.settled", atReachableEnd: false } as const

export const settledAtEndEvent = { type: "scroll.settled", atReachableEnd: true } as const

export const touchStartEvent = { type: "touch.start", nested: false } as const

export const nestedTouchStartEvent = { type: "touch.start", nested: true } as const

export const touchEndEvent = { type: "touch.end", scrolling: false } as const

export const touchMomentumEvent = { type: "touch.end", scrolling: true } as const

export const pointerDownEvent = { type: "pointer.down" } as const

export const pointerUpEvent = { type: "pointer.up" } as const

/** A row on screen: its key, the row it draws and where TanStack places it. */
export type MountedRow = { key: string; row: TimelineRow.TimelineRow; item: VirtualItem }

export const cache = new Map<
  string,
  {
    measurements: VirtualItem[]
    toolOpen: Record<string, boolean | undefined>
    patchGroupKeys: Map<string, string>
    presentationKey?: string
  }
>()

export type Projection = Pick<
  ReturnType<typeof createTimelineProjection>,
  "activeMessageID" | "messageByID" | "messageLastRowIndex" | "messageRowIndex" | "rowByKey" | "rows"
>

export type Input = {
  active?: Accessor<boolean>
  sessionKey: Accessor<string>
  presentationKey?: Accessor<string>
  /** Whether what the user opened or closed survives a change of detail setting, as in the New timeline. */
  keepsDisclosure?: boolean
  projection: Projection
  showHeader: Accessor<boolean>
  /** Whether the timeline follows the newest content. Drives every anchoring decision. */
  follow: TimelineFollow
  scroll: Accessor<{ overflow: boolean; jump: boolean }>
  onResumeScroll: (behavior?: ScrollBehavior) => void
  focusComposer?: () => void
  setScrollRef: (element: HTMLDivElement | undefined) => void
  /** The rows' content changed height. */
  onContentResize: () => void
  /** Height of the composer region floating over the timeline's bottom edge, where the timeline fades out. */
  bottomInset?: Accessor<number>
  /** Room the status line needs past the 36px lane, so it keeps its gap to the activity pill. */
  tailExtra?: Accessor<number>
  setVisibleRef?: (element: HTMLDivElement | undefined) => void
  onScheduleScrollState: (element: HTMLDivElement) => void
  onUserScroll: (target?: EventTarget | null) => void
  onHistoryScroll: () => void
  canRenderImmediately?: (
    row: TimelineRow.TimelineRow,
    disclosure: Readonly<Record<string, boolean | undefined>>,
  ) => boolean
  setRevealMessage?: (fn: (id: string, partID?: string) => void) => void
  setScrollToEnd?: (fn: (behavior?: ScrollBehavior) => void) => void
  /** Pages the timeline for keys pressed outside it, such as PageUp in the composer. */
  setPage?: (fn: (direction: 1 | -1) => void) => void
  reveal?: TimelineRouteReveal
}

/** A tool call the route asks this timeline to open on; `consume` marks its history entry attempted. */
export type TimelineRouteReveal = {
  pending: () => { readonly entryKey: string; readonly target: string } | undefined
  consume: (entryKey: string) => void
}

export type ViewProps = {
  header: JSX.Element
  headerInset?: JSX.Element
  bottomSpacer?: JSX.Element
  deferred: (row: TimelineRow.TimelineRow) => boolean
  renderRow: (row: Accessor<TimelineRow.TimelineRow>, onSizeChange?: () => void) => JSX.Element
}

export type TimelineVirtualizerViewCtx = {
  virtualizer: Virtualizer<HTMLDivElement, HTMLDivElement>
  listRoot: Accessor<HTMLDivElement | undefined>
  topOffset: Accessor<number>
  rendering: { scrollAdjustment: number }
  addedKeys: ReadonlySet<string>
  input: Input
  coldHidden: Accessor<boolean>
  getVirtualContent: () => HTMLDivElement | undefined
  setVirtualContent: (el: HTMLDivElement) => void
  setRowLayer: (el: HTMLDivElement) => void
  active: Accessor<boolean>
  setViewRoot: (el: HTMLDivElement) => void
  bottomInset: Accessor<number>
  language: ReturnType<typeof useLanguage>
  bindListRoot: (el: HTMLDivElement) => void
  visibleArea: Accessor<HTMLDivElement | undefined>
  viewRoot: Accessor<HTMLDivElement | undefined>
  prepareNavigation: () => void
  handleListWheel: (event: WheelEvent) => void
  handleListTouchStart: (event: TouchEvent) => void
  handleListKeyDown: (event: KeyboardEvent & { currentTarget: HTMLDivElement }) => void
  handleListScroll: (event: Event & { currentTarget: HTMLDivElement }) => void
  mountedRows: Accessor<MountedRow[]>
  tailSize: Accessor<number>
  setVisibleArea: (el: HTMLDivElement) => void
}

export function createTimelineVirtualizerView(ctx: TimelineVirtualizerViewCtx) {
  return function View(props: ViewProps) {
    // `mounted` only ever holds this row's own key, up to the update that unmounts it.
    function VirtualRow(rowProps: { mounted: Accessor<MountedRow> }) {
      let element: HTMLDivElement
      const initial = rowProps.mounted()
      const item = createMemo(() => rowProps.mounted().item)
      const row = createMemo(() => rowProps.mounted().row)
      const [ready, setReady] = createSignal(initial.item.size <= fallbackItemSize || !props.deferred(initial.row))
      let contentMeasureFrame: number | undefined

      onMount(() => ctx.virtualizer.measureElement(element))
      // Prepending history changes data-index, not the keyed element's identity.
      // Its observer reads the current index and delivers any actual size change.
      onCleanup(() => {
        if (contentMeasureFrame !== undefined) cancelAnimationFrame(contentMeasureFrame)

        // A row that leaves the mounted range takes its focused control with it, and Chromium then leaves focus on
        // <body>. The focus rescue would move it to a control in another row, and focusing that scrolls the timeline
        // to it. The viewport takes focus instead, without scrolling, so the scroll keys keep working.
        if (element.contains(document.activeElement)) ctx.listRoot()?.focus({ preventScroll: true })
        queueMicrotask(() => ctx.virtualizer.measureElement(null))
      })

      return (
        <div
          data-timeline-key={initial.key}
          style={{
            position: "absolute",
            top: `${item().start - ctx.topOffset() - ctx.rendering.scrollAdjustment}px`,
            left: "0",
            width: "100%",
            height: `${item().size}px`,
            overflow: "clip",
            // Room for paint rounding, card shadows and a focus ring (2px at a 2px offset) on a control at the row edge.
            "overflow-clip-margin": Predicate.isTagged(row(), "TurnGap") ? undefined : "5px",
          }}
        >
          <div
            ref={(value) => {
              element = value

              if (
                !Predicate.isTagged(row(), "UserMessage") ||
                !ctx.addedKeys.has(initial.key) ||
                !ctx.input.follow.following() ||
                ctx.coldHidden()
              )
                return
              // The optimistic row can paint before ResizeObserver corrects the tail estimates.
              // Measure the mounted tail and pin it in this render's microtask instead.
              queueMicrotask(() => {
                if (!ctx.input.follow.following() || !ctx.getVirtualContent()?.isConnected) return
                ctx.virtualizer.elementsCache.forEach((item) => {
                  if (item.isConnected)
                    ctx.virtualizer.resizeItem(ctx.virtualizer.indexFromElement(item), item.offsetHeight)
                })
                ctx.virtualizer.resizeItem(item().index, element.offsetHeight)
                ctx.getVirtualContent()!.style.height = `${ctx.virtualizer.getTotalSize()}px`
                ctx.virtualizer.scrollToEnd()
              })
            }}
            data-index={item().index}
            style={{ "min-height": ready() ? undefined : `${initial.item.size}px` }}
          >
            {props.renderRow(row, () => {
              setReady(true)

              if (contentMeasureFrame !== undefined) cancelAnimationFrame(contentMeasureFrame)
              contentMeasureFrame = requestAnimationFrame(() => {
                contentMeasureFrame = undefined

                if (ctx.active() && element.isConnected) ctx.virtualizer.measureElement(element)
              })
            })}
          </div>
        </div>
      )
    }

    return (
      <div ref={ctx.setViewRoot} class="relative w-full h-full min-w-0">
        <div
          class="absolute left-1/2 -translate-x-1/2 z-[60] pointer-events-none transition-[opacity,translate]"
          classList={{
            "opacity-100 translate-y-0 duration-150 ease-[cubic-bezier(.2,.8,.2,1)]":
              ctx.input.scroll().overflow && ctx.input.scroll().jump,
            "opacity-0 translate-y-1 motion-reduce:translate-y-0 duration-[110ms] ease-[cubic-bezier(.4,0,1,1)]":
              !ctx.input.scroll().overflow || !ctx.input.scroll().jump,
          }}
          style={{ bottom: `${ctx.bottomInset() + 32}px` }}
          inert={!ctx.input.scroll().overflow || !ctx.input.scroll().jump}
        >
          <button
            type="button"
            aria-label={ctx.language.t("session.messages.jumpToLatest")}
            class="pointer-events-auto flex items-center justify-center w-8 h-7 px-2 py-1.5 rounded-lg border-none cursor-pointer text-v2-text-text-base backdrop-blur-[2px] hover:bg-[linear-gradient(var(--v2-overlay-simple-overlay-hover),var(--v2-overlay-simple-overlay-hover))] active:bg-[linear-gradient(var(--v2-overlay-simple-overlay-pressed),var(--v2-overlay-simple-overlay-pressed))]"
            style={{
              "background-color": "color-mix(in srgb, var(--v2-background-bg-base) 92%, transparent)",
              "box-shadow": "var(--v2-elevation-raised), 0px 2px 8px var(--v2-background-bg-base)",
            }}
            onClick={(event) => {
              ctx.input.onResumeScroll(prefersReducedMotion() ? "auto" : "smooth")

              // From the keyboard, the button hides under its own focus; the prompt is where the session continues.
              if (event.detail === 0) ctx.input.focusComposer?.()
            }}
          >
            <Icon name="arrow-down" size="normal" aria-hidden="true" />
          </button>
        </div>
        <Show when={ctx.input.showHeader()}>
          {/* The scroll viewport's fade masks anything outside the chat, including the review toggle when open. */}
          <div class="pointer-events-none absolute inset-x-0 top-0 z-30">{props.header}</div>
        </Show>
        <ScrollView
          data-slot="session-timeline-scroll"
          data-focus-scope
          viewportRef={ctx.bindListRoot}
          thumbContainer={ctx.visibleArea()}
          thumbHoverTarget={ctx.viewRoot()}
          onBeforeScroll={ctx.prepareNavigation}
          verticalScrollAdjustment={ctx.rendering.scrollAdjustment}
          onWheel={ctx.handleListWheel}
          onTouchStart={ctx.handleListTouchStart}
          onKeyDown={ctx.handleListKeyDown}
          onScroll={ctx.handleListScroll}
          onClick={() => {
            // Following would scroll a selection away.
            if (window.getSelection()?.toString()) ctx.input.follow.dispatch({ type: "detach" })
          }}
          class="relative min-w-0 w-full h-full"
          style={{ "--sticky-accordion-top": ctx.input.showHeader() ? "var(--session-header-height, 48px)" : "0px" }}
        >
          <Show when={ctx.input.showHeader()} fallback={<div aria-hidden="true" class="h-4 md:hidden" />}>
            {props.headerInset}
          </Show>
          <div
            data-timeline-virtual-content
            ref={(el) => ctx.setVirtualContent(el)}
            style={{
              height: `${ctx.virtualizer.getTotalSize() - ctx.rendering.scrollAdjustment}px`,
              position: "relative",
              width: "100%",
              // Rows held wider than the timeline mid-flight don't scroll it sideways.
              "overflow-x": "clip",
              visibility: ctx.coldHidden() ? "hidden" : undefined,
            }}
          >
            <div
              ref={(el) => ctx.setRowLayer(el)}
              class="absolute inset-y-0"
              style={{
                left: "calc((100% - var(--panel-hold-width, 100%)) / 2)",
                width: "var(--panel-hold-width, 100%)",
              }}
            >
              <Key each={ctx.mountedRows()} by={(mounted) => mounted.key}>
                {(mounted) => <VirtualRow mounted={mounted} />}
              </Key>
            </div>
            <div
              data-timeline-row="bottom-spacer"
              class="absolute top-0 left-0 w-full"
              style={{
                height: `${ctx.tailSize()}px`,
                transform: `translateY(${ctx.virtualizer.getTotalSize() - ctx.tailSize() - ctx.rendering.scrollAdjustment}px)`,
              }}
            >
              {props.bottomSpacer}
            </div>
          </div>
          <div aria-hidden="true" data-timeline-inset class="shrink-0" style={{ height: `${ctx.bottomInset()}px` }} />
        </ScrollView>
        <div
          ref={ctx.setVisibleArea}
          data-slot="session-timeline-visible"
          class="pointer-events-none absolute inset-x-0 top-0"
          style={{ bottom: `${ctx.bottomInset()}px` }}
        />
      </div>
    )
  }
}

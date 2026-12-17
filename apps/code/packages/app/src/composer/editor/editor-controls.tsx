import {
  createEffect,
  createMemo,
  createResource,
  createSelector,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
  type JSX,
} from "solid-js"
import { createStore } from "solid-js/store"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { Key } from "@solid-primitives/keyed"
import { FileIcon } from "@mdevs/mai-ui/file-icon"
import { Icon } from "@mdevs/mai-ui/icon"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Loader } from "@mdevs/mai-ui/loader"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { Button } from "@mdevs/mai-ui/button"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { Menu } from "@mdevs/mai-ui/menu"
import { MenuScroll } from "@mdevs/mai-ui/menu-scroll"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import type { ComposerAttachment, ComposerOption, ComposerSuggestion } from "../types"
import type { ComposerEditorModel, ComposerSelectControl } from "./interaction"
import { activeSuggestionOptionID, suggestionOptionID } from "./dom"
import "../attachments/attachments.css"
import "./editor.css"
import "@/shell/palette-menu.css"

export type ComposerMode = "normal" | "shell"

export const COMPOSER_SUGGESTION_MAX_HEIGHT = 320

export const COMPOSER_SUGGESTION_ROW_HEIGHT = 28

export const COMPOSER_SUGGESTION_ROW_PEEK = 18

export const COMPOSER_SUGGESTION_TOP_PADDING = 6

export const COMPOSER_SUGGESTION_SEARCH_HEIGHT = 28

export const COMPOSER_SUGGESTION_CONTEXT_RESERVE = 80

export type ComposerSecretItem = {
  readonly name: string
  readonly scope: "global" | "project"
  readonly projectID?: string
}

export type ComposerEditorProps = {
  controller: ComposerEditorModel
  disabled?: boolean
  readOnly?: boolean
  borderUnderlay?: boolean
  class?: string
  modelControl?: JSX.Element
  modelControlsVisible?: boolean
  /** The model control sets the variant and speed itself, so their own selects stay out of the composer. */
  modelControlTunes?: boolean
  attachKeybind?: string[]
  attachShortcut?: string
  alternateKeybind?: string[]
  queueFirstKeybind?: string[]
  queueFirstLabel?: string
  exitShellKeybind?: string[]
  suggestionBoundary?: () => HTMLElement | undefined
  secrets?: readonly ComposerSecretItem[]
  secretEditor?: JSX.Element
  secretLabel?: string
  onAddSecret?: () => void
  onSecretClick?: (secret: ComposerSecretItem) => void
  onSecretRemove?: (name: string) => void
}

export function pointerFocusReturn() {
  let pointer: HTMLElement | undefined

  return {
    trigger: {
      onPointerDown: (event: PointerEvent & { currentTarget: HTMLElement }) => {
        pointer = event.currentTarget
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Escape") pointer = undefined
      },
    },
    onCloseAutoFocus: (event: Event) => {
      if (!pointer) return
      event.preventDefault()
      const active = document.activeElement

      // An outside press already moved focus where it belongs.
      if (active && active !== document.body && !active.closest('[role="menu"]')) return
      pointer.focus({ preventScroll: true, focusVisible: false })
    },
  }
}

export function ComposerEditorConfiguredSelect(props: {
  fitMenuToOptions?: boolean
  title: string
  keybind?: string[]
  control: ComposerSelectControl
  model?: boolean
  class?: string
}) {
  const current = () => props.control.current()
  const providerID = () => props.control.options().find((option) => option.id === current())?.providerID

  return (
    <ComposerEditorSelect
      fitMenuToOptions={props.fitMenuToOptions}
      title={props.title}
      class={props.class}
      keybind={props.control.keybind?.() ?? props.keybind}
      options={props.control.options()}
      current={current()}
      currentIcon={
        <Show when={props.model && providerID()}>
          {(id) => <ProviderModelIcon provider={{ id: id(), name: id() }} class="shrink-0 opacity-60" />}
        </Show>
      }
      onSelect={props.control.onSelect}
    />
  )
}

export function ComposerEditorSelect(props: {
  /** Size the menu to its longest option instead of the shared 160px minimum, with room before the check. */
  fitMenuToOptions?: boolean
  title: string
  keybind?: string[]
  options: ComposerOption[]
  current: string
  currentIcon?: JSX.Element
  class?: string
  onOpenChange?: (open: boolean) => void
  onSelect: (id: string) => void
}) {
  const focus = pointerFocusReturn()

  const content = () => (
    <>
      {props.currentIcon}
      <span class="truncate capitalize leading-5">
        {props.options.find((option) => option.id === props.current)?.label ?? props.current}
      </span>
      <span class="-ms-0.5 -me-1 flex shrink-0">
        <Icon name="chevron-down" />
      </span>
    </>
  )

  return (
    <Tooltip
      placement="top"
      value={
        <>
          {props.title}
          <Keybind keys={props.keybind ?? []} variant="neutral" />
        </>
      }
    >
      <Menu gutter={6} modal={false} placement="top-start" onOpenChange={props.onOpenChange}>
        <Menu.Trigger
          {...focus.trigger}
          as={Button}
          variant="ghost-muted"
          size="normal"
          class={`max-w-[220px] justify-start ![font-weight:440] ${props.class ?? ""}`}
          aria-label={props.title}
        >
          {content()}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            onCloseAutoFocus={focus.onCloseAutoFocus}
            class={props.fitMenuToOptions ? "!min-w-0" : undefined}
          >
            <Menu.RadioGroup value={props.current} onChange={props.onSelect}>
              <For each={props.options}>
                {(option) => (
                  <Menu.RadioItem
                    value={option.id}
                    class={props.fitMenuToOptions ? "capitalize !gap-6" : "capitalize"}
                    closeOnSelect
                  >
                    {option.label}
                  </Menu.RadioItem>
                )}
              </For>
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    </Tooltip>
  )
}

export function ComposerEditorPopover(props: {
  id?: string
  emptyLabel: string
  /** The accessible name of the command and context suggestion list. */
  label: string
  items: ComposerSuggestion[]
  activeID?: string
  history?: ComposerMode
  /** A pointer or focus outside the list, at `target`. */
  onClose?: (target: Node) => void
  search?: {
    value: string
    label: string
    placeholder: string
    onValueChange: (value: string) => void
    onKeyDown: (event: KeyboardEvent) => void
  }
  boundary?: () => HTMLElement | undefined
  preview?: (attachment: ComposerAttachment) => Promise<string | undefined>
  onActiveChange: (item: ComposerSuggestion) => void
  onSelect: (item: ComposerSuggestion) => void
}) {
  const i18n = useI18n()
  const listID = props.id ?? createUniqueId()
  const active = createSelector(() => props.activeID)

  const lastAttachmentID = createMemo(() => {
    const attachments = props.items.filter((item) => item.kind === "attachment")

    if (attachments.length === 0 || attachments.length === props.items.length) return undefined

    return attachments.at(-1)?.id
  })

  let container: HTMLDivElement | undefined
  const [store, setStore] = createStore({ maxHeight: COMPOSER_SUGGESTION_MAX_HEIGHT })

  const resize = (height: number) =>
    setStore(
      "maxHeight",
      composerSuggestionMaxHeight(height, props.search !== undefined || !!props.history, !!props.history),
    )

  createEffect(() => {
    if (!props.history || !props.activeID) return

    const frame = requestAnimationFrame(() =>
      container?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }),
    )

    onCleanup(() => cancelAnimationFrame(frame))
  })

  createEffect(() => {
    if (!props.history) return

    const dismiss = (event: Event) => {
      if (!(event.target instanceof Node) || container?.contains(event.target)) return

      props.onClose?.(event.target)
    }

    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    onCleanup(() => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    })
  })

  // A detached boundary (e.g. the previous session's timeline while the next one loads) measures 0px.
  const boundary = () => {
    const element = props.boundary?.()

    return element?.isConnected ? element : undefined
  }

  createEffect(() => resize(boundary()?.clientHeight ?? COMPOSER_SUGGESTION_MAX_HEIGHT * 2))
  createResizeObserver(boundary, (rect) => resize(rect.height))

  return (
    <div
      ref={container}
      data-component="composer-suggestions"
      class="absolute inset-x-0 -top-2 z-40 flex -translate-y-full scroll-pb-[18px] flex-col rounded-xl bg-v2-background-bg-base p-1.5 shadow-[var(--v2-elevation-raised)] no-scrollbar"
      classList={{ "overflow-auto": !props.history, "overflow-hidden": !!props.history }}
      style={{ "max-height": `${store.maxHeight}px` }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Show when={props.history}>
        <Show when={props.search}>
          {(search) => (
            <div class="flex h-7 shrink-0 items-center px-2 py-1">
              <input
                ref={(element) => requestAnimationFrame(() => element.isConnected && element.focus())}
                value={search().value}
                aria-label={search().label}
                placeholder={search().placeholder}
                autocomplete="off"
                spellcheck={false}
                class="w-full bg-transparent text-[13px] leading-5 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listID}
                aria-activedescendant={props.activeID ? `${listID}-${props.activeID}` : undefined}
                onInput={(event) => search().onValueChange(event.currentTarget.value)}
                onKeyDown={(event) => search().onKeyDown(event)}
                onMouseDown={(event) => event.stopPropagation()}
              />
            </div>
          )}
        </Show>
        <MenuScroll class="min-h-0 flex-1">
          <div id={listID} role="listbox" aria-label={i18n.t("ui.promptInput.history")} class="flex flex-col">
            <Show
              when={props.items.length}
              fallback={<div class="px-2 py-1 text-v2-text-text-muted">{props.emptyLabel}</div>}
            >
              <For each={props.items}>
                {(item) => (
                  <button
                    id={`${listID}-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={props.activeID === item.id}
                    tabindex={-1}
                    data-suggestion-id={item.id}
                    data-active={props.activeID === item.id ? "" : undefined}
                    class="palette-menu-row"
                    data-size="compact"
                    onPointerMove={(event) => {
                      if (event.movementX || event.movementY) props.onActiveChange(item)
                    }}
                    onClick={() => props.onSelect(item)}
                  >
                    <bdi
                      dir={props.history === "shell" ? "ltr" : "auto"}
                      class="palette-menu-title flex-1 text-start"
                      style={{
                        "font-family": props.history === "shell" ? "var(--font-family-mono)" : undefined,
                        "font-weight": props.history === "shell" ? 440 : "var(--font-weight-regular)",
                      }}
                    >
                      {item.label || item.description || i18n.t("ui.promptInput.history.contextOnly")}
                    </bdi>
                    <Show when={item.description}>
                      <Icon name="file-document" class="shrink-0 text-v2-icon-icon-muted" />
                    </Show>
                  </button>
                )}
              </For>
            </Show>
          </div>
        </MenuScroll>
      </Show>
      <Show when={!props.history}>
        <Show when={props.search}>
          {(search) => (
            <div class="shrink-0 px-2 py-1">
              <input
                ref={(element) => requestAnimationFrame(() => element.focus())}
                value={search().value}
                aria-label={search().label}
                placeholder={search().placeholder}
                class="w-full bg-transparent text-[13px] leading-5 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listID}
                aria-activedescendant={activeSuggestionOptionID(listID, props.items, props.activeID)}
                onInput={(event) => search().onValueChange(event.currentTarget.value)}
                onKeyDown={(event) => search().onKeyDown(event)}
                onMouseDown={(event) => event.stopPropagation()}
              />
            </div>
          )}
        </Show>
        <div id={listID} role="listbox" aria-label={props.label} class="flex flex-col">
          <Show
            when={props.items.length > 0}
            fallback={<div class="px-2 py-1 text-v2-text-text-muted">{props.emptyLabel}</div>}
          >
            <Show when={lastAttachmentID()}>
              <div
                data-slot="composer-suggestions-section"
                class="flex shrink-0 items-center gap-2 px-2 pt-0.5 pb-1 text-[11px] font-medium leading-4 text-v2-text-text-faint select-none"
              >
                <span class="shrink-0">{i18n.t("ui.promptInput.attachmentsSection")}</span>
                <span class="h-px flex-1 bg-v2-border-border-muted" />
              </div>
            </Show>
            <Key each={props.items} by="id">
              {(item, index) => (
                <>
                  <button
                    id={suggestionOptionID(listID, index())}
                    type="button"
                    role="option"
                    aria-selected={active(item().id)}
                    tabindex={-1}
                    data-suggestion-id={item().id}
                    data-active={active(item().id) ? "" : undefined}
                    class="flex h-7 w-full shrink-0 items-center gap-2 rounded-md px-2 py-1 text-start"
                    classList={{ "bg-v2-overlay-simple-overlay-hover": active(item().id) }}
                    onPointerMove={(event) => {
                      if (event.movementX || event.movementY) props.onActiveChange(item())
                    }}
                    onClick={() => props.onSelect(item())}
                  >
                    <div class="flex min-w-0 flex-1 items-center gap-2">
                      <ComposerSuggestionIcon item={item()} preview={props.preview} />
                      <bdi dir="auto" class="shrink-0 text-v2-text-text-base">
                        {item().label}
                      </bdi>
                      <Show when={item().description}>
                        <span class="min-w-0 truncate text-v2-text-text-muted">{item().description}</span>
                      </Show>
                    </div>
                    <Show when={item().keybind?.length}>
                      <span class="shrink-0 text-v2-text-text-muted">{item().keybind?.join("+")}</span>
                    </Show>
                  </button>
                  <Show when={lastAttachmentID() === item().id}>
                    <div
                      role="separator"
                      data-slot="composer-suggestions-separator"
                      class="my-1 mx-2 h-px shrink-0 bg-v2-border-border-muted"
                    />
                  </Show>
                </>
              )}
            </Key>
          </Show>
        </div>
      </Show>
    </div>
  )
}

export function composerSuggestionMaxHeight(boundaryHeight: number, search: boolean, history = false) {
  const reserve = Math.min(COMPOSER_SUGGESTION_CONTEXT_RESERVE, boundaryHeight / 4)
  const limit = Math.min(COMPOSER_SUGGESTION_MAX_HEIGHT, boundaryHeight - reserve)
  // History has padding on both edges and shows whole rows below the pinned search control.
  const chrome = COMPOSER_SUGGESTION_TOP_PADDING * (history ? 2 : 1) + (search ? COMPOSER_SUGGESTION_SEARCH_HEIGHT : 0)
  const row = COMPOSER_SUGGESTION_ROW_HEIGHT
  const peek = history ? 0 : COMPOSER_SUGGESTION_ROW_PEEK

  if (limit < chrome + row + peek) return limit

  return chrome + Math.floor((limit - chrome - peek) / row) * row + peek
}

// "Steer ⌘⏎" / "Queue ⌘⏎" hint next to the submit button: submits with the
// delivery opposite to what plain Enter does. Visible only while the queue
// exposes an alternate (turn running and composer holding a value), so it
// disappears on its own when the current turn ends.
export function ComposerEditorAlternateDelivery(props: {
  controller: ComposerEditorModel
  keybind: string[]
  firstKeybind: string[]
  firstLabel?: string
}) {
  const i18n = useI18n()
  const view = props.controller.view

  const action = createMemo(() => {
    const queue = view.submit.queue

    if (!queue || !props.controller.canSubmit()) return undefined

    if (queue.editing()) return "steer" as const

    return queue.alternate()
  })

  // Appears and leaves on the same frame as the placeholder, so typing never shows a fade.
  return (
    <Show when={action()} keyed>
      {(delivery) => (
        <Tooltip
          placement="top"
          inactive={delivery !== "steer" && !view.submit.queue?.count()}
          value={
            <Show
              when={view.submit.queue?.count() && !view.submit.queue?.editing() && props.firstLabel}
              fallback={i18n.t("ui.promptInput.steerHint")}
            >
              <div class="flex flex-col gap-1">
                <div class="flex items-center justify-between gap-4">
                  <span>{delivery === "steer" ? i18n.t("ui.promptInput.steer") : i18n.t("ui.promptInput.queue")}</span>
                  <Keybind keys={props.keybind} variant="neutral" />
                </div>
                <div class="flex items-center justify-between gap-4">
                  <span>{props.firstLabel}</span>
                  <Keybind keys={props.firstKeybind} variant="neutral" />
                </div>
              </div>
            </Show>
          }
        >
          <Button
            data-action="composer-alternate-delivery"
            type="button"
            variant="ghost-faint"
            size="small"
            class="me-3 gap-1.5 px-1.5 ![font-weight:530]"
            onClick={() => props.controller.submit({ alternate: true })}
          >
            {delivery === "steer" ? i18n.t("ui.promptInput.steer") : i18n.t("ui.promptInput.queue")}
            <span class="hidden sm:block">
              <Keybind keys={props.keybind} variant="neutral" />
            </span>
          </Button>
        </Tooltip>
      )}
    </Show>
  )
}

export function ComposerEditorSubmitButton(props: {
  mode: ComposerMode
  stopping: boolean
  busy?: boolean
  disabled: boolean
  sendLabel: string
  stopLabel: string
  onSubmit: () => void
  onStop: () => void
}) {
  let sent = Number.NEGATIVE_INFINITY

  return (
    <Tooltip
      placement="top"
      inactive={!props.stopping && props.disabled}
      value={props.stopping ? props.stopLabel : props.sendLabel}
    >
      <IconButton
        data-action="composer-submit"
        type="button"
        disabled={!props.stopping && props.disabled}
        tabIndex={props.mode === "normal" ? undefined : -1}
        icon={
          props.busy && !props.stopping ? (
            <Loader class="size-4" />
          ) : (
            <Icon name={props.stopping ? "stop" : props.mode === "shell" ? "enter" : "arrow-up"} />
          )
        }
        aria-busy={props.busy && !props.stopping}
        variant="submit"
        class="size-7 rounded-md p-[6px]"
        aria-label={props.stopping ? props.stopLabel : props.sendLabel}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()

          if (props.stopping) {
            if (event.timeStamp - sent >= STOP_AFTER_SEND_MS) props.onStop()

            return
          }

          sent = event.timeStamp
          props.onSubmit()
        }}
      />
    </Tooltip>
  )
}

// Stop takes Send's place as soon as a send leaves the composer blank, so the second click of a double click on Send
// would stop the session it just prompted. A Stop this soon after a Send is ignored; the keyboard stop is its own
// shortcut and is not delayed.
export const STOP_AFTER_SEND_MS = 400

// The composer's actions on a touch device, where Return only adds a line: this bar is the one way to send, steer,
// queue or stop, and every target is at least 44px. Docked, it spans the bottom of the shell, which is the top of the
// keyboard while one is open. Buttons keep the editor focused so the keyboard stays open.
export function ComposerEditorTouchBar(props: { controller: ComposerEditorModel; docked?: boolean }) {
  const i18n = useI18n()
  const view = props.controller.view
  const keep = (event: MouseEvent) => event.preventDefault()

  // Docked, the bar is the bottom edge and pads itself for the home indicator, so the shell's main area and a bottom
  // titlebar stop doing so.
  onMount(() => {
    if (!props.docked) return
    const root = document.documentElement

    root.style.setProperty("--shell-safe-area-bottom", "0px")
    onCleanup(() => root.style.removeProperty("--shell-safe-area-bottom"))
  })

  // The delivery the desktop toolbar offers on Mod+Enter.
  const alternate = createMemo(() => {
    const queue = view.submit.queue

    if (props.controller.mode() !== "normal" || !queue || !props.controller.canSubmit()) return undefined

    if (queue.editing()) return "steer" as const

    return queue.alternate()
  })

  const label = () => {
    const queue = view.submit.queue

    if (props.controller.mode() !== "normal" || !queue) return i18n.t("ui.promptInput.send")

    // A submit while editing puts the prompt back in the queue; the alternate steers it.
    if (queue.editing()) return i18n.t("ui.promptInput.queue")

    if (!queue.alternate()) return i18n.t("ui.promptInput.send")

    return queue.delivery() === "queue" ? i18n.t("ui.promptInput.queue") : i18n.t("ui.promptInput.steer")
  }

  const busy = () => (view.submit.busy?.() ?? false) && !view.submit.stopping()
  let sent = Number.NEGATIVE_INFINITY

  return (
    <div
      data-slot="composer-touch-bar"
      class="flex shrink-0 items-center gap-1 bg-v2-background-bg-base"
      classList={{
        "mt-2 h-14 rounded-xl border border-v2-border-border-base px-1.5": !props.docked,
        "box-content h-14 border-t border-v2-border-border-base px-2 pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))]":
          !!props.docked,
      }}
    >
      <Show
        when={props.controller.mode() === "normal"}
        fallback={
          <Button
            data-action="composer-exit-shell"
            variant="ghost-muted"
            class="h-11 rounded-lg px-3 text-[15px] leading-5"
            onMouseDown={keep}
            onClick={() => {
              props.controller.restoreFocus()
              props.controller.dispatch({ type: "mode.normal" })
            }}
          >
            {i18n.t("ui.promptInput.exitShell")}
          </Button>
        }
      >
        <IconButton
          data-action="composer-attach-file"
          variant="ghost-muted"
          class="size-11 rounded-lg"
          icon={<Icon name="plus" />}
          aria-label={i18n.t("ui.promptInput.add")}
          disabled={view.draftOnly}
          onMouseDown={keep}
          onClick={props.controller.attach}
        />
        <For
          each={(
            [
              { action: "composer-commands", glyph: "/", label: "ui.promptInput.commands", run: "openCommands" },
              { action: "composer-context", glyph: "@", label: "ui.promptInput.context", run: "openContext" },
              { action: "composer-shell", glyph: "!", label: "ui.promptInput.shell", run: "openShell" },
            ] as const
          ).filter((key) => key.action !== "composer-shell" || view.shellEnabled?.() !== false)}
        >
          {(key) => (
            <IconButton
              data-action={key.action}
              variant="ghost-muted"
              class="size-11 rounded-lg"
              icon={<span class="font-mono text-[17px] leading-5">{key.glyph}</span>}
              aria-label={i18n.t(key.label)}
              disabled={view.draftOnly}
              onMouseDown={keep}
              onClick={() => props.controller[key.run]()}
            />
          )}
        </For>
      </Show>
      <div class="flex-1" />
      <Show
        when={!view.submit.stopping()}
        fallback={
          <Button
            data-action="composer-submit"
            variant="neutral"
            class="h-11 gap-2 rounded-xl px-4 text-[15px] leading-5"
            onMouseDown={keep}
            onClick={(event: MouseEvent) => {
              if (event.timeStamp - sent >= STOP_AFTER_SEND_MS) props.controller.stop()
            }}
          >
            <Icon name="stop" />
            {i18n.t("ui.promptInput.stop")}
          </Button>
        }
      >
        <Show when={alternate()} keyed>
          {(delivery) => (
            <Button
              data-action="composer-alternate-delivery"
              variant="neutral"
              class="h-11 rounded-xl px-4 text-[15px] leading-5"
              onMouseDown={keep}
              onClick={(event: MouseEvent) => {
                sent = event.timeStamp
                props.controller.submit({ alternate: true })
              }}
            >
              {delivery === "steer" ? i18n.t("ui.promptInput.steer") : i18n.t("ui.promptInput.queue")}
            </Button>
          )}
        </Show>
        <Button
          data-action="composer-submit"
          variant="submit"
          class="h-11 gap-1.5 rounded-xl px-4 text-[15px] leading-5"
          disabled={!props.controller.canSubmit()}
          aria-busy={busy()}
          onMouseDown={keep}
          onClick={(event: MouseEvent) => {
            sent = event.timeStamp
            props.controller.submit()
          }}
        >
          {label()}
          <Show when={busy()} fallback={<Icon name={props.controller.mode() === "shell" ? "enter" : "arrow-up"} />}>
            <Loader class="size-4" />
          </Show>
        </Button>
      </Show>
    </div>
  )
}

export function ComposerSuggestionImage(props: {
  attachment: ComposerAttachment
  preview: (attachment: ComposerAttachment) => Promise<string | undefined>
}) {
  const [url] = createResource(() => props.attachment, props.preview)
  const src = () => (url.state === "ready" ? url() : undefined)

  return (
    <Show when={src()} fallback={<Icon name="outline-photo" size="small" class="shrink-0 text-v2-icon-icon-muted" />}>
      {(value) => <img src={value()} alt="" class="size-4 shrink-0 rounded-[3px] object-cover" />}
    </Show>
  )
}

export function ComposerSuggestionIcon(props: {
  item: ComposerSuggestion
  preview?: (attachment: ComposerAttachment) => Promise<string | undefined>
}) {
  if (props.item.kind === "attachment") {
    const attachment = props.item.attachment

    if (attachment?.mime.startsWith("image/") && props.preview)
      return <ComposerSuggestionImage attachment={attachment} preview={props.preview} />

    return <FileIcon node={{ path: attachment?.filename ?? props.item.label, type: "file" }} class="size-4 shrink-0" />
  }

  if (props.item.kind === "session") return <Icon name="comment" class="shrink-0" />

  if (props.item.kind === "agent") return <Icon name="brain" size="small" class="shrink-0 text-icon-info-active" />

  if (props.item.kind === "skill") return <Icon name="post-skill" class="shrink-0" />

  if (props.item.kind === "command") return null

  return (
    <FileIcon
      node={{ path: props.item.path ?? props.item.label, type: props.item.kind === "reference" ? "directory" : "file" }}
      class="size-4 shrink-0"
    />
  )
}

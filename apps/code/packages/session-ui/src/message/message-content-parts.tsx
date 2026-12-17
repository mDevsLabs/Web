import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
  untrack,
  type ComponentProps,
  type JSX,
} from "solid-js"
import { useData } from "../context"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { Markdown } from "../components/markdown"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Icon } from "@mdevs/mai-ui/icon"
import type { SessionMessageAssistant } from "@mdevs/mai-client/promise"
import { relativeAge, useNow } from "./relative-time"
import {
  createPacedTextState,
  DISPOSED_PACED_TEXT_EVENT,
  TEXT_RENDER_PACE_MS,
  transitionPacedText,
  type PacedTextEvent,
} from "./paced-text-machine"
import { Schema } from "effect"

export const AttachedSecretSchema = Schema.Struct({
  name: Schema.String,
  scope: Schema.Literals(["global", "project"]),
})

export const decodeAttachedSecrets = Schema.decodeUnknownOption(
  Schema.Struct({
    secrets: Schema.Array(AttachedSecretSchema),
  }),
)

export type MetaItem = { label: string; variant?: boolean; tooltip?: () => JSX.Element }

// The variant follows the model name without a separator, so the model leads.
export function modelItems(data: ReturnType<typeof useData>, model: SessionMessageAssistant["model"]): MetaItem[] {
  const name = data.store.provider?.all?.get(model.providerID)?.models?.[model.id]?.name ?? model.id

  // A prompt held for its Location's catalog names no model yet.
  if (!name) return []

  if (!model.variant || model.variant === "default") return [{ label: name }]

  return [{ label: name }, { label: model.variant[0]?.toUpperCase() + model.variant.slice(1), variant: true }]
}

export function MetaItems(props: { items: MetaItem[]; slot: "user-message" | "text-part" }) {
  return (
    <For each={props.items}>
      {(item, index) => (
        <>
          <Show when={index() > 0 && !item.variant}>
            <span data-slot={`${props.slot}-meta-separator`} aria-hidden="true">
              {"\u00B7"}
            </span>
          </Show>
          <Tooltip appearance="compact" inactive={!item.tooltip} value={item.tooltip?.()} placement="top" gutter={4}>
            <span
              data-slot={`${props.slot}-meta-item`}
              data-variant={item.variant ? "" : undefined}
              dir={props.slot === "text-part" ? "auto" : undefined}
            >
              {item.label}
            </span>
          </Tooltip>
        </>
      )}
    </For>
  )
}

export function SentTimeTooltip(props: { timestamp: number }) {
  const i18n = useI18n()
  const now = useNow()

  const relative = createMemo(() => {
    const age = relativeAge(props.timestamp, now())

    if (age.unit === "now") return i18n.t("ui.message.time.justNow")

    return new Intl.RelativeTimeFormat(i18n.locale(), { numeric: "always" }).format(-age.count, age.unit)
  })

  const absolute = createMemo(() =>
    new Intl.DateTimeFormat(i18n.locale(), {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(props.timestamp),
  )

  return (
    <>
      <span>{relative()}</span>
      <span data-slot="text-part-time-tooltip-muted" aria-hidden="true">
        {"\u00B7"}
      </span>
      <time data-slot="text-part-time-tooltip-muted" dateTime={new Date(props.timestamp).toISOString()}>
        {absolute()}
      </time>
    </>
  )
}

export function MessageActionButton(
  props: Pick<ComponentProps<"button">, "disabled" | "onMouseDown" | "onClick" | "aria-label"> & {
    copied: boolean
    label: JSX.Element
    size?: "small" | "normal"
  },
) {
  return (
    <Tooltip appearance="compact" value={props.label} placement="top" gutter={4} forceOpen={props.copied || undefined}>
      <IconButton
        icon={<Icon name={props.copied ? "check" : "copy"} />}
        size={props.size ?? "normal"}
        variant="ghost-muted"
        disabled={props.disabled}
        onMouseDown={props.onMouseDown}
        onClick={props.onClick}
        aria-label={props["aria-label"]}
      />
    </Tooltip>
  )
}

export function UserMessageTransition(props: { active: boolean; children: JSX.Element }) {
  return (
    <span
      data-slot="user-message-transition"
      data-active={props.active}
      inert={!props.active}
      aria-hidden={!props.active}
    >
      <span data-slot="user-message-transition-inner">{props.children}</span>
    </span>
  )
}

// Token streaming dispatches here on every delta: the driver reuses one sync and one tick event, and the machine
// returns the same state when a delta changes nothing.
export function createPacedValue(getValue: () => string, live?: () => boolean) {
  let state = createPacedTextState(untrack(getValue))
  const [value, setValue] = createSignal(untrack(getValue))
  let timer: ReturnType<typeof setTimeout> | undefined
  const syncEvent = { type: "sync" as const, text: "", live: false }
  const tickEvent = { type: "tick" as const, attempt: 0 }

  const tick = () => {
    timer = undefined
    dispatch(tickEvent)
  }

  const dispatch = (event: PacedTextEvent) => {
    const previous = state
    state = transitionPacedText(previous, event)

    if (state === previous) return

    if (state.status !== "pacing") {
      clearTimeout(timer)
      timer = undefined
    }

    if (state.status === "disposed" || previous.status === "disposed") return

    if (state.shown !== previous.shown) setValue(state.shown)

    if (state.status !== "pacing" || (previous.status === "pacing" && previous.attempt === state.attempt)) return
    tickEvent.attempt = state.attempt
    timer = setTimeout(tick, TEXT_RENDER_PACE_MS)
  }

  createEffect(() => {
    syncEvent.text = getValue()
    syncEvent.live = live?.() ?? false
    dispatch(syncEvent)
  })

  onCleanup(() => dispatch(DISPOSED_PACED_TEXT_EVENT))

  return value
}

export function PacedMarkdown(props: { text: string; cacheKey: string; streaming: boolean; media?: boolean }) {
  const value = createPacedValue(
    () => props.text,
    () => props.streaming,
  )

  return (
    <Show when={value()}>
      <Markdown
        text={value()}
        cacheKey={props.cacheKey}
        streaming={props.streaming}
        media={props.media}
        deferUntilReady
      />
    </Show>
  )
}

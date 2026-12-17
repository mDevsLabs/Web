import { createMemo, Match, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@mdevs/mai-ui/icon"
import { popularProviders } from "@/providers/catalog/providers"
import { useLanguage } from "@/runtime/i18n/language"
import { IS_MAC } from "@/shell/commands/keymap"
import { boltsOf, makerOf, type Offer, type Preset, type Speed } from "./presets"
import { ProviderModelIcon } from "./provider-group"
import type { ModelSelection } from "./selection"
import "./preset-menu.css"

export type Item = ReturnType<ModelSelection["list"]>[number]

export type Row =
  | {
      readonly kind: "preset"
      readonly id: string
      readonly preset: Preset
      readonly item: Item
      readonly index: number
    }
  | { readonly kind: "model"; readonly id: string; readonly preset: Preset; readonly item: Item }

/** One line of the list: a row to pick, a provider's heading, or a note about speeds. */
export type Entry =
  | { readonly type: "row"; readonly row: Row; readonly number?: number; readonly host?: string }
  | { readonly type: "heading"; readonly label: string; readonly count: number | undefined }
  | { readonly type: "moved" }
  | { readonly type: "found"; readonly speed: string; readonly count: number }
  | { readonly type: "offered"; readonly free: boolean; readonly count: number }

// A press on the composer's model command opens the menu of the composer in use.
export const [request, setRequest] = createStore({ count: 0, handled: 0 })

/** Opens or closes the preset menu of the composer in use, as the model command does. */
export function toggleModelPresetMenu() {
  setRequest("count", (count) => count + 1)
}

export const keyOf = (item: Item) => ({ providerID: item.provider.id, modelID: item.id })

export const sortByProvider = (a: Item, b: Item) => {
  const left = popularProviders.indexOf(a.provider.id)
  const right = popularProviders.indexOf(b.provider.id)

  if (left !== right) return (left < 0 ? Infinity : left) - (right < 0 ? Infinity : right)

  return a.provider.name.localeCompare(b.provider.name) || a.name.localeCompare(b.name)
}

// A Console workspace's providers are named "Workspace / Provider".
export const providerName = (item: Item) =>
  item.provider.integrationID === "mai"
    ? (item.provider.name.split(" / ").at(-1) ?? item.provider.name)
    : item.provider.name

export const KNOWN_SPEEDS = ["fast", "priority", "ultrafast", "flex", "standby"] as const

// Effort names that crowd the row once a model has many levels and a speed beside them.
export const SHORT_EFFORTS = new Map([
  ["minimal", "min"],
  ["medium", "med"],
  ["xhigh", "xhigh"],
])

export function useSpeedName() {
  const language = useLanguage()

  return (speed: string | undefined) => {
    if (speed === undefined) return language.t("model.speed.standard")
    const known = KNOWN_SPEEDS.find((item) => item === speed)

    return known ? language.t(`model.speed.${known}`) : speed.charAt(0).toUpperCase() + speed.slice(1)
  }
}

/** Keys as one label: "⌘1" on macOS, "Ctrl+1" elsewhere. */
export const keysLabel = (keys: readonly string[]) => keys.join(IS_MAC ? "" : "+")

/** A footer hint: its keys in one chip, then what they do. */
export function Hint(props: { keys: string; label: string }) {
  return (
    <span data-slot="model-presets-hint">
      <kbd>{props.keys}</kbd>
      {props.label}
    </span>
  )
}

// Rows the "On offer" group shows before a search for "free" or "deals" is needed for the rest.
export const OFFER_ROWS = 6

// A model's own row, where the changes made to it while the menu is open are kept, wherever it shows.
export const tweakID = (row: { readonly id: string }) => row.id.replace(/^offer:/, "")

export const formatFactor = (factor: number) => (factor === 0.5 ? "½×" : `${Number(factor.toFixed(1))}×`)

/**
 * The presets and what the menu and the preset commands do with them. A preset is a model with its effort and speed,
 * so switching between a few of them takes one action.
 */

export function PresetIcon(props: { item: Item }) {
  const maker = () => makerOf(props.item)

  return (
    <span data-slot="model-presets-icon">
      <ProviderModelIcon
        provider={maker() ? { id: maker()!, name: props.item.provider.name } : props.item.provider}
        class="shrink-0"
      />
    </span>
  )
}

export function PresetRow(props: {
  row: Row
  number?: number
  host?: string
  mod: string
  active: boolean
  current: boolean
  query: string
  effort: string
  showEffort: boolean
  offered: readonly Speed[]
  offer?: Offer
  offerLabel: (offer: Offer) => string
  favoriteLabel: string
  onClick: () => void
  onFavorite: () => void
}) {
  // The part of the name a search matched, in bold.
  const parts = createMemo(() => {
    const name = props.row.item.name
    const at = props.query ? name.toLowerCase().indexOf(props.query.toLowerCase()) : -1

    if (at < 0) return [name, "", ""] as const

    return [name.slice(0, at), name.slice(at, at + props.query.length), name.slice(at + props.query.length)] as const
  })

  return (
    <div
      id={`model-presets-row-${props.row.id}`}
      role="option"
      data-slot="model-presets-row"
      data-active={props.active ? "" : undefined}
      aria-selected={props.current}
      onClick={props.onClick}
    >
      <span data-slot="model-presets-key">{props.number ? keysLabel([props.mod, String(props.number)]) : ""}</span>
      <PresetIcon item={props.row.item} />
      <span data-slot="model-presets-name">
        <bdi class="min-w-0 truncate">
          {parts()[0]}
          <Show when={parts()[1]}>
            <b>{parts()[1]}</b>
          </Show>
          {parts()[2]}
        </bdi>
        <Show when={props.showEffort}>
          <span class="shrink-0 capitalize text-v2-text-text-muted">{props.effort}</span>
        </Show>
        <Show when={props.row.preset.speed}>{(speed) => <SpeedMark speed={speed()} offered={props.offered} />}</Show>
        <Show when={props.offer}>
          {(offer) => (
            <span data-slot="model-presets-promo" data-free={offer().free ? "" : undefined}>
              {props.offerLabel(offer())}
            </span>
          )}
        </Show>
      </span>
      <Show when={props.host}>{(host) => <span data-slot="model-presets-host">{host()}</span>}</Show>
      {/* Filled on a favorite, shown on the others while they are pointed at or highlighted. */}
      <button
        type="button"
        tabIndex={-1}
        data-slot="model-presets-star"
        aria-pressed={props.row.kind === "preset"}
        aria-label={props.favoriteLabel}
        title={props.favoriteLabel}
        onClick={(event) => {
          event.stopPropagation()
          props.onFavorite()
        }}
      >
        <Icon name={props.row.kind === "preset" ? "star-filled" : "star"} size="small" />
      </button>
      <span data-slot="model-presets-check">
        <Show when={props.current}>
          <Icon name="check" />
        </Show>
      </span>
    </div>
  )
}

/** A speed's mark: a clock for a slower one, a bolt for a faster one, two for the fastest of several. */
export function SpeedIcon(props: { speed: string | undefined; offered: readonly Speed[] }) {
  const bolts = () => (props.speed === undefined ? -1 : boltsOf(props.speed, props.offered))

  return (
    <Switch>
      <Match when={bolts() === 0}>
        <Icon name="clock" size="small" />
      </Match>
      <Match when={bolts() > 0}>
        <span data-slot="model-presets-bolts" data-count={bolts()}>
          <Icon name="bolt" size="small" />
          <Show when={bolts() > 1}>
            <Icon name="bolt" size="small" />
          </Show>
        </span>
      </Match>
    </Switch>
  )
}

/** A speed on a row or the trigger, by its mark alone; its name is for assistive technology. */
export function SpeedMark(props: { speed: string; offered: readonly Speed[] }) {
  const speedName = useSpeedName()

  return (
    <span
      data-slot="model-presets-mark"
      class="shrink-0 self-center text-v2-text-text-muted"
      title={speedName(props.speed)}
    >
      <SpeedIcon speed={props.speed} offered={props.offered} />
      <span class="sr-only">{speedName(props.speed)}</span>
    </span>
  )
}

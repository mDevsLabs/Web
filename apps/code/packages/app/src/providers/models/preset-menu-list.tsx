import { batch, createMemo, For, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@mdevs/mai-ui/icon"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { MenuScroll } from "@mdevs/mai-ui/menu-scroll"
import { useLanguage } from "@/runtime/i18n/language"
import { formatKeybind, useCommand } from "@/shell/commands/command"
import { IS_MAC } from "@/shell/commands/keymap"
import {
  accountOf,
  boltsOf,
  effortScale,
  movePreset,
  offerOf,
  offerQuery,
  PRESET_SLOTS,
  sameModels,
  samePreset,
  speedFor,
  speedQuery,
  stepEffort,
  toggleSpeed,
  type Offer,
  type Preset,
  type Speed,
} from "./presets"
import { modelSearchFields, scoreModelSearch } from "./search"
import { orderedSpeeds } from "./speed"
import "./preset-menu.css"

import {
  keyOf,
  sortByProvider,
  providerName,
  SHORT_EFFORTS,
  useSpeedName,
  keysLabel,
  Hint,
  OFFER_ROWS,
  tweakID,
  formatFactor,
  PresetRow,
  SpeedIcon,
  type Item,
  type Row,
  type Entry,
} from "./preset-menu-rows"
import type { createModelPresets } from "./preset-menu"

export function ModelPresetMenu(props: { controller: ReturnType<typeof createModelPresets>; onClose: () => void }) {
  const language = useLanguage()
  const command = useCommand()
  const controller = props.controller

  // `tweak`: changes to a model that is not a preset, kept while the menu is open. `speeds`: the speed menu's
  // highlighted place, while it is open.
  const [state, setState] = createStore<{
    search: string
    view: "presets" | "all"
    active: string
    tweak: Record<string, Preset>
    speeds?: number
  }>({
    search: "",
    view: "presets",
    active: "",
    tweak: {},
  })

  let field: HTMLInputElement | undefined
  let viewport: HTMLDivElement | undefined

  // The menu owns the keys while it is open: mod+number picks a row here instead of a tab.
  onCleanup(command.suspend())

  const query = () => state.search.trim()
  // Typing always searches every model.
  const view = () => (query() ? "all" : state.view)
  const isCurrent = (row: Row) => samePreset(row.preset, controller.current())

  const modelRow = (item: Item, speed?: string): Row => {
    const id = `model:${item.provider.id}:${item.id}`

    return {
      kind: "model",
      id,
      item,
      preset: state.tweak[id] ?? { ...keyOf(item), variant: controller.variantOf(item), speed },
    }
  }

  // A model's row in a list of models: its preset when it has one (at the speed asked for), else the model.
  const catalogRow = (item: Item, speed?: string): Row => {
    const entry = controller
      .valid()
      .find((preset) => preset.item === item && (speed === undefined || preset.preset.speed === speed))

    const id = `model:${item.provider.id}:${item.id}`

    if (entry && !state.tweak[id]) return { kind: "preset", id: `preset:${entry.index}`, ...entry }

    return modelRow(item, speed)
  }

  const presetNumber = (row: Row) => {
    if (row.kind !== "preset") return
    const place = controller.valid().findIndex((entry) => entry.index === row.index)

    return place >= 0 && place < PRESET_SLOTS ? place + 1 : undefined
  }

  // Groups rows under who they are paid to, in the order those first appear. A group that several providers serve,
  // such as MaiCode Console's, names each row's provider.
  const grouped = (rows: readonly Row[], counts: boolean) =>
    [...new Set(rows.map((row) => accountOf(row.item)))].flatMap((account): Entry[] => {
      const group = rows.filter((row) => accountOf(row.item) === account)
      const mixed = new Set(group.map((row) => row.item.provider.id)).size > 1

      return [
        { type: "heading", label: accountName(group[0]!.item), count: counts ? group.length : undefined },
        ...group.map(
          (row): Entry => ({
            type: "row",
            row,
            number: presetNumber(row),
            host: mixed ? providerName(row.item) : undefined,
          }),
        ),
      ]
    })

  const accountName = (item: Item) => {
    const account = accountOf(item)

    if (account === "console") return language.t("model.presets.account.console")

    if (account === "free") return language.t("model.presets.account.free")

    return providerName(item)
  }

  // Providers in the order the presets list them, then every other provider in the model dialog's order. Within a
  // provider its presets come first, in their order, so the numbers count down the list.
  const byProvider = (items: readonly Item[]) => {
    const valid = controller.valid()
    const order = [...new Set(valid.map((entry) => accountOf(entry.item)))]
    const rank = (item: Item) => (order.includes(accountOf(item)) ? order.indexOf(accountOf(item)) : order.length)

    const place = (item: Item) => {
      const index = valid.findIndex((entry) => entry.item === item)

      return index < 0 ? valid.length : index
    }

    return items.toSorted((a, b) => rank(a) - rank(b) || place(a) - place(b) || sortByProvider(a, b))
  }

  // A row's offer: the speed's promotion while it runs at one, else the model's own.
  const rowOffer = (item: Item, speed: string | undefined): Offer | undefined => {
    const promotion = speed && controller.speedsOf(item).find((entry) => entry.id === speed)?.promotion

    if (promotion && promotion.factor < 1)
      return { free: promotion.factor === 0, off: 1 - promotion.factor, until: promotion.until }

    return speed ? undefined : offerOf(item)
  }

  // Everything on offer now, discounts before what's free for good, each at the speed its offer is for.
  const offers = createMemo(() =>
    byProvider(controller.listed())
      .flatMap((item): { item: Item; speed?: string; offer: Offer }[] => {
        const own = offerOf(item)

        if (own) return [{ item, offer: own }]
        const speed = controller.speedsOf(item).find((entry) => entry.promotion && entry.promotion.factor < 1)
        const offer = speed && rowOffer(item, speed.id)

        return offer ? [{ item, speed: speed.id, offer }] : []
      })
      .toSorted((a, b) => Number(!a.offer.until) - Number(!b.offer.until)),
  )

  const offersSpeeds = createMemo(() => controller.listed().some((item) => controller.speedsOf(item).length > 0))

  const entries = createMemo((): Entry[] => {
    if (query() && offerQuery(query()).offers) {
      const asked = offerQuery(query())

      const scored = offers()
        .filter((entry) => asked.offers !== "free" || entry.offer.free)
        .flatMap((entry) => {
          if (!asked.text) return [{ row: catalogRow(entry.item, entry.speed), score: 0 }]
          const score = scoreModelSearch(asked.text, modelSearchFields(entry.item))
          return score === undefined ? [] : [{ row: catalogRow(entry.item, entry.speed), score }]
        })
      const hits = (asked.text ? scored.toSorted((a, b) => b.score - a.score) : scored).map((entry) => entry.row)

      const orderedRows = asked.text
        ? hits
        : byProvider(hits.map((row) => row.item)).flatMap((item) => hits.filter((row) => row.item === item))

      const rows = grouped(orderedRows, true).map((entry, _, list): Entry => {
        if (entry.type !== "row") return entry

        const place = list.filter((other) => other.type === "row").indexOf(entry)

        return { ...entry, number: place < PRESET_SLOTS ? place + 1 : undefined }
      })

      return [{ type: "offered", free: asked.offers === "free", count: hits.length }, ...rows]
    }

    if (query()) {
      const asked = speedQuery(query())

      const hits = byProvider(controller.listed())
        .flatMap((item) => {
          const fields = modelSearchFields(item)
          const direct = scoreModelSearch(query(), fields)

          if (direct !== undefined) return [{ row: catalogRow(item), score: direct }]

          const speed = asked.speeds && speedFor(asked.speeds, controller.speedsOf(item))

          if (!speed) return []

          const remainder = asked.text ? scoreModelSearch(asked.text, fields) : 1
          if (remainder === undefined) return []

          return [{ row: catalogRow(item, speed), score: remainder }]
        })
        .toSorted((a, b) => b.score - a.score)
        .map((entry) => entry.row)

      // Search results count down the list, whether or not they are presets.
      const rows = grouped(hits, true).map((entry, _, list): Entry => {
        if (entry.type !== "row") return entry
        const place = list.filter((other) => other.type === "row").indexOf(entry)

        return { ...entry, number: place < PRESET_SLOTS ? place + 1 : undefined }
      })

      return asked.speeds
        ? [{ type: "found", speed: asked.speeds[0]!, count: hits.filter((row) => row.preset.speed).length }, ...rows]
        : rows
    }

    if (state.view === "all")
      return [
        ...(offersSpeeds() && !controller.speedsNoted() ? [{ type: "moved" } satisfies Entry] : []),
        // What's on offer, first, so nobody has to go looking for it. A search for "free" or "deals" lists it all.
        ...(offers().length > 0
          ? [
              { type: "heading", label: language.t("model.presets.offers"), count: offers().length } satisfies Entry,
              ...offers()
                .slice(0, OFFER_ROWS)
                .map((entry): Entry => {
                  const row = catalogRow(entry.item, entry.speed)

                  return {
                    type: "row",
                    row: { ...row, id: `offer:${row.id}` },
                    number: presetNumber(row),
                    host: accountName(entry.item),
                  }
                }),
            ]
          : []),
        ...grouped(
          byProvider(controller.listed()).map((item) => catalogRow(item)),
          true,
        ),
      ]

    const presets = controller.valid().map((entry): Row => ({ kind: "preset", id: `preset:${entry.index}`, ...entry }))
    const now = controller.current()
    const item = controller.currentItem()

    // The model in use, when it is not a preset, sits with its provider's presets, ready to be saved as one.
    const rows =
      now && item && !presets.some((row) => samePreset(row.preset, now))
        ? [...presets, { ...modelRow(item), preset: state.tweak[modelRow(item).id] ?? now }]
        : presets

    const entries = grouped(
      [...new Set(rows.map((row) => accountOf(row.item)))].flatMap((account) =>
        rows.filter((row) => accountOf(row.item) === account),
      ),
      false,
    )

    // One provider needs no heading.
    return entries.filter((entry) => entry.type !== "heading").length === rows.length &&
      new Set(rows.map((row) => accountOf(row.item))).size > 1
      ? entries
      : entries.filter((entry) => entry.type !== "heading")
  })

  const rows = createMemo(() => entries().flatMap((entry) => (entry.type === "row" ? [entry.row] : [])))
  const active = createMemo(() => rows().find((row) => row.id === state.active) ?? rows()[0])

  onMount(() => {
    // Opens on the preset in use, or on the model in use when it is not one.
    const start = rows().find((row) => isCurrent(row)) ?? rows().find((row) => row.kind === "model")

    setState("active", start?.id ?? "")
    field?.focus({ preventScroll: true })
  })

  const reveal = () =>
    queueMicrotask(() =>
      viewport?.querySelector('[data-slot="model-presets-row"][data-active]')?.scrollIntoView({ block: "nearest" }),
    )

  const highlight = (id: string) => {
    setState({ active: id, speeds: undefined })
    reveal()
  }

  const move = (delta: 1 | -1) => {
    const list = rows()
    const next = list[Math.max(0, Math.min(list.length - 1, list.findIndex((row) => row.id === active()?.id) + delta))]

    if (next) highlight(next.id)
  }

  // The highlighted model stays highlighted in the other view when it lists it.
  const setView = (next: "presets" | "all") => {
    const item = active()?.item

    setState({ view: next, search: "", active: "", speeds: undefined })
    viewport?.scrollTo(0, 0)
    field?.focus({ preventScroll: true })
    const same = rows().find((row) => row.item === item)

    if (same) highlight(same.id)
  }

  /** Changes a row in place. A change to the preset in use, or one made with the pointer, takes effect at once. */
  const adjust = (row: Row, next: Preset, apply: boolean) =>
    batch(() => {
      const inUse = isCurrent(row)

      if (row.kind === "preset")
        controller.save(controller.presets().map((preset, index) => (index === row.index ? next : preset)))

      if (row.kind === "model") setState("tweak", tweakID(row), { ...next })

      if (apply || inUse) controller.apply(next)
    })

  const setEffort = (row: Row, variant: string | undefined, apply: boolean) => {
    if (variant !== undefined && !controller.variantsOf(row.item).includes(variant)) return
    adjust(row, { ...row.preset, variant }, apply)
  }

  const setSpeed = (row: Row, speed: string | undefined, apply: boolean) => {
    if (speed !== undefined && !controller.speedsOf(row.item).some((item) => item.id === speed)) return
    setState("speeds", undefined)
    adjust(row, { ...row.preset, speed }, apply)
  }

  // One press goes between the standard speed and the one people call fast, or back from any other speed.
  const flipSpeed = (row: Row, apply: boolean) => {
    const target = toggleSpeed(controller.speedsOf(row.item))

    if (target) setSpeed(row, row.preset.speed ? undefined : target, apply)
  }

  const openSpeeds = (open: boolean) => {
    const row = active()

    if (!open || !row || controller.speedsOf(row.item).length < 2) return setState("speeds", undefined)
    setState("speeds", Math.max(0, orderedSpeeds(controller.speedsOf(row.item)).indexOf(row.preset.speed)))
  }

  // The same model from the next provider that serves it, keeping the effort and speed that provider also has.
  const nextProvider = (row: Row) => {
    const list = row.kind === "model" ? [] : sameModels(row.item, controller.listed())

    if (list.length < 2) return
    const item = list[(list.indexOf(row.item) + 1) % list.length]!

    adjust(
      row,
      {
        ...keyOf(item),
        variant:
          row.preset.variant && controller.variantsOf(item).includes(row.preset.variant)
            ? row.preset.variant
            : undefined,
        speed:
          row.preset.speed && controller.speedsOf(item).some((speed) => speed.id === row.preset.speed)
            ? row.preset.speed
            : undefined,
      },
      false,
    )
  }

  // Stars the row at its effort and speed, or unstars it; the highlight stays on it either way.
  const toggleFavorite = (row: Row) => {
    if (row.kind === "preset") {
      const item = row.item

      controller.unfavorite(row.index)

      if (view() === "presets") return

      const next = rows().find((other) => other.item === item)

      if (next) setState("active", next.id)

      return
    }

    const index = controller.presets().length

    batch(() => {
      controller.favorite(row.preset)
      setState("tweak", tweakID(row), undefined!)
      setState("active", `preset:${index}`)
    })
  }

  const remove = (row: Row) => {
    if (row.kind !== "preset") return
    const place = rows().indexOf(row)
    const neighbor = rows()[place + 1] ?? rows()[place - 1]
    controller.unfavorite(row.index)
    // The rows after the removed one move up a place in the saved list.
    setState(
      "active",
      neighbor?.kind === "preset"
        ? `preset:${neighbor.index > row.index ? neighbor.index - 1 : neighbor.index}`
        : (neighbor?.id ?? ""),
    )
  }

  // A preset moves only among the presets paid to the same account: the grouping would pull it back otherwise.
  const reorder = (row: Row, delta: 1 | -1) => {
    if (row.kind !== "preset") return
    const valid = controller.valid()
    const target = valid[valid.findIndex((entry) => entry.index === row.index) + delta]

    if (!target || accountOf(target.item) !== accountOf(row.item)) return
    controller.save(movePreset(controller.presets(), row.index, target.index))
    highlight(`preset:${target.index}`)
  }

  /** A click: the row takes effect and the menu stays open for its effort and speed. */
  const choose = (row: Row) => {
    // The row already in use is done with.
    if (row.id === active()?.id && isCurrent(row)) return props.onClose()
    setState({ active: row.id, speeds: undefined })
    controller.apply(row.preset)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return
    const row = active()
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const digit = /^Digit([1-9])$/.exec(event.code)

    const stop = () => {
      event.preventDefault()
      event.stopPropagation()
    }

    // The model command closes the menu it opened.
    if (command.matches("model.choose", event)) {
      stop()

      return props.onClose()
    }

    // The speed menu has the arrows, Enter and Escape while it is open.
    if (state.speeds !== undefined && row && !mod && !event.altKey) {
      const speeds = orderedSpeeds(controller.speedsOf(row.item))

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        stop()

        return setState(
          "speeds",
          Math.max(0, Math.min(speeds.length - 1, state.speeds + (event.key === "ArrowDown" ? 1 : -1))),
        )
      }

      if (event.key === "Enter") {
        stop()

        return setSpeed(row, speeds[state.speeds], false)
      }

      if (event.key === "Escape") {
        stop()

        return openSpeeds(false)
      }
    }

    // A number is a choice already made: the row takes effect and the menu closes.
    if (mod && digit && !event.altKey && !event.shiftKey) {
      stop()
      const picked = entries().find((entry) => entry.type === "row" && entry.number === Number(digit[1]))

      if (picked?.type !== "row") return
      controller.apply(picked.row.preset)

      return props.onClose()
    }

    if (mod && event.key === "Enter") {
      stop()

      return setView(view() === "all" ? "presets" : "all")
    }

    if (mod && event.code === "KeyF" && !event.altKey && !event.shiftKey) {
      stop()

      if (row) toggleFavorite(row)

      return
    }

    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      stop()

      if (row) reorder(row, event.key === "ArrowDown" ? 1 : -1)

      return
    }

    if (event.altKey && event.code === "KeyF") {
      stop()

      if (!row) return

      if (event.shiftKey) return openSpeeds(state.speeds === undefined)
      flipSpeed(row, false)

      return
    }

    if (event.metaKey || event.ctrlKey || event.altKey) return

    // A query clears before Escape closes the menu; the popover leaves it to the field (see data-owns-escape there).
    if (event.key === "Escape" && state.search) {
      stop()
      setState({ search: "", active: "" })

      return
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      stop()

      return move(event.key === "ArrowDown" ? 1 : -1)
    }

    if (event.key === "Enter") {
      stop()

      if (!row) return
      controller.apply(row.preset)

      return props.onClose()
    }

    // Focus stays in the field, so Tab is free to switch the row's provider.
    if (event.key === "Tab") {
      stop()

      if (row && !event.shiftKey) nextProvider(row)

      return
    }

    const input = event.currentTarget instanceof HTMLInputElement ? event.currentTarget : undefined
    const rtl = language.direction() === "rtl"
    const up = rtl ? "ArrowLeft" : "ArrowRight"
    const down = rtl ? "ArrowRight" : "ArrowLeft"

    // While a query is being edited, the arrows move its caret until they reach the end they point at.
    const atEnd = !input || (input.selectionStart === input.value.length && input.selectionEnd === input.value.length)
    const atStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0)

    if (row && ((event.key === up && atEnd) || (event.key === down && atStart))) {
      stop()

      const variant = stepEffort({
        scale: levels().flatMap((level) => (level ? [level] : [])),
        variants: controller.variantsOf(row.item),
        current: row.preset.variant,
        delta: event.key === up ? 1 : -1,
      })

      if (variant !== row.preset.variant) setEffort(row, variant, false)

      return
    }

    if (event.key === "Backspace" && !state.search && view() === "presets" && row) {
      stop()
      remove(row)
    }
  }

  const mod = () => formatKeybind("mod", language.t)
  const alt = () => formatKeybind("alt", language.t)

  // The highlighted model's own levels, Default first: nothing in the row is ever unavailable.
  const levels = createMemo(() => {
    const row = active()

    return [
      undefined,
      ...effortScale(
        row ? [{ variants: Object.fromEntries(controller.variantsOf(row.item).map((name) => [name, true])) }] : [],
      ),
    ]
  })

  const speeds = () => {
    const row = active()

    return row ? controller.speedsOf(row.item) : []
  }

  // Many levels beside a speed don't fit by their full names.
  const crowded = () => levels().length + (speeds().length > 0 ? 2 : 0) > 8

  const effortLabel = (level: string | undefined) =>
    level === undefined ? language.t("common.default") : crowded() ? (SHORT_EFFORTS.get(level) ?? level) : level

  const speedName = useSpeedName()

  const speedDescription = (speed: string | undefined, offered: readonly Speed[]) => {
    if (speed === undefined) return language.t("model.speed.normal")
    const bolts = boltsOf(speed, offered)

    if (bolts === 0) return language.t("model.speed.slower")

    return language.t(bolts > 1 ? "model.speed.fastest" : "model.speed.faster")
  }

  const offerLabel = (offer: Offer) => {
    const date =
      offer.until &&
      new Intl.DateTimeFormat(language.intl(), { month: "short", day: "numeric", timeZone: "UTC" }).format(
        new Date(`${offer.until}T00:00:00Z`),
      )

    const percent = Math.round(offer.off * 100)

    if (offer.free)
      return date ? language.t("model.presets.offer.freeUntil", { date }) : language.t("model.presets.offer.free")

    return date
      ? language.t("model.presets.offer.offUntil", { percent, date })
      : language.t("model.presets.offer.off", { percent })
  }

  const factorOf = (speed: string | undefined, offered: readonly Speed[]) =>
    speed === undefined ? 1 : offered.find((item) => item.id === speed)?.factor

  return (
    <>
      <div data-slot="model-presets-field" onMouseDown={(event) => event.target !== field && event.preventDefault()}>
        <input
          ref={field}
          data-slot="model-presets-search"
          data-owns-escape={state.search || state.speeds !== undefined ? "" : undefined}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="model-presets-list"
          aria-activedescendant={active() ? `model-presets-row-${active()!.id}` : undefined}
          aria-label={language.t("dialog.model.search.placeholder")}
          placeholder={language.t(view() === "all" ? "model.presets.searchAll" : "dialog.model.search.placeholder")}
          value={state.search}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          onInput={(event) => {
            setState({ search: event.currentTarget.value, active: "", speeds: undefined })
            viewport?.scrollTo(0, 0)
          }}
          onKeyDown={onKeyDown}
        />
        <Show when={query()}>
          <span data-slot="model-presets-count">{language.plural("model.presets.count", rows().length)}</span>
        </Show>
        <div data-slot="model-presets-views" role="group" aria-label={language.t("model.presets.view")}>
          <button type="button" tabIndex={-1} aria-pressed={view() === "presets"} onClick={() => setView("presets")}>
            {language.t("model.presets.view.presets")}
          </button>
          <button type="button" tabIndex={-1} aria-pressed={view() === "all"} onClick={() => setView("all")}>
            {language.t("model.presets.view.all")}
          </button>
        </div>
      </div>
      {/* The field keeps focus for the menu's life, so typing searches and the arrows move the highlight after a click. */}
      <div data-slot="model-presets-body" data-view={view()} onMouseDown={(event) => event.preventDefault()}>
        <MenuScroll
          data-slot="model-presets-scroll"
          viewportClass="p-1"
          viewportRef={(element) => {
            viewport = element
          }}
        >
          <div id="model-presets-list" role="listbox" aria-label={language.t("model.presets.label")}>
            <For
              each={entries()}
              fallback={<div data-slot="model-presets-empty">{language.t("dialog.model.empty")}</div>}
            >
              {(entry) => (
                <Switch>
                  <Match when={entry.type === "heading" && entry}>
                    {(heading) => (
                      <div data-slot="model-presets-heading">
                        <span class="min-w-0 truncate">{heading().label}</span>
                        <Show when={heading().count}>{(count) => <span>{count()}</span>}</Show>
                      </div>
                    )}
                  </Match>
                  <Match when={entry.type === "moved"}>
                    <div data-slot="model-presets-note">
                      <Icon name="bolt" />
                      <span class="min-w-0 flex-1">
                        {language.t("model.presets.speeds.note")}{" "}
                        <Keybind keys={[alt(), "F"]} variant="neutral" class="inline-flex align-middle" />
                      </span>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-slot="model-presets-dismiss"
                        aria-label={language.t("common.dismiss")}
                        onClick={() => controller.noteSpeeds()}
                      >
                        <Icon name="close" size="small" />
                      </button>
                    </div>
                  </Match>
                  <Match when={entry.type === "found" && entry}>
                    {(found) => (
                      <div data-slot="model-presets-note">
                        <Icon name={found().speed === "flex" || found().speed === "standby" ? "clock" : "bolt"} />
                        <span class="min-w-0 flex-1">
                          {found().count > 0
                            ? language.plural("model.presets.speeds.found", found().count, {
                                speed: speedName(found().speed),
                              })
                            : language.t("model.presets.speeds.none", { speed: speedName(found().speed) })}
                        </span>
                      </div>
                    )}
                  </Match>
                  <Match when={entry.type === "offered" && entry}>
                    {(offered) => (
                      <div data-slot="model-presets-note">
                        <Icon name="star" />
                        <span class="min-w-0 flex-1">
                          {offered().count > 0
                            ? language.plural(
                                offered().free ? "model.presets.offers.free" : "model.presets.offers.any",
                                offered().count,
                              )
                            : language.t("model.presets.offers.none")}
                        </span>
                      </div>
                    )}
                  </Match>
                  <Match when={entry.type === "row" && entry}>
                    {(line) => (
                      <PresetRow
                        row={line().row}
                        number={line().number}
                        host={line().host}
                        mod={mod()}
                        active={active()?.id === line().row.id}
                        current={isCurrent(line().row)}
                        query={speedQuery(query()).text || query()}
                        effort={line().row.preset.variant ?? language.t("common.default")}
                        showEffort={
                          // "On offer" rows are for finding the offer: who pays and what it is, not the effort.
                          !line().row.id.startsWith("offer:") &&
                          (line().row.kind === "preset" || !!line().row.preset.variant || isCurrent(line().row))
                        }
                        offered={controller.speedsOf(line().row.item)}
                        offer={rowOffer(line().row.item, line().row.preset.speed)}
                        offerLabel={offerLabel}
                        onClick={() => choose(line().row)}
                        onFavorite={() => toggleFavorite(line().row)}
                        favoriteLabel={language.t(
                          line().row.kind === "preset" ? "model.presets.unfavorite" : "model.presets.favorite",
                        )}
                      />
                    )}
                  </Match>
                </Switch>
              )}
            </For>
          </div>
        </MenuScroll>
        {/* Effort and speed belong to the highlighted row: with nothing listed, there's nothing to tune. */}
        <Show when={active()}>
          <div data-slot="model-presets-tune">
            <div data-slot="model-presets-levels" role="group" aria-label={language.t("model.presets.effort")}>
              <For each={levels()}>
                {(level) => (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-slot="model-presets-level"
                    class="capitalize"
                    disabled={!active()}
                    aria-pressed={active()?.preset.variant === level}
                    title={level ?? language.t("common.default")}
                    onClick={() => active() && setEffort(active()!, level, true)}
                  >
                    {effortLabel(level)}
                  </button>
                )}
              </For>
            </div>
            {/* Always in place once any model has speeds, faint for a model without, so the row never shifts. */}
            <Show when={offersSpeeds()}>
              <div
                data-slot="model-presets-speed"
                role="group"
                aria-label={language.t("model.presets.speed")}
                data-on={active()?.preset.speed ? "" : undefined}
              >
                {(() => {
                  const shown = () => active()?.preset.speed ?? toggleSpeed(speeds()) ?? "fast"
                  const factor = () => factorOf(shown(), speeds())

                  return (
                    <button
                      type="button"
                      tabIndex={-1}
                      data-slot="model-presets-speed-toggle"
                      disabled={speeds().length === 0}
                      aria-pressed={!!active()?.preset.speed}
                      title={[
                        speedName(shown()),
                        factor() ? formatFactor(factor()!) : undefined,
                        keysLabel([alt(), "F"]),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      onClick={() => active() && flipSpeed(active()!, true)}
                    >
                      <SpeedIcon
                        speed={shown()}
                        offered={speeds().length > 0 ? speeds() : [{ id: "fast", faster: true }]}
                      />
                      {speedName(shown())}
                    </button>
                  )
                })()}
                <Show when={speeds().length > 1}>
                  <button
                    type="button"
                    tabIndex={-1}
                    data-slot="model-presets-speed-more"
                    aria-expanded={state.speeds !== undefined}
                    aria-label={language.t("model.presets.speeds")}
                    title={`${language.t("model.presets.speeds")} · ${keysLabel([alt(), "⇧", "F"])}`}
                    onClick={() => openSpeeds(state.speeds === undefined)}
                  >
                    <Icon name="chevron-down" size="small" />
                  </button>
                </Show>
              </div>
            </Show>
            <Show when={state.speeds !== undefined && active()}>
              {(row) => (
                <div data-slot="model-presets-speeds" role="menu" aria-label={language.t("model.presets.speeds")}>
                  <div data-slot="model-presets-heading">
                    {language.t("model.presets.speeds.title", { model: row().item.name })}
                  </div>
                  <For each={orderedSpeeds(speeds())}>
                    {(speed, place) => (
                      <div
                        role="menuitemradio"
                        aria-checked={row().preset.speed === speed}
                        data-slot="model-presets-speed-option"
                        data-active={place() === state.speeds ? "" : undefined}
                        onClick={() => setSpeed(row(), speed, true)}
                      >
                        <span data-slot="model-presets-speed-icon">
                          <SpeedIcon speed={speed} offered={speeds()} />
                        </span>
                        <span data-slot="model-presets-speed-name">{speedName(speed)}</span>
                        <span data-slot="model-presets-speed-description">{speedDescription(speed, speeds())}</span>
                        <Show when={speed ? rowOffer(row().item, speed) : undefined}>
                          {(offer) => (
                            <span data-slot="model-presets-promo" data-free={offer().free ? "" : undefined}>
                              {offerLabel(offer())}
                            </span>
                          )}
                        </Show>
                        <span data-slot="model-presets-factor">
                          <Show when={factorOf(speed, speeds())}>{(factor) => formatFactor(factor())}</Show>
                        </span>
                        <span data-slot="model-presets-check">
                          <Show when={row().preset.speed === speed}>
                            <Icon name="check" />
                          </Show>
                        </span>
                      </div>
                    )}
                  </For>
                  <div data-slot="model-presets-footnote">{language.t("model.presets.speeds.footnote")}</div>
                </div>
              )}
            </Show>
          </div>
        </Show>
        <div data-slot="model-presets-hints">
          <Hint keys="← →" label={language.t("model.presets.hint.effort")} />
          <Show when={speeds().length > 0}>
            <Hint keys={keysLabel([alt(), "F"])} label={language.t("model.presets.hint.speed")} />
          </Show>
          <Hint
            keys={keysLabel([mod(), "↵"])}
            label={language.t(view() === "all" ? "model.presets.hint.presets" : "model.presets.hint.all")}
          />
          {/* Starring comes last: a model's effort and speed are chosen first, then kept. */}
          <Show when={active()}>
            {(row) => (
              <Hint
                keys={keysLabel([mod(), "F"])}
                label={language.t(
                  row().kind === "preset" ? "model.presets.hint.unfavorite" : "model.presets.hint.favorite",
                )}
              />
            )}
          </Show>
          <span class="ms-auto">
            <Hint
              keys="↵"
              label={language.t(view() === "all" ? "model.presets.hint.use" : "model.presets.hint.done")}
            />
          </span>
        </div>
      </div>
    </>
  )
}

import { Popover } from "@kobalte/core/popover"
import { batch, createEffect, createMemo, on, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@mdevs/mai-ui/button"
import { Icon } from "@mdevs/mai-ui/icon"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { useModelPresets } from "./preset-store"
import { accountOf, type Preset, type Speed } from "./presets"
import type { ModelSelection } from "./selection"
import "./preset-menu.css"

import { request, setRequest, keyOf, PresetIcon, SpeedMark, type Item } from "./preset-menu-rows"
import { ModelPresetMenu } from "./preset-menu-list"

export { toggleModelPresetMenu } from "./preset-menu-rows"

export function createModelPresets(input: { model: ModelSelection }) {
  const store = useModelPresets()
  const speedsOf = (item: Item): readonly Speed[] => input.model.speed?.available(keyOf(item)) ?? []

  const listed = createMemo(() => input.model.list().filter((item) => input.model.visible(keyOf(item))))

  const catalog = createMemo(
    () => new Map(input.model.list().map((item) => [`${item.provider.id}:${item.id}`, item] as const)),
  )

  const find = (preset: Preset) => catalog().get(`${preset.providerID}:${preset.modelID}`)
  const variantsOf = (item: Item) => Object.keys(item.variants ?? {})
  // The effort a model runs at when nothing names one: the one last used with it.
  const variantOf = (item: Item) => input.model.variant.current(keyOf(item))

  const currentItem = () => input.model.standard?.() ?? input.model.current()

  const current = createMemo((): Preset | undefined => {
    const item = currentItem()

    return item && { ...keyOf(item), variant: input.model.variant.current(), speed: input.model.speed?.current() }
  })

  // A preset saved for a model's own speed entry ("gpt-5.5-fast") is that model at that speed.
  const resolve = (preset: Preset): Preset => {
    if (find(preset)) return preset
    const model = input.model.speed?.resolve(preset)

    return model?.speed ? { ...preset, modelID: model.modelID, speed: model.speed } : preset
  }

  const sameModel = (a: Preset, b: Preset) => a.providerID === b.providerID && a.modelID === b.modelID
  const isFavorite = (preset: Preset) => input.model.favorite.list().some((item) => sameModel(keyOf(item), preset))

  // The favorites: the models starred anywhere in the app, each at the effort and speed saved for it here, in the
  // order saved here. A model starred elsewhere joins at the effort last used with it and the speed it was starred at.
  const presets = createMemo((): Preset[] => {
    const saved = (store.saved() ?? []).map(resolve).filter(isFavorite)

    const added = input.model.favorite
      .list()
      .filter((item) => !saved.some((preset) => sameModel(preset, keyOf(item))))
      .map(
        (item): Preset => ({
          ...keyOf(item),
          variant: variantOf(item),
          speed: input.model.speed?.favorite(keyOf(item)),
        }),
      )

    return [...saved, ...added]
  })

  // Presets whose model the catalog still offers, with their place in the saved list, in the order the menu lists
  // them: one provider's presets sit together, in the order their providers first appear. Their numbers and the
  // number keys follow this order, so they always count down the list.
  const valid = createMemo(() => {
    const entries = presets().flatMap((saved, index) => {
      const preset = resolve(saved)
      const item = find(preset)

      return item ? [{ preset, item, index }] : []
    })

    return [...new Set(entries.map((entry) => accountOf(entry.item)))].flatMap((account) =>
      entries.filter((entry) => accountOf(entry.item) === account),
    )
  })

  const apply = (preset: Preset) =>
    batch(() => {
      input.model.set({ providerID: preset.providerID, modelID: preset.modelID }, { recent: true })

      // Picking a model restores the speed last used with it; a preset names its own.
      if (input.model.speed && input.model.speed.current() !== preset.speed) input.model.speed.set(preset.speed)
      input.model.variant.set(preset.variant)
    })

  return {
    listed,
    find,
    variantsOf,
    variantOf,
    speedsOf,
    current,
    currentItem,
    presets,
    valid,
    apply,
    save: store.save,
    /** Stars a model at an effort and speed: it joins the favorites here and everywhere else in the app. */
    favorite(preset: Preset) {
      batch(() => {
        store.save([...presets(), preset])

        if (!isFavorite(preset)) input.model.favorite.toggle(preset)
      })
    },
    /** Unstars one favorite; the model stops being a favorite once none of its favorites is left. */
    unfavorite(index: number) {
      const list = presets()
      const removed = list[index]

      if (!removed) return
      const rest = list.filter((_, place) => place !== index)

      batch(() => {
        store.save(rest)

        if (!rest.some((preset) => sameModel(preset, removed)) && isFavorite(removed))
          input.model.favorite.toggle(removed)
      })
    },
    speedsNoted: store.speedsNoted,
    noteSpeeds: store.noteSpeeds,
    /** Keeps the favorites' order as it shows, once the menu opens. */
    settle() {
      if (!store.saved()) store.save(presets())
    },
    /** Switches to the preset a number key names. */
    switchTo(number: number) {
      const entry = valid()[number - 1]

      if (entry) apply(entry.preset)
    },
  }
}

export function ModelPresetControl(props: {
  model: ModelSelection
  title: string
  keybind: string[]
  onClose: () => void
}) {
  const language = useLanguage()
  const controller = createModelPresets({ model: props.model })
  const [state, setState] = createStore({ open: false })
  let trigger: HTMLButtonElement | undefined

  const setOpen = (open: boolean) => {
    if (open) controller.settle()
    setState("open", open)
  }

  // Several composers can be mounted at once: the one holding focus answers, else the first one on screen.
  createEffect(
    on(
      () => request.count,
      (count) => {
        if (!trigger || trigger.offsetParent === null) return

        const answer = () => {
          if (request.handled === count) return
          setRequest("handled", count)
          setOpen(!state.open)
        }

        if (state.open || trigger.closest('[data-component="composer"]')?.contains(document.activeElement))
          return answer()
        queueMicrotask(answer)
      },
      { defer: true },
    ),
  )

  const item = () => controller.currentItem()

  return (
    <Popover open={state.open} onOpenChange={setOpen} placement="top-start" gutter={6}>
      <Tooltip
        inactive={state.open}
        placement="top"
        value={
          <>
            {props.title}
            <Keybind keys={props.keybind} variant="neutral" />
          </>
        }
      >
        <Popover.Trigger
          as={Button}
          ref={(element: HTMLButtonElement) => {
            trigger = element
          }}
          data-action="composer-model"
          data-control-type="presets"
          variant="ghost-muted"
          size="normal"
          class="min-w-0 max-w-[60cqw] justify-start ![font-weight:440]"
          style={{ height: "28px" }}
          aria-label={props.title}
          onMouseDown={(event: MouseEvent) => event.preventDefault()}
        >
          <Show when={item()}>{(value) => <PresetIcon item={value()} />}</Show>
          <span class="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap leading-4">
            <bdi class="min-w-0 truncate">{item()?.name ?? language.t("dialog.model.select.title")}</bdi>
            <Show when={controller.current()?.variant}>
              {(variant) => <span class="shrink-0 capitalize text-v2-text-text-muted">{variant()}</span>}
            </Show>
            <Show when={item() && controller.current()?.speed}>
              {(speed) => <SpeedMark speed={speed()} offered={controller.speedsOf(item()!)} />}
            </Show>
          </span>
          <span class="-ml-0.5 -mr-1 flex shrink-0">
            <Icon name="chevron-down" />
          </span>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          data-component="menu-v2-content"
          data-slot="model-presets"
          aria-label={language.t("model.presets.label")}
          // Closing returns the caret to the prompt, not the trigger: the next thing typed is the message.
          onCloseAutoFocus={(event: Event) => {
            event.preventDefault()
            props.onClose()
          }}
        >
          <ModelPresetMenu controller={controller} onClose={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  )
}

/** The icon of the model's maker, so a model looks the same whichever provider serves it. */

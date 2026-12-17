import { createEffect, createMemo, createUniqueId, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useSpring } from "@mdevs/mai-ui/motion-spring"
import { frameLoop, observeReducedMotion, prefersReducedMotion, Spring } from "@mdevs/mai-ui/motion"
import type { FormInfo } from "@mdevs/mai-client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { useCommand } from "@/shell/commands/command"
import { useServerSDK } from "@/runtime/server/client"
import { createQuestionDock } from "./question-controller"
import { questionProblem, type QuestionProblem, type QuestionSendAction } from "./question-machine"
import "./question-answer-composer.css"
import { questionEnter, type QuestionSubmitKey } from "./question-keys"
import { fitCustomAnswer, questionSubmitShortcuts } from "./question-submit"
import { useSettings } from "@/settings/model"
import { morph } from "../composer/spring-height"

export const IS_MAC = /(Mac|iPod|iPhone|iPad)/.test(navigator.platform)

// Keys typed closer together than this are still the chat draft's, so an arriving question drops them.
export const TYPING_PAUSE_MS = 800

export const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"])

// When a key was last pressed anywhere, so a question can tell whether it arrived while someone was typing.
export let lastKeyAt = Number.NEGATIVE_INFINITY

document.addEventListener("keydown", () => (lastKeyAt = performance.now()), { capture: true, passive: true })

export type QuestionDockClassicRefs = {
  root?: HTMLDivElement
  detailsRef?: HTMLDivElement
  optionsRef?: HTMLDivElement
  customRef?: HTMLButtonElement
  customInput?: HTMLTextAreaElement
  dismissRef?: HTMLButtonElement
  foldRef?: HTMLButtonElement
  optsRef: HTMLDivElement[]
  focusFrame?: number
}

export type QuestionDockClassicProps = {
  request: FormInfo
  onSubmit?: () => void
  composer?: boolean
  respond?: (action: QuestionSendAction) => void
}

export function createQuestionDockClassicState(props: QuestionDockClassicProps, refs: QuestionDockClassicRefs) {
  const language = useLanguage()
  const command = useCommand()
  const settings = useSettings()
  // The New question UI sends with Enter, as the chat composer does; the submit key setting is the classic dock's.
  const submitKey = (): QuestionSubmitKey => (props.composer ? "enter" : settings.general.questionSubmitKey())

  const form = createQuestionDock({
    ...(props.respond ? { respond: props.respond } : { sdk: useServerSDK() }),
    language,
    request: () => props.request,
    onSubmit: () => props.onSubmit?.(),
  })

  const questions = form.questions

  const total = createMemo(() => questions().length)

  const [store, setStore] = createStore({
    editing: false,
    // The question whose answer the user tried to send while it would be rejected; its problem shows until fixed.
    // SAFETY: widens the initial undefined to the type of a question's index.
    checked: undefined as number | undefined,
    // The answer the composer's arrow keys or the pointer highlight; focus stays in the composer.
    // SAFETY: widens the initial undefined to the type of a highlighted answer's index.
    activeOption: undefined as number | undefined,
    keyboard: false,
    reducedMotion: prefersReducedMotion(),
    focus: 0,
    minimized: false,
    optionsHeight: 180,
  })

  onCleanup(observeReducedMotion(() => setStore("reducedMotion", prefersReducedMotion())))

  const question = createMemo(() => questions()[form.tab()])
  const options = createMemo(() => question()?.options ?? [])
  const input = () => form.draft(form.tab()).customText
  const on = () => form.draft(form.tab()).customSelected
  const multi = createMemo(() => question()?.multiple === true)
  const count = createMemo(() => options().length + (props.composer ? 0 : 1))

  const summary = createMemo(() => {
    if (total() === 1) return language.t("session.question.title")
    const n = Math.min(form.tab() + 1, total())

    return language.t("session.question.progress", { current: n, total: total() })
  })

  const customLabel = () => language.t("ui.question.custom.answerPlaceholder")

  const answerLabel = () => (props.composer ? language.t("ui.question.custom.placeholder") : customLabel())

  const customChosen = () => on() && !!input().trim()

  const allowCustom = () => !props.composer || question()?.custom === true

  const problemText = (value: QuestionProblem) => {
    if (value.type === "required") return language.t("session.question.problem.required")

    return language.plural(
      value.type === "min" ? "session.question.problem.min" : "session.question.problem.max",
      value.count,
    )
  }

  const problem = createMemo(() => {
    const spec = question()

    if (!props.composer || !spec || store.checked !== form.tab()) return undefined

    return questionProblem(spec, form.draft(form.tab()))
  })

  const activeOption = () => store.activeOption

  const setActiveOption = (index: number | undefined) => setStore("activeOption", index)

  const listID = createUniqueId()

  const questionID = `${listID}-question`

  const optionID = (index: number) => `${listID}-${form.tab()}-${index}`

  const activeDescendant = () => {
    const index = activeOption()

    return index === undefined ? undefined : optionID(index)
  }

  const last = createMemo(() => form.tab() >= total() - 1)

  const lastLabel = () => language.t(props.composer ? "ui.promptInput.send" : "ui.common.submit")

  const advanceLabel = () => (last() ? lastLabel() : language.t("ui.common.next"))

  const collapse = useSpring(
    () => (store.minimized ? 1 : 0),
    { visualDuration: 0.3, bounce: 0 },
    () => (store.reducedMotion || store.keyboard ? store.minimized : undefined),
  )

  const hidden = createMemo(() => Math.max(0, Math.min(1, collapse())))
  const optionsOff = createMemo(() => hidden() > 0.98)

  const measure = () => {
    if (!refs.root) return

    if (refs.customInput) fitCustomAnswer(refs.customInput)

    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] > .scroll-view__viewport')
    const head = scroller instanceof HTMLElement ? scroller.firstElementChild : undefined

    const top =
      head instanceof HTMLElement && head.classList.contains("sticky")
        ? head.getBoundingClientRect().bottom
        : scroller instanceof HTMLElement
          ? scroller.getBoundingClientRect().top
          : 0

    const dock = refs.root.closest('[data-component="session-composer-dock"]')
    // In the app this row can have zero height and overflow upward; the containing panel bounds the question.
    const column = bounds(dock?.parentElement)
    const parent = dock?.parentElement?.getBoundingClientRect()
    const edge = parent && parent.width > 0 ? parent.bottom : Infinity
    const view = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : Infinity
    const bottom = Math.min(window.innerHeight, view, column?.bottom ?? Infinity, edge)

    const around =
      dock instanceof HTMLElement
        ? Math.max(0, dock.getBoundingClientRect().height - refs.root.getBoundingClientRect().height)
        : 0

    const gap = 8
    const max = Math.max(240, Math.floor(bottom - Math.max(0, top, column?.top ?? 0) - around - gap))
    refs.root.style.setProperty("--question-prompt-max-height", `${max}px`)
  }

  const clamp = (i: number) => Math.max(0, Math.min(count() - 1, i))

  const pickFocus = (tab: number = form.tab()) => {
    const list = questions()[tab]?.options ?? []
    const draft = form.draft(tab)

    if (draft.customSelected) return list.length

    return Math.max(
      0,
      list.findIndex((item) => draft.selected.includes(item.value)),
    )
  }

  const reveal = (row: HTMLElement | null | undefined) => {
    if (!row || !refs.optionsRef) return
    refs.optionsRef.scrollTop = Math.min(
      row.offsetTop,
      Math.max(refs.optionsRef.scrollTop, row.offsetTop + row.offsetHeight - refs.optionsRef.clientHeight),
    )
  }

  const highlight = (index: number) => {
    setActiveOption(index)
    reveal(refs.optsRef[index])
  }

  const focusField = () => {
    if (!matchMedia("(pointer: coarse)").matches) refs.customInput?.focus({ preventScroll: true })
  }

  // The answer the list highlights when it takes focus: the first picked one, or the first.
  const restingOption = () =>
    Math.max(
      0,
      options().findIndex((item) => picked(item.value)),
    )

  // Where a question starts: on its answers, or in the field when it has none or already holds a typed answer.
  const land = () => {
    setActiveOption(undefined)

    if (allowCustom() && (options().length === 0 || (on() && input()))) return focusField()
    refs.optionsRef?.focus({ preventScroll: true })
    highlight(restingOption())
  }

  // The arrow keys and End land in the custom answer's field rather than on its toggle, so the answer is typed at once.
  const focus = (i: number, field = false) => {
    const next = clamp(i)
    setStore("focus", next)

    if (store.editing) return

    if (refs.focusFrame !== undefined) cancelAnimationFrame(refs.focusFrame)
    refs.focusFrame = requestAnimationFrame(() => {
      refs.focusFrame = undefined
      const custom = field ? refs.customInput : refs.customRef
      const el = next === options().length ? custom : refs.optsRef[next]
      el?.focus({ preventScroll: true })
      reveal(el?.closest<HTMLElement>('[data-slot="question-option"]'))
    })
  }

  onMount(() => {
    let raf: number | undefined

    const update = () => {
      if (raf !== undefined) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        raf = undefined
        measure()
      })
    }

    measure()
    makeEventListener(window, "resize", update)

    if (window.visualViewport) {
      makeEventListener(window.visualViewport, "resize", update)
      makeEventListener(window.visualViewport, "scroll", update)
    }

    const dock = refs.root?.closest('[data-component="session-composer-dock"]')
    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] > .scroll-view__viewport')
    createResizeObserver([dock, scroller, refs.customInput], update)

    onCleanup(() => {
      if (raf !== undefined) cancelAnimationFrame(raf)
    })

    if (!props.composer) return focus(pickFocus())

    if (refs.root) guardArrival(refs.root)
    land()
  })

  // Focus moves to the arriving question, but keys still being typed for the chat draft as it arrives answer nothing:
  // while someone is typing, each key closer than a pause to the one before is dropped, until a pause or a click.
  const guardArrival = (el: HTMLElement) => {
    let typed = lastKeyAt

    let guarding = performance.now() - typed < TYPING_PAUSE_MS

    if (!guarding) return

    makeEventListener(el, "pointerdown", () => (guarding = false))
    makeEventListener(
      el,
      "keydown",
      (event) => {
        if (!guarding || MODIFIER_KEYS.has(event.key)) return

        // Shortcuts pass, except Cmd/Ctrl+Enter, which sends a chat draft and would also send the question.
        if ((event.ctrlKey || event.metaKey) && event.key !== "Enter") return

        const now = performance.now()

        guarding = now - typed < TYPING_PAUSE_MS
        typed = now

        if (!guarding) return
        event.preventDefault()
        event.stopPropagation()
      },
      { capture: true },
    )
  }

  createEffect(() => {
    const el = refs.optionsRef

    if (!el) return
    const update = () => setStore("optionsHeight", (height) => Math.max(height, el.scrollHeight))
    update()
    createResizeObserver(el, update)
  })

  onCleanup(() => {
    if (refs.focusFrame !== undefined) cancelAnimationFrame(refs.focusFrame)
  })

  // The custom answer's field fits its text as it is typed and when another question's answer shows in it.
  createEffect(() => {
    input()

    if (refs.customInput) fitCustomAnswer(refs.customInput)
  })

  const sending = form.busy
  const shortcuts = createMemo(() => questionSubmitShortcuts(submitKey(), IS_MAC, language.t("common.key.ctrl")))
  const backShortcut = () => (IS_MAC ? "⌘[" : `${language.t("common.key.alt")}+←`)

  const reject = form.dismiss

  const picked = (answer: string) => form.draft(form.tab()).selected.includes(answer)

  const customToggle = () => {
    if (sending()) return
    setStore("focus", options().length)

    if (props.composer || !multi() || !on()) {
      form.selectCustom()
      setStore("editing", true)
      refs.customInput?.focus()

      return
    }

    form.deselectCustom()
    setStore("editing", false)
    focus(options().length)
  }

  const move = (step: number) => {
    if (store.editing || sending()) return
    focus(store.focus + step, true)
  }

  // Keys on the answer list, which keeps focus while the highlight moves. Typing a custom answer needs the field.
  const listKeys = (event: KeyboardEvent) => {
    if (sending() || event.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey)
      return

    const size = options().length

    const active = activeOption()

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()

      const step = event.key === "ArrowDown" ? 1 : -1

      if (active === undefined) return highlight(step > 0 ? 0 : size - 1)

      // Down from the last answer goes on to the field, or wraps without one; Up from the first wraps to the last.
      if (active + step === size) {
        if (!allowCustom()) return highlight(0)

        setActiveOption(undefined)

        return refs.customInput?.focus({ preventScroll: true })
      }

      highlight(active + step < 0 ? size - 1 : active + step)

      return
    }

    if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      highlight(event.key === "Home" ? 0 : size - 1)

      return
    }

    const enter = questionEnter(event, submitKey())

    if (enter === "submit") {
      event.preventDefault()

      if (!event.repeat) enterAnswer()

      return
    }

    // Typing starts the custom answer, as typing anywhere starts the chat draft. Numbers and Space still pick.
    if (event.key.length === 1 && !/^[1-9 ]$/.test(event.key) && allowCustom() && refs.customInput) {
      refs.customInput.focus({ preventScroll: true })
      refs.customInput.setSelectionRange(refs.customInput.value.length, refs.customInput.value.length)

      return
    }

    const index =
      event.key === " " || enter === "select" ? active : /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : undefined

    if (index === undefined || index >= size) return
    event.preventDefault()

    if (event.repeat) return

    // A number answers a single-choice question: it picks and moves on, or sends on the last question.
    if (/^[1-9]$/.test(event.key) && !multi()) return commit(index)
    selectOption(index)
  }

  const nav = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return

    if (event.key === "Escape") {
      event.preventDefault()
      reject()

      return
    }

    const previous = IS_MAC
      ? event.metaKey && !event.ctrlKey && !event.altKey && event.key === "["
      : event.altKey && !event.ctrlKey && !event.metaKey && event.key === "ArrowLeft"

    if (previous) {
      if (event.repeat) return
      event.preventDefault()
      back()

      return
    }

    const mod = (event.metaKey || event.ctrlKey) && !event.altKey

    if (mod && event.key === "Enter") {
      if (event.repeat) return
      event.preventDefault()
      enterAnswer()

      return
    }

    const target =
      event.target instanceof HTMLElement ? event.target.closest('[data-slot="question-options"]') : undefined

    if (store.editing || event.target === refs.customInput) return

    if (event.altKey || event.ctrlKey || event.metaKey) return

    if (/^[1-9]$/.test(event.key)) {
      if (event.repeat || store.minimized || sending()) return
      const index = Number(event.key) - 1

      if (index >= count()) return
      event.preventDefault()

      if (index === options().length) {
        customToggle()

        return
      }

      if (props.composer && !multi()) return commit(index)
      selectOption(index)
      focus(index)

      return
    }

    if (!(target instanceof HTMLElement)) return

    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault()
      move(1)

      return
    }

    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault()
      move(-1)

      return
    }

    if (event.key === "Home") {
      event.preventDefault()
      focus(0)

      return
    }

    if (event.key !== "End") return
    event.preventDefault()
    focus(count() - 1, true)
  }

  const selectOption = (optIndex: number) => {
    if (sending()) return
    const opt = options()[optIndex]

    if (!opt) return
    setStore("editing", false)
    form.pick(opt.value)

    if (props.composer) highlight(optIndex)
  }

  const commitCustom = () => {
    setStore("editing", false)
    focus(options().length)
  }

  // The submit key on an answer picks it first on a single-choice question; on a multiple-choice one, it moves on with
  // the answers already marked.
  const commit = (optIndex: number) => {
    if (sending()) return

    if (!multi()) selectOption(optIndex)
    next()
  }

  // The submit key on the custom answer's toggle opens its field while it is still empty on a single-choice question,
  // since there is nothing to pick yet.
  const commitCustomToggle = () => {
    if (sending()) return

    if (multi()) return next()

    if (!input().trim()) return customToggle()
    form.selectCustom()
    next()
  }

  const answerFieldFocused = () => !!props.composer && document.activeElement === refs.customInput

  const enterAnswer = () => {
    const active = document.activeElement === refs.optionsRef ? activeOption() : undefined

    if (active !== undefined) return commit(active)
    next()
  }

  const next = () => {
    if (sending()) return

    if (store.editing && !props.composer) commitCustom()

    // Sending from the last question goes back to the first one the server would reject.
    if (props.composer) {
      const spec = question()

      if (spec && questionProblem(spec, form.draft(form.tab()))) return setStore("checked", form.tab())

      const first = last() ? questions().findIndex((item, index) => questionProblem(item, form.draft(index))) : -1

      if (first >= 0) {
        jump(first)
        setStore("checked", first)

        return
      }
    }

    if (form.tab() >= total() - 1) {
      form.reply()

      return
    }

    const tab = form.tab() + 1

    const focusFirst = answerFieldFocused() && questions()[tab]?.options.length

    jump(tab, focusFirst ? 0 : undefined)
  }

  const back = () => {
    if (sending() || form.tab() <= 0) return
    jump(form.tab() - 1)
  }

  const jump = (tab: number, focusIndex?: number) => {
    if (sending() || tab === form.tab()) return
    const keepAnswerFocus = focusIndex === undefined && answerFieldFocused()

    const body = refs.root?.querySelector<HTMLElement>('[data-slot="question-body"]')

    const from = body?.getBoundingClientRect().height

    setActiveOption(undefined)
    form.selectTab(tab)
    setStore("editing", keepAnswerFocus)

    if (refs.detailsRef) refs.detailsRef.scrollTop = 0

    if (refs.optionsRef) {
      refs.optionsRef.scrollTop = 0
      setStore("optionsHeight", refs.optionsRef.scrollHeight)
    }

    if (props.composer && body && from !== undefined) resize(body, from)

    // Folded, switching questions only changes the header, so focus stays on the dash that was pressed.
    if (props.composer) return store.minimized || land()

    if (!store.minimized && !keepAnswerFocus) focus(focusIndex ?? pickFocus(tab))
  }

  let stopResize: (() => void) | undefined

  // Switching questions springs the card from the old question's height to the new one's, on the composer docks' height
  // spring, and the card's edge clips the new question while it moves. The target is read each frame, so a question
  // whose Markdown renders late still lands on its height, and a switch mid-way starts from the height shown.
  const resize = (body: HTMLElement, from: number) => {
    stopResize?.()

    if (store.reducedMotion) return
    const spring = Spring.fromDuration(from, morph())

    let first = true

    const stop = () => {
      remove()
      stopResize = undefined
      ;["height", "flex", "overflow"].forEach((prop) => body.style.removeProperty(prop))
    }

    // The card grows to fill the dock, which would override a height, so it holds its own size while it moves.
    body.style.flex = "none"
    body.style.overflow = "clip"
    body.style.height = `${from}px`

    const remove = frameLoop.add((dt) => {
      if (!body.isConnected) {
        stop()

        return false
      }
      // Read with the card's own layout, so the target keeps the dock's height limit.
      ;["height", "flex"].forEach((prop) => body.style.removeProperty(prop))
      spring.set(body.getBoundingClientRect().height)

      // Questions of the same size can still differ by a pixel or two, which a spring would only creep across.
      const settled = first && Math.abs(spring.target - from) < 4
      first = false

      const value = spring.step(dt)

      if (settled || (value === spring.target && spring.velocity === 0)) {
        stop()

        return false
      }

      body.style.flex = "none"
      body.style.height = `${value}px`

      return true
    })

    stopResize = stop
  }

  onCleanup(() => stopResize?.())

  command.register("session.question.back", () => [
    {
      id: "session.question.back",
      title: language.t("ui.common.back"),
      keybind: IS_MAC ? "mod+[" : "alt+arrowleft",
      hidden: true,
      // Stay registered while sending so the shortcut does not fall through to history navigation.
      disabled: form.tab() <= 0,
      when: () => form.tab() > 0,
      onSelect: back,
    },
  ])

  const minimize = () => {
    if (sending() || store.minimized) return

    if (refs.optionsRef) setStore("optionsHeight", refs.optionsRef.offsetHeight)

    setStore("editing", false)
    setStore("minimized", true)

    // The answers turn inert, so focus in them, or already dropped to the page by a press on the header, moves to the fold
    // button.
    if (props.composer && (refs.root?.contains(document.activeElement) || document.activeElement === document.body))
      refs.foldRef?.focus({ preventScroll: true, focusVisible: store.keyboard })
  }

  const restore = () => {
    if (sending() || !store.minimized) return
    setStore("minimized", false)

    if (props.composer) return land()
    focus(pickFocus())
  }

  const toggleFold = () => (store.minimized ? restore() : minimize())

  // In the New question UI the whole header folds and unfolds the question, as its fold button does. Its links and
  // buttons keep their own clicks, and selecting its text doesn't fold it.
  const foldFromHeader = (event: MouseEvent) => {
    if (!props.composer || !(event.target instanceof Element)) return

    if (
      !event.target.closest('[data-slot="question-header"]') ||
      event.target.closest('a, button, [data-slot="question-header-actions"]')
    )
      return

    if (window.getSelection()?.isCollapsed === false) return

    toggleFold()
  }

  return {
    language,
    submitKey,
    form,
    questions,
    total,
    store,
    setStore,
    question,
    options,
    input,
    on,
    multi,
    count,
    summary,
    customLabel,
    answerLabel,
    customChosen,
    allowCustom,
    problemText,
    problem,
    activeOption,
    setActiveOption,
    listID,
    questionID,
    optionID,
    activeDescendant,
    last,
    lastLabel,
    advanceLabel,
    collapse,
    hidden,
    optionsOff,
    measure,
    clamp,
    pickFocus,
    reveal,
    highlight,
    focusField,
    restingOption,
    land,
    focus,
    guardArrival,
    sending,
    shortcuts,
    backShortcut,
    reject,
    picked,
    customToggle,
    move,
    listKeys,
    nav,
    selectOption,
    commitCustom,
    commit,
    commitCustomToggle,
    answerFieldFocused,
    enterAnswer,
    next,
    back,
    jump,
    minimize,
    restore,
    toggleFold,
    foldFromHeader,
  }
}

export function caretOnFirstLine(field: HTMLTextAreaElement) {
  // SAFETY: cloning a textarea returns a textarea.
  const probe = field.cloneNode() as HTMLTextAreaElement

  probe.removeAttribute("id")
  Object.assign(probe.style, {
    position: "absolute",
    visibility: "hidden",
    height: "auto",
    width: `${field.offsetWidth}px`,
  })
  field.parentElement?.append(probe)
  probe.value = field.value.slice(0, field.selectionStart)

  const before = probe.scrollHeight

  probe.value = ""

  const single = probe.scrollHeight

  probe.remove()

  return before <= single
}

export function bounds(el: Element | null | undefined): DOMRect | undefined {
  if (!el) return undefined

  const rect = el.getBoundingClientRect()

  return rect.height >= 1 ? rect : bounds(el.parentElement)
}

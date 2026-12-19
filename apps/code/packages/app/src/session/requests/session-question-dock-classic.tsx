import { For, Show, type Component } from "solid-js"
import { Button } from "@mdevs/mai-ui/button"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { DockPrompt } from "@mdevs/mai-session-ui/dock-prompt"
import { LinkedText } from "@mdevs/mai-session-ui/linked-text"
import { Markdown } from "@mdevs/mai-session-ui/markdown"
import { Icon } from "@mdevs/mai-ui/icon"
import { Keybind } from "@mdevs/mai-ui/keybind"
import "./question-answer-composer.css"
import { questionEnter, type QuestionSubmitKey } from "./question-keys"

import {
  IS_MAC,
  caretOnFirstLine,
  createQuestionDockClassicState,
  type QuestionDockClassicProps,
  type QuestionDockClassicRefs,
} from "./session-question-dock-state"

function Mark(props: { multi: boolean; picked: boolean }) {
  return (
    <span data-slot="question-option-check" aria-hidden="true">
      <span data-slot="question-option-box" data-type={props.multi ? "checkbox" : "radio"} data-picked={props.picked}>
        <Show when={props.multi} fallback={<span data-slot="question-option-radio-dot" />}>
          <Icon name="check" size="normal" />
        </Show>
      </span>
    </span>
  )
}

function Option(props: {
  id?: string
  active?: boolean
  multi: boolean
  picked: boolean
  label: string
  description?: string
  number: number
  disabled: boolean
  submit: QuestionSubmitKey
  ref?: (el: HTMLDivElement) => void
  onFocus?: VoidFunction
  onClick: VoidFunction
  onCommit: VoidFunction
}) {
  let pointer: { x: number; y: number } | undefined

  return (
    <div
      ref={props.ref}
      id={props.id}
      data-slot="question-option"
      data-active={props.active || undefined}
      data-picked={props.picked}
      data-disabled={props.disabled}
      role={props.id ? "option" : props.multi ? "checkbox" : "radio"}
      aria-selected={props.id ? props.picked : undefined}
      aria-checked={props.id ? undefined : props.picked}
      aria-keyshortcuts={props.number <= 9 ? String(props.number) : undefined}
      aria-disabled={props.disabled}
      tabindex={props.id ? undefined : props.disabled ? -1 : 0}
      onFocus={props.onFocus}
      onPointerDown={(event) => (pointer = { x: event.clientX, y: event.clientY })}
      onClick={(event) => {
        const moved = pointer && (event.clientX !== pointer.x || event.clientY !== pointer.y)

        pointer = undefined

        if (props.disabled) return

        const selection = window.getSelection()

        // Padding and nonselectable marks can retain an old highlight without selecting text.
        if (
          event.detail > 0 &&
          (moved || event.shiftKey) &&
          !(event.target instanceof Element && event.target.closest('[data-slot="question-option-check"]')) &&
          selection &&
          !selection.isCollapsed &&
          selection.getRangeAt(0).intersectsNode(event.currentTarget)
        )
          return

        props.onClick()
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return

        const enter = questionEnter(event, props.submit)

        if (event.key !== " " && !enter) return
        event.preventDefault()

        if (event.repeat || props.disabled) return

        if (enter === "submit") return props.onCommit()

        props.onClick()
      }}
    >
      <Mark multi={props.multi} picked={props.picked} />
      <span data-slot="question-option-main">
        <span data-slot="option-label">
          <bdi>{props.label}</bdi>
        </span>
        <Show when={props.description}>
          <span data-slot="option-description">
            <bdi>{props.description}</bdi>
          </span>
        </Show>
      </span>
      <Show when={props.number <= 9}>
        <Keybind
          keys={[String(props.number)]}
          variant={props.picked ? "outline" : "neutral"}
          data-slot="question-option-shortcut"
          aria-hidden="true"
        />
      </Show>
    </div>
  )
}

export const SessionQuestionDockClassic: Component<QuestionDockClassicProps> = (props) => {
  const refs: QuestionDockClassicRefs = { optsRef: [] }
  const {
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
    hidden,
    optionsOff,
    clamp,
    highlight,
    restingOption,
    focus,
    sending,
    shortcuts,
    backShortcut,
    reject,
    picked,
    customToggle,
    listKeys,
    nav,
    selectOption,
    commit,
    commitCustomToggle,
    answerFieldFocused,
    next,
    back,
    jump,
    minimize,
    restore,
    foldFromHeader,
    problemText,
  } = createQuestionDockClassicState(props, refs)

  const customField = () => (
    <textarea
      ref={(el) => (refs.customInput = el)}
      class="question-custom-field"
      data-slot="question-custom-input"
      data-scrollable={props.composer || undefined}
      rows={1}
      dir="auto"
      aria-label={answerLabel()}
      aria-describedby={props.composer ? questionID : undefined}
      placeholder={answerLabel()}
      data-unchosen={(props.composer && !on() && !!input().trim()) || undefined}
      value={input()}
      disabled={sending()}
      onFocus={() => {
        if (refs.focusFrame !== undefined) cancelAnimationFrame(refs.focusFrame)
        refs.focusFrame = undefined
        setStore("focus", clamp(options().length))
        setStore("editing", true)
        setActiveOption(undefined)
      }}
      onClick={() => {
        if (!props.composer || input().trim()) form.selectCustom()
      }}
      onBlur={() => setStore("editing", false)}
      onKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229) return

        if (e.key === "Escape" && !props.composer) {
          e.preventDefault()
          setStore("editing", false)
          focus(options().length)

          return
        }

        // Escape leaves the field for the answers, or for Dismiss without any, so a second Escape dismisses.
        if (e.key === "Escape") {
          e.preventDefault()

          if (options().length === 0) return refs.dismissRef?.focus()
          refs.optionsRef?.focus({ preventScroll: true })
          highlight(restingOption())

          return
        }

        if ((e.metaKey || e.ctrlKey) && !e.altKey) return

        // Up from the first line of the composer's field returns to the last answer.
        if (
          props.composer &&
          options().length > 0 &&
          e.key === "ArrowUp" &&
          !e.shiftKey &&
          !e.altKey &&
          e.currentTarget.selectionStart === e.currentTarget.selectionEnd &&
          caretOnFirstLine(e.currentTarget)
        ) {
          e.preventDefault()
          refs.optionsRef?.focus({ preventScroll: true })
          highlight(options().length - 1)

          return
        }

        // Up from the start of the inline field returns to the answers above it.
        if (
          !props.composer &&
          e.key === "ArrowUp" &&
          !e.shiftKey &&
          !e.altKey &&
          e.currentTarget.selectionStart === 0 &&
          e.currentTarget.selectionEnd === 0
        ) {
          e.preventDefault()
          setStore("editing", false)
          focus(options().length - 1)

          return
        }

        // The other Enter starts a new line, as the field does by itself.
        if (questionEnter(e, submitKey()) !== "submit") return
        e.preventDefault()

        if (!e.repeat) next()
      }}
      onInput={(e) => form.input(e.currentTarget.value)}
    />
  )

  return (
    <div
      data-component="session-question-dock"
      data-keyboard={store.keyboard}
      data-composer={props.composer || undefined}
      data-minimized={store.minimized || undefined}
      onPointerDown={() => setStore("keyboard", false)}
      onKeyDown={() => setStore("keyboard", true)}
      onClick={foldFromHeader}
    >
      <DockPrompt
        kind="question"
        ref={(el) => (refs.root = el)}
        onKeyDown={nav}
        header={
          <>
            <div data-slot="question-header-top">
              <Show when={!props.composer}>
                <div data-slot="question-header-title">
                  <bdi>{summary()}</bdi>
                </div>
              </Show>
              <div data-slot="question-header-actions">
                <div data-slot="question-fold-swap">
                  <Show when={props.composer && !store.minimized}>
                    <button
                      ref={(el) => (refs.foldRef = el)}
                      type="button"
                      data-slot="question-fold-toggle"
                      disabled={sending()}
                      onClick={minimize}
                      aria-expanded="true"
                      aria-label={language.t("session.question.minimize")}
                    >
                      <Icon name="chevron-down" size="normal" />
                    </button>
                  </Show>
                  <Show when={total() > 1}>
                    <div data-slot="question-progress">
                      <For each={questions()}>
                        {(_, i) => (
                          <button
                            type="button"
                            data-slot="question-progress-segment"
                            data-active={i() === form.tab()}
                            data-answered={form.answered(i())}
                            disabled={sending()}
                            onClick={() => jump(i())}
                            aria-label={language.t("session.question.number", { number: i() + 1 })}
                            aria-current={i() === form.tab() ? "step" : undefined}
                          >
                            <span data-slot="question-progress-bar" aria-hidden="true" />
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
                <div class="flex items-center">
                  <Show when={!props.composer}>
                    <IconButton
                      icon={<Icon name="chevron-down" size="normal" />}
                      variant="ghost"
                      size="large"
                      disabled={sending()}
                      style={{ transform: `rotate(${hidden() * 180}deg)` }}
                      onClick={store.minimized ? restore : minimize}
                      aria-label={language.t(
                        store.minimized ? "session.question.restore" : "session.question.minimize",
                      )}
                    />
                  </Show>
                  {/* Folded, a visible button unfolds the question, beside × rather than over the dashes, which still switch
                      questions. */}
                  <Show when={props.composer && store.minimized}>
                    <Tooltip placement="top" value={language.t("session.question.restore")}>
                      <IconButton
                        ref={(el) => (refs.foldRef = el)}
                        icon={<Icon name="chevron-down" size="normal" />}
                        variant="ghost"
                        size="large"
                        disabled={sending()}
                        style={{ transform: "rotate(180deg)" }}
                        onClick={restore}
                        aria-expanded="false"
                        aria-label={language.t("session.question.restore")}
                      />
                    </Tooltip>
                  </Show>
                  <Show when={props.composer}>
                    <Tooltip placement="top" value={language.t("ui.common.dismiss")}>
                      <IconButton
                        ref={(el) => (refs.dismissRef = el)}
                        icon={<Icon name="close" size="normal" />}
                        variant="ghost"
                        size="large"
                        disabled={sending()}
                        onClick={reject}
                        aria-label={language.t("ui.common.dismiss")}
                        aria-keyshortcuts="Escape"
                      />
                    </Tooltip>
                  </Show>
                </div>
              </div>
            </div>
            <div
              data-slot="question-details"
              data-scrollable={!store.minimized || undefined}
              ref={(el) => (refs.detailsRef = el)}
            >
              <div
                data-slot="question-text"
                id={props.composer ? questionID : undefined}
                style={{
                  display: store.minimized ? "-webkit-box" : undefined,
                  "-webkit-line-clamp": store.minimized ? (props.composer ? "2" : "3") : undefined,
                  "-webkit-box-orient": store.minimized ? "vertical" : undefined,
                  overflow: store.minimized ? "hidden" : undefined,
                }}
              >
                <Show
                  when={props.composer}
                  fallback={
                    <bdi>
                      <LinkedText text={question()?.question ?? ""} />
                    </bdi>
                  }
                >
                  <Markdown text={question()?.question ?? ""} />
                </Show>
              </div>
              <Show when={problem()}>
                {(item) => (
                  <div data-slot="question-problem" role="status">
                    {problemText(item())}
                  </div>
                )}
              </Show>
              <Show when={!props.composer && !store.minimized}>
                <div data-slot="question-hint">
                  {language.t(multi() ? "ui.question.classic.multiHint" : "ui.question.singleHint")}
                </div>
              </Show>
            </div>
          </>
        }
        footer={
          <>
            <Show when={props.composer && allowCustom() && options().length > 0}>
              <button
                type="button"
                data-slot="question-custom-mark"
                data-shown={store.editing || !!input().trim() || undefined}
                role={multi() ? "checkbox" : "radio"}
                aria-checked={customChosen()}
                aria-label={answerLabel()}
                disabled={sending() || !input().trim()}
                // A click leaves focus where it was, so it never pulls it out of the field or the list. Tab reaches it.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (multi() && customChosen()) return form.deselectCustom()
                  form.selectCustom()
                }}
                onKeyDown={(event) => {
                  if (event.ctrlKey || event.metaKey || questionEnter(event, submitKey()) !== "submit") return
                  event.preventDefault()

                  if (!event.repeat) next()
                }}
              >
                <Mark multi={multi()} picked={customChosen()} />
              </button>
            </Show>
            <Show when={props.composer && allowCustom()}>{customField()}</Show>
            <Show when={!props.composer}>
              <Button variant="ghost" size="large" disabled={sending()} onClick={reject} aria-keyshortcuts="Escape">
                {language.t("ui.common.dismiss")}
              </Button>
            </Show>
            <div data-slot="question-footer-actions">
              <Show when={form.tab() > 0 && !props.composer}>
                <Tooltip
                  placement="top"
                  value={
                    <>
                      {language.t("ui.common.back")}
                      <span style={{ opacity: 0.6 }}>{backShortcut()}</span>
                    </>
                  }
                >
                  <Button
                    variant="neutral"
                    size="large"
                    disabled={sending()}
                    onClick={back}
                    aria-keyshortcuts={IS_MAC ? "Meta+[" : "Alt+ArrowLeft"}
                  >
                    {language.t("ui.common.back")}
                  </Button>
                </Tooltip>
              </Show>
              <Tooltip
                placement="top"
                value={
                  <>
                    {advanceLabel()}
                    <span style={{ opacity: 0.6 }}>{shortcuts().label}</span>
                  </>
                }
              >
                <Button
                  variant={last() ? (props.composer ? "submit" : "contrast") : "neutral"}
                  size={props.composer ? "normal" : "large"}
                  disabled={sending()}
                  onClick={next}
                  aria-label={advanceLabel()}
                  aria-keyshortcuts={shortcuts().aria}
                >
                  <span data-slot="question-advance-labels" aria-hidden="true">
                    <span data-slot="question-advance-label" data-active={!last()}>
                      {language.t("ui.common.next")}
                    </span>
                    <span data-slot="question-advance-label" data-active={last()}>
                      {lastLabel()}
                    </span>
                  </span>
                </Button>
              </Tooltip>
            </div>
          </>
        }
      >
        <div
          ref={(el) => (refs.optionsRef = el)}
          id={props.composer && options().length > 0 ? listID : undefined}
          data-slot="question-options"
          data-browsing={activeOption() !== undefined || undefined}
          data-scrollable
          role={props.composer ? (options().length > 0 ? "listbox" : undefined) : multi() ? "group" : "radiogroup"}
          aria-multiselectable={props.composer && multi() ? true : undefined}
          aria-label={!props.composer || options().length > 0 ? question()?.question : undefined}
          aria-activedescendant={props.composer ? activeDescendant() : undefined}
          tabindex={props.composer && options().length > 0 ? 0 : undefined}
          onKeyDown={(event) => {
            if (props.composer) listKeys(event)
          }}
          onFocus={(event) => {
            if (props.composer && event.target === event.currentTarget && activeOption() === undefined)
              highlight(restingOption())
          }}
          onFocusOut={(event) => {
            const next = event.relatedTarget

            if (props.composer && !(next instanceof Node && event.currentTarget.contains(next)))
              setActiveOption(undefined)
          }}
          inert={store.minimized}
          aria-hidden={store.minimized || optionsOff() ? "true" : undefined}
          classList={{ "pointer-events-none": hidden() > 0.1 }}
          onPointerMove={(event) => {
            if (!props.composer || (!event.movementX && !event.movementY)) return

            // The highlight follows the pointer, as in the model picker, but not while the answer field has focus: the
            // submit key there sends the typed answer, not the answer under the pointer.
            if (answerFieldFocused()) return
            const row = event.target instanceof Element ? event.target.closest('[data-slot="question-option"]') : null
            const index = row instanceof HTMLDivElement ? refs.optsRef.indexOf(row) : -1

            if (index >= 0 && index !== activeOption()) setActiveOption(index)
          }}
          style={{
            "max-height": hidden() > 0 ? `${Math.max(0, store.optionsHeight * (1 - hidden()))}px` : undefined,
            opacity: `${Math.max(0, Math.min(1, 1 - hidden()))}`,
            visibility: optionsOff() && store.minimized ? "hidden" : "visible",
          }}
        >
          <For each={options()}>
            {(opt, i) => (
              <Option
                id={props.composer ? optionID(i()) : undefined}
                active={activeOption() === i()}
                multi={multi()}
                picked={picked(opt.value)}
                label={opt.label}
                description={opt.description}
                number={i() + 1}
                disabled={sending()}
                submit={submitKey()}
                ref={(el) => (refs.optsRef[i()] = el)}
                onFocus={() => setStore("focus", i())}
                onClick={() => (props.composer && !multi() ? commit(i()) : selectOption(i()))}
                onCommit={() => commit(i())}
              />
            )}
          </For>

          <Show when={!props.composer}>
            <div
              data-slot="question-option"
              data-custom="true"
              data-picked={on()}
              data-editing={store.editing}
              data-disabled={sending()}
              onClick={(event) => {
                if (event.target !== event.currentTarget || sending()) return
                setStore("focus", options().length)
                form.selectCustom()
                setStore("editing", true)
                refs.customInput?.focus()
              }}
            >
              <button
                type="button"
                ref={(el) => (refs.customRef = el)}
                data-slot="question-custom-toggle"
                role={multi() ? "checkbox" : "radio"}
                aria-checked={on()}
                aria-label={customLabel()}
                aria-keyshortcuts={count() <= 9 ? String(count()) : undefined}
                disabled={sending()}
                onFocus={() => setStore("focus", options().length)}
                onClick={customToggle}
                onKeyDown={(event) => {
                  if (event.ctrlKey || event.metaKey || questionEnter(event, submitKey()) !== "submit") return
                  event.preventDefault()

                  if (!event.repeat) commitCustomToggle()
                }}
              >
                <Mark multi={multi()} picked={on()} />
              </button>
              {customField()}
              <Show when={count() <= 9}>
                <Keybind
                  keys={[String(count())]}
                  variant={on() ? "outline" : "neutral"}
                  data-slot="question-option-shortcut"
                  aria-hidden="true"
                />
              </Show>
            </div>
          </Show>
        </div>
      </DockPrompt>
    </div>
  )
}

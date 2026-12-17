import { createEffect, createMemo, createSignal, createUniqueId, onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import { createMediaQuery } from "@solid-primitives/media"
import { usePlatform } from "@/runtime/platform/platform"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { Button } from "@mdevs/mai-ui/button"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { useMarkdown } from "@mdevs/mai-session-ui/context/markdown"
import { isAttachment, promptLength } from "../prompt-parts"
import {
  activeSuggestionOptionID,
  editorMatchesPrompt,
  getCursorPosition,
  isEditorDomBlank,
  isPromptInlineBlank,
} from "./dom"
import {
  INITIAL_EDITOR_SYNC_STATE,
  INPUT_PARSED,
  INPUT_PARSED_BLANK,
  storeChanged,
  transitionEditorSync,
} from "./machine"
import { composerHistoryPreviewHeight, composerPopoverActiveID, isComposerPopoverOpen } from "../suggestions/machine"
import "../attachments/attachments.css"
import "./editor.css"
import "@/shell/palette-menu.css"

import { mentionParts, renderComposerEditor, parseComposerEditor } from "./editor-dom"
import { ComposerAttachments, ComposerEditorAddMenu } from "./editor-attachments"
import {
  ComposerEditorConfiguredSelect,
  ComposerEditorPopover,
  ComposerEditorAlternateDelivery,
  ComposerEditorSubmitButton,
  ComposerEditorTouchBar,
  type ComposerSecretItem,
  type ComposerEditorProps,
} from "./editor-controls"

export type { ComposerSecretItem, ComposerEditorProps }

export function ComposerEditor(props: ComposerEditorProps) {
  const i18n = useI18n()
  const markdown = useMarkdown()
  const platform = usePlatform()
  const state = props.controller.state
  const view = props.controller.view
  const suggestionsID = createUniqueId()

  // Command and mention suggestions keep focus in the editor, which points at the active row; history has its own input.
  const suggestionsOpen = () =>
    !view.draftOnly && isComposerPopoverOpen(state) && state.popover.type !== "history" && !search()

  let root: HTMLDivElement | undefined
  let composer: HTMLFormElement | undefined
  let content: HTMLDivElement | undefined
  let editor: HTMLDivElement | undefined
  let viewport: HTMLDivElement | undefined
  let controlsViewport!: HTMLDivElement
  let controlsContent!: HTMLDivElement
  const [overflow, setOverflow] = createStore({ start: false, end: false })
  // A history preview holds the composer at the height it had when the list opened.
  const historyHeight = createMemo(() => composerHistoryPreviewHeight(state))
  // Phones and tablets in the web app, whatever their width. Electron desktop never uses the touch dock: on Windows,
  // Chromium reports (hover: none) and (pointer: coarse) over remote desktop and on touch-capable 2-in-1s or pen
  // displays even when a physical keyboard and mouse are connected.
  const touch = platform.platform === "desktop" ? () => false : createMediaQuery("(hover: none) and (pointer: coarse)")
  // The shell's slot at the bottom of the screen; without one (a page), the touch bar stays under the composer.
  const [dock, setDock] = createSignal<HTMLElement>()
  // The touch bar shows while the user is composing and hides when focus leaves the composer, so reading a reply with
  // the keyboard down gets the screen back. Stop stays reachable either way, since the bar is the only place a touch
  // device can stop a run.
  const touchBar = () => touch() && (props.controller.composing() || view.submit.stopping())

  onMount(() => {
    const leave = (event: FocusEvent) => {
      const target = event.relatedTarget

      if (target instanceof Node && (root?.contains(target) || dock()?.contains(target))) return
      props.controller.setComposing(false)
    }

    document.addEventListener("focusout", leave)
    onCleanup(() => document.removeEventListener("focusout", leave))
  })

  onMount(() => setDock(document.querySelector<HTMLElement>('[data-slot="composer-touch-bar-mount"]') ?? undefined))

  createEffect(() => {
    const preview = historyHeight() !== undefined

    if (preview) props.controller.parts()

    // Show the beginning of each prompt; attachments remain accessible above it in the same viewport.
    const frame = requestAnimationFrame(() => {
      if (preview && content && editor)
        content.scrollTop += editor.getBoundingClientRect().top - content.getBoundingClientRect().top

      updateScroll()
    })

    onCleanup(() => cancelAnimationFrame(frame))
  })

  const updateOverflow = () => {
    const offset = Math.abs(controlsViewport.scrollLeft)
    setOverflow({
      start: offset > 1,
      end: controlsViewport.scrollWidth - controlsViewport.clientWidth - offset > 1,
    })
  }

  // The bottom fade shrinks with the remaining scroll so the last line ends clear of it.
  const [fadeBottom, setFadeBottom] = createSignal(0)

  const updateScroll = () => {
    const scroller = historyHeight() !== undefined ? content : viewport

    if (!scroller) return
    setFadeBottom(Math.min(16, Math.max(0, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)))
  }

  onMount(() => {
    const observer = new ResizeObserver(updateOverflow)
    observer.observe(controlsViewport)
    observer.observe(controlsContent)
    updateOverflow()
    // Typing and width changes both resize the editor, so it is the only element that needs watching.
    const scrollObserver = new ResizeObserver(updateScroll)

    if (editor) scrollObserver.observe(editor)
    onCleanup(() => {
      observer.disconnect()
      scrollObserver.disconnect()
    })
  })
  let sync = INITIAL_EDITOR_SYNC_STATE
  let firstFocus = true
  // A press puts the caret where it lands, and focus follows in the same task.
  let pressed = false
  let pressTimer: ReturnType<typeof setTimeout> | undefined

  onCleanup(() => clearTimeout(pressTimer))

  const updateCursor = () => {
    const cursor = editor && getCursorPosition(editor)

    if (cursor !== undefined) props.controller.onCursor(cursor)
  }

  const mode = createMemo(() => props.controller.mode())

  const activeAttachmentID = createMemo(() => {
    if (state.popover.type !== "context") return undefined
    const id = composerPopoverActiveID(state)

    if (!id?.startsWith("attachment:")) return undefined

    return id.slice("attachment:".length)
  })

  const buttons = createMemo(() => ({
    opacity: mode() === "normal" ? 1 : 0,
    "pointer-events": mode() === "normal" ? ("auto" as const) : ("none" as const),
    transition: "opacity 200ms ease",
  }))

  createEffect(() => {
    const parts = props.controller.parts()

    if (!editor) return
    // The DOM already shows the user's own input and any update that leaves the text alone (an attachment), so
    // neither rewrites it, which would move the caret and drop native undo. Each check reads every part, so an
    // in-place store update runs this again.
    const matches = editorMatchesPrompt(editor, parts)
    const blank = !matches && isPromptInlineBlank(parts) && isEditorDomBlank(editor)
    const step = transitionEditorSync(sync, storeChanged(matches, blank))
    sync = step.state

    if (step.render) renderComposerEditor(editor, parts)
  })

  // Kept out of JSX: an inline ternary prop compiles to a memo created on every read, and the popover reads
  // search from a ResizeObserver callback, where that memo has no owner and is never disposed.
  const search = () => {
    if (state.popover.type !== "history" && state.popover.type !== "command-menu") return

    return {
      value: state.popover.query,
      label: i18n.t(state.popover.type === "history" ? "ui.promptInput.history" : "ui.promptInput.commands"),
      placeholder: state.popover.type === "history" ? i18n.t("ui.promptInput.history.search") : "/",
      onValueChange: props.controller.setQuery,
      onKeyDown: props.controller.onKeyDown,
    }
  }

  return (
    <div
      ref={root}
      class={`relative size-full flex flex-col gap-0 ${props.class ?? ""}`}
      onKeyDown={() => props.controller.setComposing(true)}
    >
      <input
        ref={props.controller.setFileInput}
        type="file"
        multiple
        class="hidden"
        onChange={(event) => {
          const list = event.currentTarget.files

          if (list) props.controller.addAttachments(Array.from(list))
          event.currentTarget.value = ""
        }}
      />
      <Show when={!view.draftOnly && isComposerPopoverOpen(state)}>
        <ComposerEditorPopover
          id={suggestionsID}
          emptyLabel={i18n.t("ui.promptInput.noMatchingItems")}
          label={i18n.t(state.popover.type === "context" ? "ui.promptInput.context" : "ui.promptInput.commands")}
          items={props.controller.suggestions()}
          boundary={props.suggestionBoundary}
          activeID={composerPopoverActiveID(state)}
          search={search()}
          history={state.popover.type === "history" ? mode() : undefined}
          // Clicking into the draft keeps the previewed entry to edit; anywhere else cancels back to the draft.
          onClose={(target) =>
            props.controller.dispatch({ type: editor?.contains(target) ? "popover.close" : "popover.dismiss" })
          }
          preview={props.controller.previewAttachment}
          onActiveChange={(item) => props.controller.dispatch({ type: "popover.active", id: item.id })}
          onSelect={(item) => props.controller.dispatch({ type: "popover.select", item })}
        />
      </Show>
      <form
        ref={composer}
        data-component="composer"
        data-dock-border-underlay={props.borderUnderlay ? "true" : undefined}
        class="group/composer relative w-full overflow-clip rounded-xl bg-v2-background-bg-base"
        style={{ height: historyHeight() === undefined ? undefined : `${historyHeight()}px` }}
        classList={{
          "shadow-[var(--v2-elevation-raised)]": !props.borderUnderlay,
          "flex flex-col": historyHeight() !== undefined,
        }}
        onSubmit={(event) => {
          event.preventDefault()

          if (!props.disabled) props.controller.submit()
        }}
        onDragEnter={props.controller.onDragEnter}
        onDragOver={props.controller.onDragOver}
        onDrop={props.controller.onDrop}
      >
        <div
          ref={content}
          data-slot="composer-content"
          data-history-preview={historyHeight() !== undefined ? "" : undefined}
          class="min-h-0"
          classList={{ "flex-1 overflow-y-auto no-scrollbar": historyHeight() !== undefined }}
          style={{ "--composer-fade-bottom": `${fadeBottom()}px` }}
          onScroll={updateScroll}
        >
          <Show when={mode() === "normal"}>
            <Show when={props.secretEditor}>
              <div class="px-2 pt-2">{props.secretEditor}</div>
            </Show>
            <ComposerAttachments
              attachments={props.controller.attachments()}
              uploads={props.controller.uploads()}
              comments={props.controller.comments()}
              files={props.controller.files()}
              activeAttachmentID={activeAttachmentID()}
              secrets={props.secrets}
              activeCommentID={state.activeContextID}
              removeLabel={i18n.t("ui.promptInput.removeAttachment")}
              onAttachmentClick={props.controller.openAttachment}
              onAttachmentMention={props.controller.mentionAttachment}
              preview={props.controller.previewAttachment}
              onAttachmentRemove={(attachment) => props.controller.removeAttachment(attachment.id)}
              onUploadCancel={(upload) => props.controller.cancelUpload(upload.id)}
              onCommentClick={(comment) => props.controller.toggleContext(comment.key)}
              onCommentRemove={(comment) => props.controller.removeContext(comment.key)}
              onFileRemove={(file) => props.controller.removeContext(file.key)}
              onSecretClick={props.onSecretClick}
              onSecretRemove={props.onSecretRemove}
              quoteComment={props.controller.quoteComment}
              onQuoteFocus={props.controller.focusQuotePrompt}
              onQuoteComment={(quote, comment) => props.controller.commentQuote(quote.key, comment)}
              quoteSubmit={view.submit.quote}
              searchPaths={props.controller.searchPaths}
            />
          </Show>

          <div
            data-component="composer-scroll"
            data-scrollable
            class="relative overflow-y-auto"
            classList={{ "max-h-[180px]": historyHeight() === undefined }}
            onScroll={updateScroll}
            ref={viewport}
          >
            <div
              ref={(element) => {
                editor = element
                props.controller.setEditor(element)
              }}
              data-component="composer-editor"
              role="textbox"
              aria-multiline="true"
              aria-label={i18n.t("ui.promptInput.label")}
              aria-controls={state.popover.type === "history" || suggestionsOpen() ? suggestionsID : undefined}
              aria-autocomplete={suggestionsOpen() ? "list" : undefined}
              aria-activedescendant={
                suggestionsOpen()
                  ? activeSuggestionOptionID(
                      suggestionsID,
                      props.controller.suggestions(),
                      composerPopoverActiveID(state),
                    )
                  : undefined
              }
              dir={mode() === "normal" ? "auto" : "ltr"}
              contenteditable={!props.disabled && !props.readOnly}
              autocapitalize={mode() === "normal" ? "sentences" : "off"}
              autocorrect={mode() === "normal" ? "on" : "off"}
              enterkeyhint={touch() ? "enter" : undefined}
              spellcheck={mode() === "normal"}
              // @ts-expect-error
              autocomplete="off"
              class="relative z-10 block w-full whitespace-pre-wrap bg-transparent ps-4 pe-[var(--composer-scroll-end)] pt-4 pb-2 text-[13px] font-[440] leading-5 text-v2-text-text-base focus:outline-none [&_[data-mention=file]]:text-syntax-property [&_[data-mention=attachment]]:text-syntax-property [&_[data-mention=agent]]:text-syntax-type [&_[data-mention=reference]]:text-v2-text-text-muted"
              classList={{ "font-mono! tracking-[-0.04px]": mode() === "shell", "opacity-50": props.disabled }}
              style={{
                "unicode-bidi": mode() === "normal" ? "plaintext" : undefined,
                "text-align": "start",
              }}
              onContextMenu={(event) => {
                const target = event.target instanceof Element ? event.target : undefined
                const mention = target?.closest<HTMLElement>('[data-mention="session"]')
                const part = mention ? mentionParts.get(mention) : undefined
                const menu = markdown?.sessionMenu

                if (part?.type !== "session" || !menu) return
                event.preventDefault()
                menu({ sessionID: part.id, x: event.clientX, y: event.clientY })
              }}
              onInput={(event) => {
                const prompt = parseComposerEditor(event.currentTarget)
                const cursor = getCursorPosition(event.currentTarget) ?? promptLength(prompt)
                const parts = props.controller.parts()
                sync = transitionEditorSync(
                  sync,
                  event.currentTarget.firstChild && isPromptInlineBlank(prompt) ? INPUT_PARSED_BLANK : INPUT_PARSED,
                ).state
                // Every keystroke runs this, so a plain text draft skips the copies a mixed one needs.
                props.controller.onInput(
                  prompt.length === 1 ? prompt[0]!.content : prompt.map((part) => part.content).join(""),
                  parts.some(isAttachment) ? [...prompt, ...parts.filter(isAttachment)] : prompt,
                  cursor,
                )
              }}
              onKeyDown={(event) => {
                // A touch keyboard's Return only ever adds a line, even over suggestions; the touch bar sends. iOS
                // also reports Shift on Return whenever autocapitalization arms it, which used to flip Return
                // between sending and a newline. Only a hardware keyboard (an iPad's) has Cmd or Ctrl, and
                // Cmd+Return sends there.
                if (touch() && event.key === "Enter" && !event.metaKey && !event.ctrlKey) return

                // Capture the opening footprint before the controller applies its first history preview.
                const height =
                  !isComposerPopoverOpen(state) && event.shiftKey && event.key === "ArrowUp"
                    ? composer?.getBoundingClientRect().height
                    : undefined

                if (!view.draftOnly && props.controller.onKeyDown(event, height)) return

                const mod = event.metaKey || event.ctrlKey

                if (mod && event.key === "ArrowUp" && !event.shiftKey && !event.altKey) {
                  if (view.submit.queue?.editFirst()) event.preventDefault()

                  return
                }

                // Safari delivers the Enter that confirms an IME candidate after compositionend, so only its
                // keyCode 229 shows it belongs to the composition.
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                  event.preventDefault()

                  if (event.repeat) return
                  // On touch, Cmd+Return is the touch bar's primary action, since plain Return cannot send.
                  props.controller.submit(
                    !touch() && event.altKey && !mod
                      ? { first: true }
                      : mod && !touch()
                        ? { alternate: true }
                        : undefined,
                  )
                }
              }}
              // The editor holds one flat run of text, mentions and <br>s. A touch keyboard's Return arrives as a
              // paragraph, which would wrap the next line in a <div> the parser joins without a newline; replace it
              // with the line break Shift+Enter inserts. Only beforeinput is cancelled, so iOS still applies its
              // autocorrection and capitalization around the Return.
              onBeforeInput={(event) => {
                if (event.inputType !== "insertParagraph") return
                event.preventDefault()
                document.execCommand("insertLineBreak")
              }}
              onKeyUp={updateCursor}
              onPointerUp={updateCursor}
              onPaste={(event) => {
                props.controller.onPaste(event)
                // Programmatic multiline insertion does not reliably reveal the caret.
                requestAnimationFrame(() => {
                  const selection = window.getSelection()

                  if (!editor || !viewport || !selection?.isCollapsed || !selection.rangeCount) return

                  if (!editor.contains(selection.anchorNode)) return
                  const caret = selection.getRangeAt(0).getBoundingClientRect()

                  if (!caret.height) return
                  const bounds = viewport.getBoundingClientRect()

                  // Matches the viewport's 16px scroll-padding, which keeps the caret clear of the fades.
                  if (caret.bottom > bounds.bottom - 16) viewport.scrollTop += caret.bottom - bounds.bottom + 16

                  if (caret.top < bounds.top + 16) viewport.scrollTop += caret.top - bounds.top - 16
                })
              }}
              // On click rather than press: the bar raises the composer, and a tap's compatibility mouse events would land
              // on whatever moved under the finger.
              onClick={() => props.controller.setComposing(true)}
              onPointerDown={() => {
                pressed = true
                clearTimeout(pressTimer)
                pressTimer = setTimeout(() => (pressed = false))
              }}
              onFocus={() => {
                // A request dock can replace the editor. Focus on the new editor that no press caused must keep the
                // draft's caret.
                if (firstFocus && !pressed) props.controller.restoreCaret()
                firstFocus = false
                props.controller.dispatch({ type: "focus.editor" })
              }}
            />
            <Show when={!props.controller.value()}>
              <div
                dir={mode() === "normal" ? "auto" : "ltr"}
                class="pointer-events-none absolute inset-x-0 top-0 ps-4 pe-[var(--composer-scroll-end)] pt-4 text-[13px] font-[440] leading-5 text-v2-text-text-faint"
                classList={{ "font-mono! tracking-[-0.04px]": mode() === "shell" }}
                style={{ "unicode-bidi": mode() === "normal" ? "plaintext" : undefined, "text-align": "start" }}
              >
                {view.placeholder?.() ??
                  (mode() === "shell"
                    ? i18n.t("ui.promptInput.placeholder.shell")
                    : i18n.t("ui.promptInput.placeholder.normal", { slash: "/", at: "@" }))}
              </div>
            </Show>
          </div>
        </div>

        <div class="flex h-11 shrink-0 items-center px-2" classList={{ hidden: touch() && mode() === "shell" }}>
          <Show when={!touch()}>
            <div
              class="flex shrink-0 items-center"
              aria-hidden={mode() === "shell"}
              inert={mode() === "shell" ? true : undefined}
              style={buttons()}
            >
              <ComposerEditorAddMenu
                disabled={view.draftOnly || mode() === "shell"}
                title={i18n.t("ui.promptInput.add")}
                keybind={props.attachKeybind ?? ["Mod", "U"]}
                attachLabel={i18n.t("ui.promptInput.attachments")}
                attachShortcut={props.attachShortcut ?? "Mod+U"}
                secretLabel={props.secretLabel}
                commandsLabel={i18n.t("ui.promptInput.commands")}
                contextLabel={i18n.t("ui.promptInput.context")}
                shellLabel={i18n.t("ui.promptInput.shell")}
                showShell={view.shellEnabled?.() !== false}
                onAttach={props.controller.attach}
                onAddSecret={props.onAddSecret}
                onCommands={props.controller.openCommands}
                onContext={props.controller.openContext}
                onShell={props.controller.openShell}
              />
            </div>
          </Show>
          <div
            ref={controlsViewport}
            data-slot="composer-controls"
            data-overflow-start={overflow.start}
            data-overflow-end={overflow.end}
            class="h-full min-w-0 flex-1 overflow-x-auto overscroll-x-contain no-scrollbar"
            classList={{ "ms-1 me-3": !touch() }}
            onScroll={updateOverflow}
            // Chromium leaves a partly visible control where it is when it takes focus, cut off by the edge.
            onFocusIn={() => document.activeElement?.scrollIntoView({ block: "nearest", inline: "nearest" })}
            aria-hidden={mode() === "shell"}
            inert={mode() === "shell" ? true : undefined}
            style={buttons()}
          >
            <div ref={controlsContent} class="flex h-full w-max min-w-full items-center gap-0.5">
              <Show when={view.agent} keyed>
                {(control) => (
                  <ComposerEditorConfiguredSelect
                    fitMenuToOptions
                    title={i18n.t("ui.promptInput.chooseAgent")}
                    keybind={["Mod", "."]}
                    control={control}
                  />
                )}
              </Show>
              <Show when={props.modelControlsVisible ?? true}>
                {props.modelControl}
                <Show when={!props.modelControlTunes && view.variant} keyed>
                  {(control) => (
                    <Show when={control.options().length > 1}>
                      <ComposerEditorConfiguredSelect
                        title={i18n.t("ui.promptInput.chooseVariant")}
                        keybind={["Shift", "Mod", "D"]}
                        control={control}
                        class={control.current() === "default" ? "composer-variant-default" : undefined}
                      />
                    </Show>
                  )}
                </Show>
                <Show when={!props.modelControlTunes && view.speed} keyed>
                  {(control) => (
                    // Hidden at the standard speed, so it adds nothing to the composer until a speed is chosen with
                    // the speed command.
                    <Show when={control.options().length > 1 && control.current() !== "standard"}>
                      <ComposerEditorConfiguredSelect title={i18n.t("ui.promptInput.chooseSpeed")} control={control} />
                    </Show>
                  )}
                </Show>
              </Show>
            </div>
          </div>
          <Show when={!touch()}>
            <div data-slot="composer-actions" class="flex shrink-0 items-center">
              <Show when={mode() === "normal"}>
                <ComposerEditorAlternateDelivery
                  controller={props.controller}
                  keybind={props.alternateKeybind ?? ["Mod", "Enter"]}
                  firstKeybind={props.queueFirstKeybind ?? ["Alt", "Enter"]}
                  firstLabel={props.queueFirstLabel}
                />
              </Show>
              <Show when={mode() === "shell"}>
                <Button
                  data-action="composer-exit-shell"
                  type="button"
                  variant="ghost-faint"
                  size="small"
                  class="me-3 gap-1.5 px-1.5"
                  onClick={() => {
                    // Before the mode change unmounts this button, so focus keeps its ring state.
                    props.controller.restoreFocus()
                    props.controller.dispatch({ type: "mode.normal" })
                  }}
                >
                  {i18n.t("ui.promptInput.exitShell")}
                  <span class="hidden sm:block">
                    <Keybind keys={props.exitShellKeybind ?? ["ESC"]} variant="neutral" />
                  </span>
                </Button>
              </Show>
              <ComposerEditorSubmitButton
                mode={mode()}
                stopping={view.submit.stopping()}
                busy={view.submit.busy?.() ?? false}
                disabled={!props.controller.canSubmit()}
                sendLabel={i18n.t("ui.promptInput.send")}
                stopLabel={i18n.t("ui.promptInput.stop")}
                onSubmit={() => props.controller.submit()}
                onStop={props.controller.stop}
              />
            </div>
          </Show>
        </div>
      </form>
      <Show when={touchBar()}>
        <Show when={dock()} fallback={<ComposerEditorTouchBar controller={props.controller} />}>
          {(mount) => (
            <Portal mount={mount()}>
              <ComposerEditorTouchBar controller={props.controller} docked />
            </Portal>
          )}
        </Show>
      </Show>
    </div>
  )
}

import { BoxRenderable, TextareaRenderable, MouseEvent, PasteEvent, decodePasteBytes } from "@opentui/core"
import { createSignal, Show, Switch, Match, For } from "solid-js"
import { EmptyBorder, SplitBorder } from "../../ui/border"
import { Spinner } from "../spinner"
import { produce } from "solid-js/store"
import { type PromptPartRef } from "../../prompt/history"
import { expandPastedTextPlaceholders, expandTrackedPastedText } from "../../prompt/part"
import { type AutocompleteOption, Autocomplete } from "./autocomplete"
import { MediaStrip } from "../media/strip"
import { Slot } from "../../plugin/render"
import { directoryRecentValue } from "../../prompt/directory-completion"
import { PromptMetadataRow } from "./metadata"

import { PromptInterruptStatus } from "./prompt-helpers"

export function PromptView(ctx: any) {
  const {
    props,
    ref,
    refs,
    store,
    setStore,
    disabled,
    muted,
    paneWidth,
    theme,
    syntax,
    cursorStyle,
    config,
    status,
    spinnerDef,
    borderHighlight,
    promptBg,
    highlight,
    maxHeight,
    placeholderText,
    isChat,
    local,
    promptDisplay,
    limit,
    agentLabel,
    agentMetaAlpha,
    modelMetaAlpha,
    variantMetaAlpha,
    editorFileLabelDisplay,
    editorContextLabelState,
    fileStyleId,
    agentStyleId,
    skillStyleId,
    setCursorVersion,
    setInputTarget,
    keymap,
    animationsEnabled,
    move,
    setLocationWidth,
    setPreviewWidth,
    setAuto,
    auto,
    footerInput,
    locationLabelDisplay,
    locationActions,
    draftMedia,
    media,
    visibleImageAttachments,
    imageAttachments,
    imagePreviewWidth,
    imagePreviewHeight,
    previewWidth,
    openImagePreview,
    enqueuePaste,
    pasteInputText,
    expandPastedText,
    syncExtmarksWithPromptParts,
    submit,
    renderer,
    data,
    directoryRecents,
    paths,
    richMedia,
  } = ctx

  return (
    <>
      <box ref={(r: BoxRenderable) => (refs.anchor = r)} visible={props.visible !== false} width="100%">
        <box
          width="100%"
          border={["left"]}
          borderColor={borderHighlight()}
          customBorderChars={{
            ...SplitBorder.customBorderChars,
            bottomLeft: "╹",
          }}
        >
          <box
            paddingLeft={paneWidth() < 44 ? 1 : 2}
            paddingRight={paneWidth() < 44 ? 1 : 2}
            paddingTop={1}
            flexShrink={0}
            backgroundColor={promptBg()}
            flexGrow={1}
            width="100%"
          >
            <Show when={richMedia() && config.prompt?.image_preview !== false && draftMedia().length > 0}>
              <box
                width="100%"
                flexShrink={0}
                paddingBottom={1}
                onSizeChange={function (this: BoxRenderable) {
                  setPreviewWidth(this.width)
                }}
              >
                <MediaStrip
                  items={draftMedia()}
                  width={previewWidth()}
                  height={imagePreviewHeight()}
                  onOpen={(index) => media.openViewer(draftMedia(), index)}
                />
              </box>
            </Show>
            <Show when={!richMedia() && config.prompt?.image_preview && visibleImageAttachments().length > 0}>
              <box
                width="100%"
                height={imagePreviewHeight() + 1}
                flexDirection="row"
                flexShrink={0}
                justifyContent="flex-start"
                gap={1}
                paddingBottom={1}
              >
                <For each={visibleImageAttachments()}>
                  {(file, index) => {
                    const [failed, setFailed] = createSignal(false)
                    return (
                      <box
                        width={imagePreviewWidth()}
                        height={imagePreviewHeight()}
                        flexBasis={imagePreviewWidth()}
                        flexShrink={1}
                        onMouseUp={(event: MouseEvent) => {
                          if (event.button !== 0) return
                          event.stopPropagation()
                          openImagePreview(index())
                        }}
                      >
                        <Show
                          when={!failed()}
                          fallback={
                            <box width="100%" height="100%" alignItems="center" justifyContent="center">
                              <text fg={theme.text.muted}>Aucun aperçu</text>
                            </box>
                          }
                        >
                          <image
                            id={`prompt-image-preview-${index()}`}
                            source={file.uri}
                            fit="cover"
                            protocol="auto"
                            width="100%"
                            height="100%"
                            onError={() => setFailed(true)}
                          />
                        </Show>
                      </box>
                    )
                  }}
                </For>
                <Show when={imageAttachments().length > visibleImageAttachments().length}>
                  <box
                    width={8}
                    height={imagePreviewHeight()}
                    flexBasis={8}
                    flexShrink={1}
                    alignItems="center"
                    justifyContent="center"
                    onMouseUp={(event: MouseEvent) => {
                      if (event.button !== 0) return
                      event.stopPropagation()
                      openImagePreview(visibleImageAttachments().length)
                    }}
                  >
                    <text fg={theme.text.muted} wrapMode="none" truncate>
                      +{imageAttachments().length - visibleImageAttachments().length} more
                    </text>
                  </box>
                </Show>
              </box>
            </Show>
            <textarea
              width="100%"
              placeholder={placeholderText()}
              placeholderColor={theme.text.muted}
              textColor={muted() ? theme.text.muted : theme.text.base}
              focusedTextColor={muted() ? theme.text.muted : theme.text.base}
              minHeight={1}
              maxHeight={maxHeight()}
              cursorStyle={cursorStyle()}
              onContentChange={() => {
                const value = refs.input.plainText
                setStore("prompt", "text", value)
                auto()?.onInput(value)
                syncExtmarksWithPromptParts()
                setCursorVersion((value: number) => value + 1)
              }}
              onCursorChange={() => setCursorVersion((value: number) => value + 1)}
              onKeyDown={(e: { preventDefault(): void }) => {
                if (disabled()) {
                  e.preventDefault()
                  return
                }
              }}
              onSubmit={() => {
                if (disabled()) return
                // IME: double-defer so the last composed character (e.g. Korean
                // hangul) is flushed to plainText before we read it for submission.
                setTimeout(() => setTimeout(() => submit(), 0), 0)
              }}
              onPaste={(event: PasteEvent) => {
                if (disabled()) {
                  event.preventDefault()
                  return
                }

                // Normalize line endings at the boundary
                // Windows ConPTY/Terminal often sends CR-only newlines in bracketed paste
                // Replace CRLF first, then any remaining CR
                const normalizedText = decodePasteBytes(event.bytes).replace(/\r\n/g, "\n").replace(/\r/g, "\n")

                // Windows Terminal <1.25 can surface image-only clipboard as an
                // empty bracketed paste. Windows Terminal 1.25+ does not.
                if (event.bytes.byteLength === 0) {
                  keymap.dispatch("prompt.paste")
                  return
                }

                // Once we cross an async boundary below, the terminal may perform its
                // default paste unless we suppress it first and handle insertion ourselves.
                event.preventDefault()

                void enqueuePaste((changed: () => boolean) => pasteInputText(normalizedText, changed))
              }}
              ref={(r: TextareaRenderable) => {
                refs.input = r
                Object.assign(r, {
                  getClipboardText: (text: string) => {
                    const range = r.getSelection()
                    // A selection spanning other renderables is not indexed relative to this textarea.
                    if (!range || text !== r.getSelectedText()) {
                      return expandPastedTextPlaceholders(text, store.prompt.pasted)
                    }
                    const parts = store.prompt.pasted.flatMap(
                      ({ source, text }: { source: { start: number; end: number }; text: string }) => {
                        if (source.start < range.start || source.end > range.end) return []
                        return [{ start: source.start - range.start, end: source.end - range.start, text }]
                      },
                    )
                    return expandTrackedPastedText(text, parts, renderer.widthMethod)
                  },
                })
                setInputTarget(r)
                if (refs.promptPartTypeId === 0) {
                  refs.promptPartTypeId = refs.input.extmarks.registerType("prompt-part")
                }
                props.ref?.(ref)
              }}
              onMouseDown={(r: MouseEvent) => {
                if (disabled()) {
                  r.preventDefault()
                  return
                }
                if (r.button !== 0) return
                r.target?.focus()
                const extmark = refs.input.extmarks
                  .getAtOffset(refs.input.cursorOffset)
                  .find((item: { id: number }) => store.extmarkToPart.get(item.id)?.type === "pasted")
                if (!extmark || !expandPastedText(extmark.id)) return
                r.preventDefault()
                r.stopPropagation()
              }}
              focusedBackgroundColor="transparent"
              cursorColor={disabled() ? theme.background.raised.base : theme.text.base}
              syntaxStyle={syntax()}
            />
            <box flexDirection="row" flexShrink={0} paddingTop={1} gap={1} justifyContent="space-between">
              <PromptMetadataRow
                mode={store.mode}
                agent={agentLabel()}
                auto={local.permission.mode === "autoaccept"}
                model={promptDisplay().modelLabel}
                provider={promptDisplay().providerLabel}
                variant={promptDisplay().variant}
                limit={limit()}
                muted={!!muted()}
                highlight={highlight()}
                agentAlpha={agentMetaAlpha()}
                modelAlpha={modelMetaAlpha()}
                variantAlpha={variantMetaAlpha()}
              />
            </box>
          </box>
        </box>
        <box
          height={1}
          border={["left"]}
          borderColor={borderHighlight()}
          customBorderChars={{
            ...EmptyBorder,
            vertical: promptBg().a !== 0 ? "╹" : " ",
          }}
        >
          <box
            height={1}
            border={["bottom"]}
            borderColor={promptBg()}
            customBorderChars={
              promptBg().a !== 0
                ? {
                    ...EmptyBorder,
                    horizontal: "▀",
                  }
                : {
                    ...EmptyBorder,
                    horizontal: " ",
                  }
            }
          />
        </box>
        <box width="100%" flexDirection="row" justifyContent="space-between" gap={2}>
          <Slot path="prompt.footer" input={footerInput()}>
            <Slot path="prompt.footer.status" input={footerInput()}>
              <box
                flexGrow={1}
                flexShrink={1}
                minWidth={0}
                onSizeChange={function (this: BoxRenderable) {
                  const width = this.width
                  queueMicrotask(() => setLocationWidth(width))
                }}
              >
                <Switch>
                  <Match when={status() === "running"}>
                    <box flexDirection="row" gap={1} flexGrow={1} justifyContent="flex-start">
                      <box marginLeft={1}>
                        <Show when={config.animations ?? true} fallback={<text fg={theme.text.muted}>[⋯]</text>}>
                          <spinner color={spinnerDef().color} frames={spinnerDef().frames} interval={40} />
                        </Show>
                      </box>
                      <PromptInterruptStatus
                        armed={store.interrupt > 0}
                        animations={animationsEnabled()}
                        text={theme.text.base}
                        subdued={theme.text.muted}
                        warning={theme.text.feedback.warning.base}
                        flash={theme.decrease(theme.text.feedback.warning.base, 2)}
                      />
                    </box>
                  </Match>
                  <Match when={move.progress()}>
                    {(progress) => (
                      <box paddingLeft={3} height={1} minHeight={0} flexShrink={1}>
                        <Spinner color={theme.hue.accent[500]}>
                          {progress()}
                          <span style={{ fg: theme.text.muted }}>{".".repeat(move.creatingDots())}</span>
                        </Spinner>
                      </box>
                    )}
                  </Match>
                  <Match when={move.pendingNew()}>
                    <box paddingLeft={3} height={1} minHeight={0} flexShrink={1}>
                      <text fg={theme.hue.accent[500]} wrapMode="none" truncate>
                        (nouvel arbre de travail)
                      </text>
                    </box>
                  </Match>
                  <Match when={true}>
                    <Show when={locationLabelDisplay()} fallback={<text />}>
                      {(location) => (
                        <text
                          id={props.compact ? undefined : "prompt.footer.location"}
                          fg={!isChat() && locationActions.hovered() ? theme.text.base : theme.text.muted}
                          wrapMode="none"
                          truncate
                          flexGrow={1}
                          flexShrink={1}
                          onMouseOver={isChat() ? undefined : locationActions.onMouseOver}
                          onMouseOut={isChat() ? undefined : locationActions.onMouseOut}
                          onMouseUp={isChat() ? undefined : locationActions.onMouseUp}
                        >
                          {location()}
                        </text>
                      )}
                    </Show>
                  </Match>
                </Switch>
              </box>
            </Slot>
            <Slot path="prompt.footer.file" input={footerInput()}>
              <Show when={editorContextLabelState() !== "none" ? editorFileLabelDisplay() : undefined}>
                {(file) => (
                  <text
                    wrapMode="none"
                    truncate
                    flexShrink={1}
                    fg={editorContextLabelState() === "pending" ? theme.hue.accent[500] : theme.text.muted}
                  >
                    {file()}
                  </text>
                )}
              </Show>
            </Slot>
          </Slot>
        </box>
      </box>
      <Autocomplete
        sessionID={props.sessionID}
        argumentAutocomplete={(command) => (command.id === "session.cd" ? "directory" : undefined)}
        directoryOptions={(query): AutocompleteOption[] => {
          if (query !== "") return []
          const projectID =
            (props.sessionID ? data.session.get(props.sessionID)?.projectID : undefined) ??
            data.location.info()?.project.id
          if (!projectID) return []
          return directoryRecents.list(projectID).map((item: { directory: string }) => {
            const value = directoryRecentValue(item.directory, paths.home)
            return {
              display: value,
              value,
              description: "recent",
              isDirectory: true,
              path: value,
              absolute: item.directory,
              destructive: {
                id: item.directory,
                confirm: "Press ctrl+d to confirm",
                run: () => directoryRecents.remove(projectID, item.directory),
              },
            }
          })
        }}
        ref={(r) => {
          setAuto(() => r)
        }}
        anchor={() => refs.anchor}
        input={() => refs.input}
        setPrompt={(cb) => {
          setStore("prompt", produce(cb))
        }}
        setExtmark={(part, extmarkId) => {
          setStore("extmarkToPart", (map: Map<number, PromptPartRef>) => {
            const newMap = new Map(map)
            newMap.set(extmarkId, part)
            return newMap
          })
        }}
        value={store.prompt.text}
        fileStyleId={fileStyleId}
        agentStyleId={agentStyleId}
        skillStyleId={skillStyleId}
        hasSkill={(id: string) => store.prompt.skills?.some((skill: { id: string }) => skill.id === id) ?? false}
        promptPartTypeId={() => refs.promptPartTypeId}
      />
    </>
  )
}

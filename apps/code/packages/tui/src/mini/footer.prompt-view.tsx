// Prompt composer and its state machine for direct interactive mode.
//
// createPromptState() wires keymap command layers, history navigation, and
// `@` autocomplete for files, subagents, and project references.
// It produces a PromptState that RunPromptBody renders as a slim single-line
// composer while the footer view renders any active menus below it.
/** @jsxImportSource @opentui/solid */
import { StyledText, type ColorInput, type KeyEvent, type PasteEvent, type TextareaRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import type { ClipboardService } from "../context/clipboard"
import { For, Show, createSignal, onCleanup, onMount, type Accessor } from "solid-js"
import { parseSlashHead } from "../prompt/parse"
import { FOOTER_MENU_ROWS, type RunFooterMenuItem } from "./footer.menu"
import type { RunFooterTheme } from "./theme"
import type {
  FooterQueuedPrompt,
  FooterState,
  RunAgent,
  RunCommand,
  RunPrompt,
  RunPromptPart,
  RunReference,
  RunTuiConfig,
} from "./types"
import { EmptyBorder } from "../ui/border"

export const AUTOCOMPLETE_ROWS = FOOTER_MENU_ROWS

export const TEXTAREA_MIN_ROWS = 1
export const TEXTAREA_MAX_ROWS = 6
export const PROMPT_MAX_ROWS = TEXTAREA_MAX_ROWS + AUTOCOMPLETE_ROWS

export function footerPromptLayout(
  height: number,
  lines = TEXTAREA_MIN_ROWS,
  options = 0,
  statusRows = 1,
  images = false,
) {
  const padding = height >= PROMPT_MAX_ROWS + 4 ? 1 : 0
  // Reserve status and, where possible, one transcript row.
  const available = Math.max(1, height - 1 - statusRows - padding * 2)
  const preview = images && options === 0 ? Math.min(4, available - Math.min(TEXTAREA_MAX_ROWS, Math.max(1, lines))) : 0
  const imageRows = preview >= 3 ? preview : 0
  const textarea = Math.max(1, Math.min(TEXTAREA_MAX_ROWS, available - imageRows - (options > 0 ? 1 : 0)))
  const rows = Math.min(textarea, Math.max(1, lines))
  const menu = options > 0 ? Math.max(1, Math.min(AUTOCOMPLETE_ROWS, options, available - rows)) : 0
  return { padding, textarea, menu, images: imageRows, rows: rows + menu + imageRows }
}

export type Mention = Extract<RunPromptPart, { type: "file" | "agent" | "skill" }>

export type Auto = RunFooterMenuItem & {
  kind: "mention"
  value: string
  part: Mention
  directory?: boolean
}

export type SlashOption = RunFooterMenuItem & {
  kind: "slash"
  name: string
  aliases?: readonly string[]
  action?: "editor" | "settings"
}

export type PromptOption = Auto | SlashOption

export type MenuMode = false | "mention" | "slash"

export type PromptInput = {
  directory: Accessor<string>
  findFiles: (query: string) => Promise<string[]>
  agents: Accessor<RunAgent[]>
  references: Accessor<RunReference[]>
  commands: Accessor<RunCommand[] | undefined>
  authenticated?: Accessor<boolean>
  state: Accessor<FooterState>
  view: Accessor<string>
  prompt: Accessor<boolean>
  width: Accessor<number>
  statusRows: Accessor<number>
  theme: Accessor<RunFooterTheme>
  mono: Accessor<boolean>
  imagePreview?: boolean
  clipboard?: Pick<ClipboardService, "read">
  history?: Accessor<RunPrompt[]>
  queuedPrompts: Accessor<FooterQueuedPrompt[]>
  onQueuedPromptSteer: (inboxID: string) => Promise<boolean>
  onSubmit: (input: RunPrompt) => boolean | Promise<boolean>
  onCycle: () => void
  onInterrupt: () => boolean
  onEditorOpen: (input: { value: string }) => Promise<string | undefined>
  onInputClear: () => void
  onExitRequest?: () => boolean
  onExit: () => void
  onSettings: () => void
  onRows: (rows: number) => void
  onStatus: (text: string) => void
}

export type PromptState = {
  placeholder: Accessor<StyledText | string>
  shell: Accessor<boolean>
  visible: Accessor<boolean>
  options: Accessor<PromptOption[]>
  selected: Accessor<number>
  offset: Accessor<number>
  rows: Accessor<number>
  images: Accessor<ReadonlyArray<{ uri: string }>>
  layout: Accessor<ReturnType<typeof footerPromptLayout>>
  requestExit: () => boolean
  onSubmit: () => void
  submitText: (text: string) => void
  openEditor: (input?: { value?: string }) => Promise<void>
  onKeyDown: (event: KeyEvent) => void
  onPaste: (event: PasteEvent) => Promise<void>
  onContentChange: () => void
  onSizeChange: () => void
  current: () => RunPrompt
  replacePrompt: (prompt: RunPrompt, cursor?: number) => void
  bind: (area?: TextareaRenderable) => void
}

export function emptyPrompt(shell: boolean): RunPrompt {
  return shell ? { text: "", parts: [], mode: "shell" } : { text: "", parts: [] }
}

export function parseSlashCommand(text: string, commands: RunCommand[] | undefined) {
  const head = parseSlashHead(text)
  if (!head || head.name.length === 0) {
    return { type: "none" as const }
  }

  if (!commands) {
    return { type: "pending" as const }
  }

  const item = commands.find((entry) => entry.name === head.name)
  if (!item) {
    return { type: "none" as const }
  }

  return {
    type: "command" as const,
    command: { name: head.name, arguments: head.arguments, ...(item.source ? { source: item.source } : {}) },
  }
}

export function selectedCommand(text: string, command: RunPrompt["command"]) {
  if (!command) {
    return
  }

  const head = parseSlashHead(text)
  if (!head || head.name !== command.name) {
    return
  }

  return {
    name: command.name,
    arguments: head.arguments,
    ...(command.source ? { source: command.source } : {}),
  }
}

export function RunPromptBody(props: {
  theme: () => RunFooterTheme
  background: () => ColorInput
  rail: () => ColorInput
  mono: boolean
  cursorStyle: RunTuiConfig["cursor"]
  placeholder: () => StyledText | string
  onSubmit: () => void
  onKeyDown: (event: KeyEvent) => void
  onPaste: (event: PasteEvent) => Promise<void>
  images: Accessor<ReadonlyArray<{ uri: string }>>
  layout: Accessor<ReturnType<typeof footerPromptLayout>>
  onContentChange: () => void
  onSizeChange: () => void
  bind: (area?: TextareaRenderable) => void
}) {
  const renderer = useRenderer()
  let area: TextareaRenderable | undefined
  let pasteTick: ReturnType<typeof setTimeout> | undefined

  const refreshPasteLayout = () => {
    if (pasteTick) {
      clearTimeout(pasteTick)
    }

    pasteTick = setTimeout(() => {
      pasteTick = undefined
      if (!area || area.isDestroyed) {
        return
      }

      // Paste can leave the textarea layout stale until the next edit.
      area.invalidateIntrinsicSize()
      renderer.requestRender()
      void renderer
        .idle()
        .then(() => {
          if (!area || area.isDestroyed) {
            return
          }

          props.onContentChange()
        })
        .catch(() => {})
    }, 0)
  }

  onMount(() => {
    props.bind(area)
  })

  onCleanup(() => {
    if (pasteTick) {
      clearTimeout(pasteTick)
    }
    props.bind(undefined)
  })

  return (
    <box width="100%" paddingTop={props.layout().padding} paddingBottom={props.layout().padding}>
      <box
        border={["left"]}
        borderColor={props.rail()}
        customBorderChars={{ ...EmptyBorder, vertical: props.mono ? "|" : "┃" }}
        paddingLeft={1}
        paddingRight={2}
        onSizeChange={props.onSizeChange}
      >
        <Show when={props.layout().images > 0}>
          <box width="100%" height={props.layout().images} flexDirection="row" gap={1}>
            <For
              each={props
                .images()
                .slice(0, 3)
                .map((image) => image.uri)}
            >
              {(image, index) => {
                const [failed, setFailed] = createSignal(false)
                return (
                  <box width={props.layout().images * 2} height="100%" flexShrink={1}>
                    <Show when={!failed()} fallback={<text fg={props.theme().muted}>Aucun aperçu</text>}>
                      <image
                        id={`mini-prompt-image-${index()}`}
                        source={image}
                        fit="fit"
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
            <Show when={props.images().length > 3}>
              <text fg={props.theme().muted} wrapMode="none" truncate>
                +{props.images().length - 3} more
              </text>
            </Show>
          </box>
        </Show>
        <textarea
          width="100%"
          minHeight={TEXTAREA_MIN_ROWS}
          maxHeight={props.layout().textarea}
          wrapMode="word"
          placeholder={props.placeholder()}
          placeholderColor={props.theme().muted}
          textColor={props.theme().text}
          focusedTextColor={props.theme().text}
          backgroundColor={props.background()}
          focusedBackgroundColor={props.background()}
          cursorColor={props.theme().text}
          cursorStyle={props.cursorStyle}
          onSubmit={props.onSubmit}
          onKeyDown={props.onKeyDown}
          onPaste={(event) => {
            void props.onPaste(event).finally(refreshPasteLayout)
          }}
          onContentChange={props.onContentChange}
          ref={(next) => {
            area = next
          }}
        />
      </box>
    </box>
  )
}

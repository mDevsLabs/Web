// Popup list presentation and shared types for the prompt Autocomplete overlay.
import type { RGBA, ScrollBoxRenderable } from "@opentui/core"
import { Index, Show, type Accessor, type JSX } from "solid-js"
import { useNewDesigns } from "../../config"
import { useTheme } from "../../context/theme"
import { SplitBorder } from "../../ui/border"
import { Locale } from "../../util/locale"
import { stringWidth } from "../../util/string-width"

export type AutocompleteRef = {
  onInput: (value: string) => void
  visible: false | "reference" | "command" | "directory"
  completeQueueableCommand: () => boolean
}

export type AutocompleteOption = {
  display: string
  value?: string
  aliases?: string[]
  disabled?: boolean
  description?: string
  isDirectory?: boolean
  onSelect?: () => void
  path?: string
  absolute?: string
  destructive?: { id: string; confirm: string; run: () => void }
  kind?: "skill" | "agent" | "reference"
  queueable?: boolean
}

const LABELS = {
  skill: "skill",
  agent: "agent",
  reference: "reference",
}

// Slash commands list one row per command. When the search names an alias rather than the command,
// the row shows that alias so typing /quit lists /quit, not /exit.
export function matchedAlias(option: AutocompleteOption, search: string) {
  if (!option.aliases || option.display.startsWith(`/${search}`)) return
  return option.aliases.find((alias) => alias === search) ?? option.aliases.find((alias) => alias.startsWith(search))
}

// Under new designs the popup's left border is drawn per row, so the selected row's segment
// becomes the selection bar, matching dialog rows. `color` overrides the border color.
function AutocompleteRail(props: { enabled: boolean; color?: RGBA; children: JSX.Element }) {
  const theme = useTheme()
  return (
    <Show when={props.enabled} fallback={props.children}>
      <box flexDirection="row">
        <text width={1} flexShrink={0} fg={props.color ?? theme.border.base}>
          ┃
        </text>
        {props.children}
      </box>
    </Show>
  )
}

export function AutocompletePopup(props: {
  visible: Accessor<AutocompleteRef["visible"]>
  position: Accessor<{ x: number; y: number; width: number }>
  height: Accessor<number>
  options: Accessor<AutocompleteOption[]>
  selected: Accessor<number>
  confirming: Accessor<string | undefined>
  emptyMessage: Accessor<string>
  emptyError: Accessor<boolean>
  scrollAcceleration: Accessor<ReturnType<typeof import("../../util/scroll").getScrollAcceleration>>
  onScrollRef: (scroll: ScrollBoxRenderable) => void
  onMoveTo: (index: number) => void
  onSelect: () => void
}) {
  const theme = useTheme()
  const newDesigns = useNewDesigns()
  // The scrollbox paints this under the classic design; new designs paint it per row.
  const rowBackground = () => (newDesigns() ? theme.background.raised.high : undefined)

  return (
    <box
      visible={props.visible() !== false}
      position="absolute"
      top={props.position().y - props.height()}
      left={props.position().x}
      width={props.position().width}
      zIndex={100}
      {...SplitBorder}
      // Under new designs each row draws its own left rail so the selected row can show the selection bar.
      border={newDesigns() ? ["right"] : SplitBorder.border}
      borderColor={theme.border.base}
    >
      <scrollbox
        ref={props.onScrollRef}
        // Under new designs rows paint the background themselves so the rail cell stays transparent like the border.
        backgroundColor={newDesigns() ? undefined : theme.background.raised.high}
        height={props.height()}
        scrollbarOptions={{ visible: false }}
        scrollAcceleration={props.scrollAcceleration()}
      >
        <Index
          each={props.visible() ? props.options() : []}
          fallback={
            <AutocompleteRail enabled={newDesigns()}>
              <box
                paddingLeft={1}
                paddingRight={1}
                flexGrow={newDesigns() ? 1 : undefined}
                backgroundColor={rowBackground()}
              >
                {/* Under new designs the 1-row popup keeps the message on one line, so it never scrolls past the rail. */}
                <text
                  fg={props.emptyError() ? theme.text.feedback.error.base : theme.text.muted}
                  wrapMode={newDesigns() ? "none" : undefined}
                >
                  {newDesigns()
                    ? Locale.truncate(props.emptyMessage(), Math.max(1, props.position().width - 4))
                    : props.emptyMessage()}
                </text>
              </box>
            </AutocompleteRail>
          }
        >
          {(option, index) => {
            const destructive = () => option().destructive
            const label = () => {
              const kind = option().kind
              return kind ? LABELS[kind] : undefined
            }
            const contentWidth = () => {
              const text = label()
              return Math.max(1, props.position().width - 4 - (text ? stringWidth(text) + 2 : 0))
            }
            const confirmingAction = () => {
              const action = destructive()
              return action !== undefined && action.id === props.confirming()
            }
            return (
              <AutocompleteRail
                enabled={newDesigns()}
                color={
                  confirmingAction()
                    ? theme.text.feedback.error.base
                    : index === props.selected()
                      ? theme.text.formfield.focused
                      : undefined
                }
              >
                <box
                  paddingLeft={1}
                  paddingRight={1}
                  flexGrow={newDesigns() ? 1 : undefined}
                  backgroundColor={
                    confirmingAction()
                      ? theme.background.action.destructive.focused
                      : index === props.selected()
                        ? theme.background.action.primary.focused
                        : rowBackground()
                  }
                  flexDirection="row"
                  onMouseMove={() => props.onMoveTo(index)}
                  onMouseDown={() => props.onMoveTo(index)}
                  onMouseUp={() => props.onSelect()}
                >
                  <text
                    fg={
                      confirmingAction()
                        ? theme.text.action.destructive.focused
                        : index === props.selected()
                          ? theme.text.action.primary.focused
                          : theme.text.base
                    }
                    flexShrink={0}
                    wrapMode="none"
                  >
                    {Locale.truncateMiddle(
                      confirmingAction() ? (destructive()?.confirm ?? "") : option().display,
                      contentWidth(),
                    )}
                  </text>
                  <Show when={!confirmingAction() && option().description}>
                    <text
                      fg={index === props.selected() ? theme.text.action.primary.focused : theme.text.muted}
                      wrapMode="none"
                      flexShrink={1}
                      minWidth={0}
                    >
                      {" " + option().description?.replace(/\s+/g, " ").trim()}
                    </text>
                  </Show>
                  <Show when={!confirmingAction() && label()}>
                    <box flexGrow={1} minWidth={2} />
                    <text
                      flexShrink={0}
                      fg={index === props.selected() ? theme.text.action.primary.focused : theme.text.muted}
                    >
                      {label()}
                    </text>
                  </Show>
                </box>
              </AutocompleteRail>
            )
          }}
        </Index>
      </scrollbox>
    </box>
  )
}

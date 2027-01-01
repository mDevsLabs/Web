import { RGBA, TextAttributes } from "@opentui/core"
import { createMemo, For, Show, type JSX } from "solid-js"
import { useNewDesigns } from "../config"
import { useTheme } from "../context/theme"
import { Locale } from "../util/locale"
import { stringWidth } from "../util/string-width"
import { DIALOG_LIST_INSET, type DialogContext } from "./dialog"

export interface DialogSelectOption<T = any> {
  title: string
  titleView?: JSX.Element
  value: T
  description?: string
  searchText?: string
  /** Replaces the description while the list is searched. */
  searchDescription?: string
  searchFooter?: JSX.Element | string
  details?: string[]
  footer?: JSX.Element | string
  footerColor?: RGBA
  /** Cells the footer extends into the row's right padding, e.g. 2 for a `DialogSelectChoice` so its value lines up with plain footers. */
  footerOverhang?: number
  titleWidth?: number
  truncateTitle?: boolean | "left"
  category?: string
  disabled?: boolean
  /** Marks the row as current besides the dialog's `current` value, for a list with more than one. */
  current?: boolean
  bg?: RGBA
  fg?: RGBA
  gutter?: (color: RGBA) => JSX.Element
  margin?: JSX.Element
  /**
   * Shown below the list while this option is selected, under the "new-designs" experiment. A string is shown in muted
   * text. A function is called each time the option becomes selected, because a rendered element cannot be shown again
   * once it is removed.
   */
  detail?: string | (() => JSX.Element)
  onSelect?: (ctx: DialogContext) => void
}

const DEFAULT_TITLE_WIDTH = 61

export function dialogSelectContentWidth(dialogWidth: number) {
  // Scroll padding, row padding, the gutter, title padding, and the separating gap.
  return dialogWidth - DIALOG_LIST_INSET * 2 - 4
}

/**
 * Trailing value of a row that can be changed, under the "new-designs" experiment. The selected row shows how:
 * `‹ dark ›` cycles with ←/→, `mai ↵` opens a picker. Other rows pad the value to the same width so it does
 * not shift as the selection moves. Pass it with `footerOverhang: 2` so the value itself ends where plain footers do.
 */
export function DialogSelectChoice(props: { value: string; active: boolean; open?: boolean }) {
  const theme = useTheme().surface("dialog")
  const text = () => {
    if (!props.active) return `  ${props.value}  `
    return props.open ? `  ${props.value} ↵` : `‹ ${props.value} ›`
  }
  return <span style={{ fg: props.active ? theme.text.action.primary.focused : theme.text.muted }}>{text()}</span>
}

export function DialogSelectCategory(props: { title: string; first: boolean }) {
  const theme = useTheme().surface("dialog")
  const newDesigns = useNewDesigns()
  return (
    <box paddingTop={props.first ? 0 : 1} paddingLeft={DIALOG_LIST_INSET - (newDesigns() ? 0 : 1)}>
      <text fg={newDesigns() ? theme.text.muted : theme.hue.accent[200]} attributes={TextAttributes.BOLD}>
        {props.title}
      </text>
    </box>
  )
}

export function DialogSelectRow(props: {
  title: string
  titleView?: JSX.Element
  description?: string
  active: boolean
  current: boolean
  footer?: JSX.Element | string
  footerColor?: RGBA
  footerOverhang?: number
  titleWidth?: number
  truncateTitle?: boolean | "left"
  gutter?: (color: RGBA) => JSX.Element
  margin?: JSX.Element
  activeBackground?: RGBA
  activeColor?: RGBA
}) {
  const theme = useTheme().surface("dialog")
  const newDesigns = useNewDesigns()
  const text = createMemo(() => {
    if (props.active) return props.activeColor ?? theme.text.action.primary.focused
    if (props.current && !newDesigns()) return theme.text.formfield.selected
    return theme.text.base
  })
  // Secondary text (description and footer).
  const secondary = () => {
    if (!newDesigns()) return props.active ? text() : theme.text.muted
    return props.active ? theme.text.action.secondary.focused : theme.text.muted
  }

  const row = () => (
    // A marker or gutter takes its cell plus the row gap out of the left padding,
    // so titles line up with unmarked rows: scroll pad (1) + marker (1) + gap (1).
    <box
      flexDirection="row"
      flexGrow={newDesigns() ? 1 : undefined}
      paddingLeft={props.current || props.gutter ? DIALOG_LIST_INSET - 3 : DIALOG_LIST_INSET - 1}
      paddingRight={DIALOG_LIST_INSET - (newDesigns() ? 0 : 1)}
      gap={1}
      backgroundColor={
        props.active ? (props.activeBackground ?? theme.background.action.primary.focused) : RGBA.fromInts(0, 0, 0, 0)
      }
    >
      <Show when={!props.current && props.margin}>
        <box position="absolute" left={DIALOG_LIST_INSET - 3} flexShrink={0}>
          {props.margin}
        </box>
      </Show>
      <Show when={props.current && !props.gutter}>
        <text flexShrink={0} fg={newDesigns() ? theme.text.formfield.selected : text()}>
          {newDesigns() ? "▪" : "●"}
        </text>
      </Show>
      <Show when={props.gutter}>
        {/* The gutter takes the current marker's cell, so it takes the marker's color too. */}
        <box flexShrink={0}>
          {props.gutter?.(props.current && !props.active ? theme.text.formfield.selected : text())}
        </box>
      </Show>
      <text
        flexGrow={1}
        fg={text()}
        attributes={props.active && !newDesigns() ? TextAttributes.BOLD : undefined}
        overflow="hidden"
        wrapMode="none"
      >
        {props.titleView ?? formatRowTitle(props)}
        <Show when={props.description}>
          <span style={{ fg: secondary() }}>{" " + props.description}</span>
        </Show>
      </text>
      <Show when={props.footer}>
        <box flexShrink={0} marginRight={props.footerOverhang ? -props.footerOverhang : undefined}>
          <text fg={props.active || !props.footerColor ? secondary() : props.footerColor}>{props.footer}</text>
        </box>
      </Show>
    </box>
  )

  return (
    <Show when={newDesigns()} fallback={row()}>
      <box flexDirection="row">
        {/* A row with its own background, like a destructive confirmation, draws its bar in that color. */}
        <text width={1} flexShrink={0} fg={props.activeBackground ?? theme.text.formfield.focused}>
          {props.active ? "┃" : " "}
        </text>
        {row()}
      </box>
    </Show>
  )
}

export function formatRowTitle(option: Pick<DialogSelectOption, "title" | "titleWidth" | "truncateTitle">) {
  if (option.truncateTitle === false) return option.title
  const width = option.titleWidth ?? DEFAULT_TITLE_WIDTH
  return option.truncateTitle === "left"
    ? Locale.truncateLeft(option.title, width)
    : Locale.truncate(option.title, width)
}

export function clampDetail(text: string, width: number, maxLines: number) {
  const lines: string[] = []
  let rest = text
  while (rest.length > 0) {
    if (stringWidth(rest) <= width) return lines.length === 0 ? text : [...lines, rest].join("\n")
    if (lines.length === maxLines - 1) return [...lines, Locale.truncateWidth(rest, width)].join("\n")
    const fit = Locale.takeWidth(rest, width)
    const space = rest[fit.length] === " " ? fit.length : fit.lastIndexOf(" ")
    const split = space > 0 ? space : fit.length || 1
    lines.push(rest.slice(0, split).trimEnd())
    rest = rest.slice(split).trimStart()
  }
  return text
}

export function DialogSelectDetails(props: { details?: string[]; width: number }) {
  const theme = useTheme().surface("dialog")
  const newDesigns = useNewDesigns()
  return (
    <For each={props.details}>
      {(detail) => (
        <box
          paddingLeft={DIALOG_LIST_INSET - (newDesigns() ? 0 : 1)}
          paddingRight={DIALOG_LIST_INSET - (newDesigns() ? 0 : 1)}
        >
          <text fg={theme.text.muted} wrapMode="none">
            {Locale.truncateMiddle(detail, Math.max(1, props.width))}
          </text>
        </box>
      )}
    </For>
  )
}

import type { JSX } from "solid-js"
import type { IconName } from "./registries.js"

import type { SessionRef } from "./host-apis-workspace.js"

/** One tab of the shell's tab strip. */
export interface ShellTab {
  /** The tab's key, `SessionRef.tab` for a session's tab. Stays the same while the tab is open. */
  readonly key: string
  /** The session the tab shows; undefined for a draft. */
  readonly session: SessionRef | undefined
  /** The tab is the one on screen. */
  readonly active: boolean
}

/**
 * The shell's tab strip: the sessions and drafts open as tabs. Nothing throws before the app interface mounts:
 * `list` is empty, and writes wait and apply in call order once it mounts.
 */
export interface Tabs {
  /** The open tabs, in strip order. Reactive. */
  list(): readonly ShellTab[]
  /**
   * Opens a session as a tab at the end of the strip, or keeps its open tab where it is. A tab that shows the session
   * already, such as a subagent opened from its parent's tab, is its tab. Does nothing when the app does not list the
   * server. A session id the server does not know still opens a tab, which shows the app's "session not found" page.
   *
   * @param session - The session's server and id.
   * @param options - Whether to show the tab.
   *
   * @example
   * ```ts
   * ctx.tabs.open({ server: session.server.id, id: session.id }, { focus: true })
   * ```
   */
  open(
    session: {
      /** The server's `ServerRef.id`. */
      readonly server: string
      /** The session's id on that server. */
      readonly id: string
    },
    options?: {
      /**
       * Also shows the tab and the session in it, as clicking the session in the session list does. Defaults to
       * false: the tab opens in the background.
       */
      readonly focus?: boolean
    },
  ): void
  /**
   * Shows an open tab, as a click on it does. Does nothing when no open tab has the key.
   *
   * @param key - The tab's `ShellTab.key`.
   */
  focus(key: string): void
  /**
   * Moves an open tab to a place in the strip. Does nothing when no open tab has the key.
   *
   * @param key - The tab's `ShellTab.key`.
   * @param index - The tab's new place, from 0; clamped to the strip.
   */
  move(key: string, index: number): void
  /**
   * Closes an open tab, as the user does: it lists under recently closed tabs. Does nothing when no open tab has the key.
   *
   * @param key - The tab's `ShellTab.key`.
   */
  close(key: string): void
}

/** Props of `Embeds.View`. */
export interface EmbedProps {
  /** An embed the plugin's main entry created with `Embeds.create`. Undefined renders the box alone. */
  readonly id: string | undefined
  /** The embed should be on screen. The host also hides it while the window is hidden or a dialog is open. */
  readonly visible: boolean
  /** Paints a still of the embed in place of the live view, so DOM content can float above it. */
  readonly frozen?: boolean
  /**
   * What the embed shows, such as its URL. While a panel moves, the host paints a still of the embed in its place; a
   * still taken while this had another value is dropped rather than shown.
   */
  readonly page?: string
  /** Radius of the bottom corners in CSS pixels. */
  readonly radius?: number
  /** CSS color the rounded corners show; defaults to the app backdrop behind the panel. */
  readonly background?: string
  /** Classes of the box. */
  readonly class?: string
  /** Rendered inside the box, under the embed. */
  readonly children?: JSX.Element
}

/** Web pages (Electron WebContentsViews) the plugin's main entry placed in the window layout. */
export interface Embeds {
  /**
   * The box a main-process embed fills. The host measures it (webview zoom included), pushes
   * coalesced layouts, masks the rounded corners, hides the embed while it is invisible or unmounted,
   * and paints a still of it while floating content covers it. Children render inside the box.
   *
   * @param props - The embed and how to show it.
   */
  View(props: EmbedProps): JSX.Element
  /**
   * A JPEG still of a shown embed; undefined while it is hidden, and always on the web.
   *
   * @param id - The embed's id.
   */
  capture(id: string): Promise<Uint8Array | undefined>
}

/** Props of `Ui.Icon`. */
export interface UiIconProps {
  /** The artwork: one of the app's icons by name, or one of the plugin's own from `ctx.icons`. */
  readonly name: IconName
  /**
   * The icon's size. Defaults to `normal`.
   * - `small`: 14px.
   * - `normal`: 16px.
   * - `large`: 20px.
   */
  readonly size?: "small" | "normal" | "large"
  /** Classes of the `svg`, for layout and color: the icon draws in `currentColor`. */
  readonly class?: string
}

/** Props of `Ui.Button`. */
export interface UiButtonProps {
  /** The button's text. */
  readonly children: JSX.Element
  /** Runs when the user clicks the button, or presses Enter or Space on it. Not called while it is disabled or busy. */
  readonly onClick?: (event: MouseEvent) => void
  /**
   * How the button looks. Defaults to `neutral`.
   * - `neutral`: a bordered button for most actions.
   * - `contrast`: the main action of a dialog or form.
   * - `submit`: styled like the composer's send button.
   * - `ghost`: no border or background until hovered, for toolbars.
   * - `ghost-muted`: like `ghost`, with muted text, for secondary toolbar actions.
   * - `danger`: an action that deletes or discards.
   */
  readonly variant?: "neutral" | "contrast" | "submit" | "ghost" | "ghost-muted" | "danger"
  /**
   * The button's height. Defaults to `normal`.
   * - `small`: for dense rows.
   * - `normal`: for most places.
   * - `large`: for toolbars that use large icon buttons.
   */
  readonly size?: "small" | "normal" | "large"
  /** An icon before the text. Omit it for none. */
  readonly icon?: IconName
  /** The button cannot be clicked. Defaults to false. */
  readonly disabled?: boolean
  /**
   * The action is running: a loading indicator replaces the icon, and the button cannot be clicked until it is false
   * again. Defaults to false.
   */
  readonly busy?: boolean
  /** `submit` submits the form the button is in. Defaults to `button`. */
  readonly type?: "button" | "submit"
  /** Takes focus when its dialog opens, as the app's own dialogs focus their main button. Defaults to false. */
  readonly autofocus?: boolean
  /** Classes of the button, for layout. The app's styles give it its look. */
  readonly class?: string
}

/** Props of `Ui.IconButton`. */
export interface UiIconButtonProps {
  /** The button's icon. */
  readonly icon: IconName
  /** The button's accessible name, which screen readers announce. Pass translated copy; it is not shown. */
  readonly label: string
  /** Runs when the user clicks the button, or presses Enter or Space on it. Not called while it is disabled or busy. */
  readonly onClick?: (event: MouseEvent) => void
  /**
   * How the button looks. Defaults to `ghost-muted`.
   * - `neutral`: a bordered button.
   * - `ghost`: no border or background until hovered.
   * - `ghost-muted`: like `ghost`, with a muted icon, for toolbars.
   */
  readonly variant?: "neutral" | "ghost" | "ghost-muted"
  /**
   * The button's size. Defaults to `normal`.
   * - `small`: for dense rows.
   * - `normal`: for most places.
   * - `large`: for panel toolbars.
   */
  readonly size?: "small" | "normal" | "large"
  /** The button cannot be clicked. Defaults to false. */
  readonly disabled?: boolean
  /** The button is a toggle that is on: it shows pressed and reports `aria-pressed`. Omit it for a plain button. */
  readonly pressed?: boolean
  /**
   * The action is running: a loading indicator replaces the icon, and the button cannot be clicked until it is false
   * again. Defaults to false.
   */
  readonly busy?: boolean
  /** Classes of the button, for layout. The app's styles give it its look. */
  readonly class?: string
}

/** Props of `Ui.Tooltip`. */
export interface UiTooltipProps {
  /** What the tooltip shows: usually translated text. */
  readonly value: JSX.Element
  /** Keys shown after `value`, such as `ctx.keybinds.keybind(command)`. Omit it, or pass an empty list, for none. */
  readonly keys?: readonly string[]
  /** Where the tooltip opens from the element. Defaults to `top`; it flips when there is no room. */
  readonly placement?: "top" | "bottom" | "left" | "right"
  /** The element that shows the tooltip while the pointer rests on it or it has keyboard focus. */
  readonly children: JSX.Element
}

/** An action in `UiMenuProps.items`, and the props of `Ui.MenuItem`. */
export interface UiMenuItem {
  /** Marks the entry as an action. Optional: an entry without `type` is an action. */
  readonly type?: "item"
  /** The action's text. */
  readonly label: string
  /** An icon before the text. Omit it for none. */
  readonly icon?: IconName
  /** Keys shown at the end of the row, such as `ctx.keybinds.keybind(command)`. Omit it for none. */
  readonly keys?: readonly string[]
  /** The action cannot be chosen. Defaults to false. */
  readonly disabled?: boolean
  /** Runs when the user chooses the action; the menu then closes. */
  onSelect(): void
}

/** A line between entries in `UiMenuProps.items`. */
export interface UiMenuSeparator {
  /** Marks the entry as a separator. */
  readonly type: "separator"
}

/** Actions under a heading in `UiMenuProps.items`. */
export interface UiMenuGroup {
  /** Marks the entry as a group. */
  readonly type: "group"
  /** The group's heading. */
  readonly label: string
  /** The group's actions, in order. */
  readonly items: readonly UiMenuItem[]
}

/** One entry of `UiMenuProps.items`: an action, a separator, or a group of actions under a heading. */
export type UiMenuEntry = UiMenuItem | UiMenuSeparator | UiMenuGroup

/** Props of `Ui.Menu`. */
export interface UiMenuProps {
  /** The trigger's accessible name, and its text when `trigger` is `button`. Pass translated copy. */
  readonly label: string
  /** The menu's entries, in order. */
  readonly items: readonly UiMenuEntry[]
  /**
   * The button that opens the menu. Defaults to `icon`.
   * - `icon`: an icon button, as `Ui.IconButton` with the `ghost-muted` look.
   * - `button`: a button that shows `label`, as `Ui.Button`.
   */
  readonly trigger?: "icon" | "button"
  /** The trigger's icon. Defaults to the "more" dots for an `icon` trigger, and to no icon for a `button` trigger. */
  readonly icon?: IconName
  /** Where the menu opens from the trigger. Defaults to `bottom-end`; it flips when there is no room. */
  readonly placement?: "bottom-start" | "bottom-end" | "top-start" | "top-end"
  /** The trigger cannot open the menu. Defaults to false. */
  readonly disabled?: boolean
}

/** Props of `Ui.MenuGroup`. */
export interface UiMenuGroupProps {
  /** The group's heading. Pass translated copy. */
  readonly label: string
  /** The group's rows, such as `Ui.MenuItem` and `Ui.MenuSub`. */
  readonly children: JSX.Element
}

/** Props of `Ui.MenuSub`. */
export interface UiMenuSubProps {
  /** The text of the row that opens the submenu, which also names the submenu for screen readers. */
  readonly label: string
  /** An icon before the text. Omit it for none. */
  readonly icon?: IconName
  /** The row cannot open the submenu. Defaults to false. */
  readonly disabled?: boolean
  /** Runs with true when the submenu opens and false when it closes, for example to load its rows only while open. */
  readonly onOpenChange?: (open: boolean) => void
  /** The submenu's rows, such as `Ui.MenuItem`, `Ui.MenuSeparator` and `Ui.MenuGroup`. */
  readonly children: JSX.Element
}

/** Props of `Ui.Loader`. */
export interface UiLoaderProps {
  /**
   * The indicator's size. Defaults to `normal`.
   * - `small`: 14px, for buttons and dense rows.
   * - `normal`: 16px.
   * - `large`: 20px, for a pane that loads.
   */
  readonly size?: "small" | "normal" | "large"
  /** Classes of the indicator, for layout and color. */
  readonly class?: string
}

/** Props of `Ui.Dialog`. */
export interface UiDialogProps {
  /** The dialog's title, which also names it for screen readers. */
  readonly title: string
  /** Text under the title. Omit it for none. */
  readonly description?: string
  /** The dialog's content, with the app's dialog padding. It scrolls when it is taller than the dialog. */
  readonly children?: JSX.Element
  /** The dialog's buttons, aligned to the end of its last row. Omit it for none. */
  readonly footer?: JSX.Element
  /**
   * The dialog's size. Defaults to `fit`.
   * - `fit`: 480px wide and as tall as its content.
   * - `normal`: 480 by 368px.
   * - `large`: 640 by 480px.
   * - `x-large`: up to 980 by 600px, smaller in a small window.
   */
  readonly size?: "fit" | "normal" | "large" | "x-large"
  /**
   * Shows the close button in the header, labelled with the app's "Close". Escape and a click outside close the dialog
   * either way. Defaults to true.
   */
  readonly closable?: boolean
}

/** Props of `Ui.Switch`. */
export interface UiSwitchProps {
  /** The switch is on. */
  readonly checked: boolean
  /** Runs with the new state when the user flips the switch. Pass it on to `checked` to keep the switch in step. */
  readonly onChange: (checked: boolean) => void
  /** The switch's label, which also names it for screen readers. Pass translated copy. */
  readonly label: string
  /** Hides the label from view and keeps it for screen readers, for a row that shows its own text. Defaults to false. */
  readonly hideLabel?: boolean
  /** Text under the label. Omit it for none. */
  readonly description?: string
  /** The switch cannot be flipped. Defaults to false. */
  readonly disabled?: boolean
}

/** Props of `Ui.TextInput`. */
export interface UiTextInputProps {
  /** The field's text. */
  readonly value: string
  /** Runs with the field's text on every edit. Pass it on to `value` to keep the field in step. */
  readonly onInput: (value: string) => void
  /** The field's accessible name, which screen readers announce. Pass translated copy; it is not shown. */
  readonly label: string
  /** Text the empty field shows. Omit it for none. */
  readonly placeholder?: string
  /** Runs with the field's text when the user presses Enter, except while an input method composes text. */
  readonly onSubmit?: (value: string) => void
  /**
   * What the field holds. Defaults to `text`.
   * - `text`: plain text.
   * - `password`: hidden text.
   * - `search`: a search query.
   * - `url`: a web address.
   */
  readonly type?: "text" | "password" | "search" | "url"
  /**
   * The field's height. Defaults to `normal`.
   * - `normal`: 28px.
   * - `large`: 32px, as in dialogs.
   */
  readonly size?: "normal" | "large"
  /** The field cannot be edited. Defaults to false. */
  readonly disabled?: boolean
  /** Shows the field as invalid and reports `aria-invalid`. Defaults to false. */
  readonly invalid?: boolean
  /** Takes focus when its dialog opens. Defaults to false. */
  readonly autofocus?: boolean
  /** Classes of the field, for layout. The app's styles give it its look. */
  readonly class?: string
}

/** Props of `Ui.Keybind`. */
export interface UiKeybindProps {
  /** The keys, one chip each, as `Keybinds.keybind` and `Keybinds.keys` return them. Empty shows nothing. */
  readonly keys: readonly string[]
  /** Classes of the chips' row, for layout. */
  readonly class?: string
}

/** Props of `Ui.Markdown`. */
export interface UiMarkdownProps {
  /** The Markdown source. */
  readonly text: string
  /** Classes of the rendered block, such as a text size. */
  readonly class?: string
}

/** Props of `Ui.Code`. */
export interface UiCodeProps {
  /** The code, shown as it is. */
  readonly content: string
  /**
   * The language to highlight, by a highlighter id or a common alias (`ts`, `tsx`, `py`, `json`, `bash`). A language
   * the app cannot highlight shows plain text; `mermaid` draws the diagram, as the timeline does. Defaults to plain
   * text.
   */
  readonly language?: string
  /** Classes of the code block, for layout. */
  readonly class?: string
}

/** One choice in `UiSelectProps.options`. */
export interface UiSelectOption<T extends string = string> {
  /** The value `onChange` receives. Unique among the options. */
  readonly value: T
  /** The choice's text, in the list and on the closed select. Pass translated copy. */
  readonly label: string
}

/** Props of `Ui.Select`. */
export interface UiSelectProps<T extends string = string> {
  /** The choices, in order. */
  readonly options: readonly UiSelectOption<T>[]
  /** The selected choice's value. Undefined, or a value no option has, shows `placeholder`. */
  readonly value: T | undefined
  /**
   * Runs with the value the user picks. Pass it on to `value` to keep the select in step. Picking the selected choice
   * again does not call it.
   */
  readonly onChange: (value: T) => void
  /** The select's accessible name, which screen readers announce. Pass translated copy; it is not shown. */
  readonly label: string
  /** Text the select shows while no choice is selected. Omit it for none. */
  readonly placeholder?: string
  /** The select cannot be opened. Defaults to false. */
  readonly disabled?: boolean
  /** Shows the select as invalid. Defaults to false. */
  readonly invalid?: boolean
  /**
   * Where the list opens from the select. Defaults to `bottom-end`, as the app's settings rows open theirs; it flips
   * when there is no room.
   */
  readonly placement?: "bottom-start" | "bottom-end" | "top-start" | "top-end"
  /** Classes of the select, for layout. The app's styles give it its look. */
  readonly class?: string
}

/** Props of `Ui.SettingsLayout`. */
export interface UiSettingsLayoutProps {
  /** The page's title, at the top of the page. Pass translated copy, usually the `SettingsPage.title`. */
  readonly title: string
  /** Text under the title. Omit it for none. */
  readonly description?: string
  /** Controls at the end of the title row, such as a `Ui.Button` that opens a website. Omit it for none. */
  readonly actions?: JSX.Element
  /** The page's sections, usually `Ui.SettingsSection`s. */
  readonly children: JSX.Element
}

/** Props of `Ui.SettingsSection`. */
export interface UiSettingsSectionProps {
  /** The section's heading, which also names it for screen readers. Omit it for a section without a heading. */
  readonly title?: string
  /** The section's rows, usually `Ui.SettingsRow`s, in the app's bordered list. */
  readonly children: JSX.Element
  /** Content under the list, outside its border, such as an error that concerns the rows. Omit it for none. */
  readonly footer?: JSX.Element
}

/** Props of `Ui.SettingsRow`. */
export interface UiSettingsRowProps {
  /** The setting's name. Pass translated copy. */
  readonly title: JSX.Element
  /** Text under the title that says what the setting does. Omit it for none. */
  readonly description?: JSX.Element
  /**
   * The `SettingEntry.id` that reveals this row: when the user picks the entry in settings search, the host scrolls
   * to the row and highlights it. Omit it for a row that search does not list.
   */
  readonly id?: string
  /** The row's control at its end, such as a `Ui.Switch`, `Ui.Select` or `Ui.Button`. Omit it for none. */
  readonly children?: JSX.Element
}

/**
 * The app's own components, so a plugin's UI looks and behaves like the app's: the same buttons, menus, dialogs and
 * fields, in the user's theme, fonts and language. Each takes a small set of props the SDK keeps stable. A component
 * renders with the context of the plugin that renders it, and works in any of its contributions and dialogs.
 */
export interface Ui {
  /**
   * An icon, by the name every `icon` field of the SDK takes: one of the app's own icons, or one the plugin declared
   * in `Plugin.define({ icons })`.
   *
   * @param props - The icon and its size.
   *
   * @example
   * ```tsx
   * <ctx.ui.Icon name="branch" size="small" />
   * <ctx.ui.Icon name={ctx.icons.logo} size="small" />
   * ```
   */
  Icon(props: UiIconProps): JSX.Element
  /**
   * A button with text.
   *
   * @param props - Its text, look and action.
   *
   * @example
   * ```tsx
   * <ctx.ui.Button variant="contrast" busy={saving()} onClick={save}>{ctx.t("save")}</ctx.ui.Button>
   * ```
   */
  Button(props: UiButtonProps): JSX.Element
  /**
   * A button that shows only an icon. Wrap it in `Tooltip` to show its label on hover.
   *
   * @param props - Its icon, accessible name and action.
   *
   * @example
   * ```tsx
   * <ctx.ui.IconButton icon="outline-rotate-clockwise" label={ctx.t("reload")} onClick={reload} />
   * ```
   */
  IconButton(props: UiIconButtonProps): JSX.Element
  /**
   * A tooltip on an element.
   *
   * @param props - What it shows, and the element.
   *
   * @example
   * ```tsx
   * <ctx.ui.Tooltip value={ctx.t("toggle")} keys={ctx.keybinds.keybind(`${ctx.id}.toggle`)}>
   *   <ctx.ui.IconButton icon="sidebar" label={ctx.t("toggle")} onClick={toggle} />
   * </ctx.ui.Tooltip>
   * ```
   */
  Tooltip(props: UiTooltipProps): JSX.Element
  /**
   * A button that opens a menu of actions.
   *
   * @param props - The trigger and the entries.
   *
   * @example
   * ```tsx
   * <ctx.ui.Menu label={ctx.t("more")} items={[{ label: ctx.t("delete"), icon: "trash", onSelect: remove }]} />
   * ```
   */
  Menu(props: UiMenuProps): JSX.Element
  /**
   * One action row of a menu the host renders, such as the `session.location.menu` slot, so your rows look and
   * behave like the host's: keyboard navigation, the muted icon, shortcut chips, and the menu closing on a pick. It
   * also renders inside `Ui.MenuGroup` and `Ui.MenuSub`. It takes the fields of an entry of `UiMenuProps.items`.
   * Outside a menu it throws, so the host records the error and the contribution renders nothing.
   *
   * @param props - The row's text, icon, keys and action.
   *
   * @example
   * ```tsx
   * ctx.add(Slot, {
   *   at: "session.location.menu",
   *   render: (input) => <ctx.ui.MenuItem label={ctx.t("usage")} icon="status" onSelect={() => open(input.session)} />,
   * })
   * ```
   */
  MenuItem(props: UiMenuItem): JSX.Element
  /**
   * A line between rows of a menu the host renders, or of a `Ui.MenuSub`, with the menu's spacing and color.
   *
   * @example
   * ```tsx
   * <>
   *   <ctx.ui.MenuSeparator />
   *   <ctx.ui.MenuItem label={ctx.t("usage")} onSelect={open} />
   * </>
   * ```
   */
  MenuSeparator(): JSX.Element
  /**
   * Rows of a menu the host renders under a heading, as `UiMenuGroup` groups the entries of `Ui.Menu`. Outside a menu
   * it throws, as `Ui.MenuItem` does.
   *
   * @param props - The heading and its rows.
   *
   * @example
   * ```tsx
   * <ctx.ui.MenuGroup label={ctx.t("usage")}>
   *   <ctx.ui.MenuItem label={ctx.t("today")} onSelect={() => open("today")} />
   *   <ctx.ui.MenuItem label={ctx.t("month")} onSelect={() => open("month")} />
   * </ctx.ui.MenuGroup>
   * ```
   */
  MenuGroup(props: UiMenuGroupProps): JSX.Element
  /**
   * A row of a menu the host renders that opens a submenu beside it, with the host's chevron, as the location menu's
   * branch and folder rows do. Outside a menu it throws, as `Ui.MenuItem` does.
   *
   * @param props - The row's text and icon, and the submenu's rows.
   *
   * @example
   * ```tsx
   * <ctx.ui.MenuSub label={ctx.t("openIn")} icon="outline-share">
   *   <For each={apps()}>{(app) => <ctx.ui.MenuItem label={app.name} onSelect={() => launch(app)} />}</For>
   * </ctx.ui.MenuSub>
   * ```
   */
  MenuSub(props: UiMenuSubProps): JSX.Element
  /**
   * The app's loading indicator, for anything that loads, connects or runs that is not the AI working.
   *
   * @param props - Its size.
   *
   * @example
   * ```tsx
   * <Show when={!loading()} fallback={<ctx.ui.Loader />}>{content()}</Show>
   * ```
   */
  Loader(props: UiLoaderProps): JSX.Element
  /**
   * The app's dialog frame: title, content and buttons. Render it from `ctx.dialogs.open`; it renders nothing useful
   * elsewhere.
   *
   * @param props - The title, content and buttons.
   *
   * @example
   * ```tsx
   * ctx.dialogs.open((dialog) => (
   *   <ctx.ui.Dialog title={ctx.t("about")} footer={<ctx.ui.Button onClick={dialog.close}>{ctx.t("done")}</ctx.ui.Button>}>
   *     {ctx.t("about.body")}
   *   </ctx.ui.Dialog>
   * ))
   * ```
   */
  Dialog(props: UiDialogProps): JSX.Element
  /**
   * An on/off switch with a label.
   *
   * @param props - Its state, label and handler.
   *
   * @example
   * ```tsx
   * <ctx.ui.Switch label={ctx.t("wrap")} checked={wrap()} onChange={setWrap} />
   * ```
   */
  Switch(props: UiSwitchProps): JSX.Element
  /**
   * A one-line text field.
   *
   * @param props - Its text, accessible name and handlers.
   *
   * @example
   * ```tsx
   * <ctx.ui.TextInput label={ctx.t("name")} value={name()} onInput={setName} onSubmit={save} />
   * ```
   */
  TextInput(props: UiTextInputProps): JSX.Element
  /**
   * A select that opens a list of choices, as the app's settings rows pick a language or a width. The value is a
   * string; `T` narrows it to your choices' values.
   *
   * @param props - The choices, the selected value and its handler.
   *
   * @example
   * ```tsx
   * <ctx.ui.Select
   *   label={ctx.t("period")}
   *   options={[
   *     { value: "day", label: ctx.t("period.day") },
   *     { value: "month", label: ctx.t("period.month") },
   *   ]}
   *   value={period()}
   *   onChange={setPeriod}
   * />
   * ```
   */
  Select<T extends string>(props: UiSelectProps<T>): JSX.Element
  /**
   * Keys shown as chips, as menus and tooltips show shortcuts.
   *
   * @param props - The keys.
   *
   * @example
   * ```tsx
   * <ctx.ui.Keybind keys={ctx.keybinds.keybind(`${ctx.id}.toggle`)} />
   * ```
   */
  Keybind(props: UiKeybindProps): JSX.Element
  /**
   * Markdown rendered as the timeline renders a message: headings, lists, tables, links, math and highlighted code
   * blocks with a copy button. On the session screen, links to local files open through the LinkHandler
   * contributions, and fenced code blocks show `CodeBlock` and `CodeBlockAction` contributions, as the timeline's do;
   * inside a `CodeBlock` render they do not. Rendering is asynchronous: the block fills in shortly after it mounts.
   *
   * @param props - The Markdown source.
   *
   * @example
   * ```tsx
   * <ctx.ui.Markdown text={summary()} />
   * ```
   */
  Markdown(props: UiMarkdownProps): JSX.Element
  /**
   * A read-only code block, highlighted as the timeline highlights code, with a copy button. It always shows the code:
   * `CodeBlock` and `CodeBlockAction` contributions do not apply, so a `CodeBlock` render can show its source through
   * it. Highlighting is asynchronous: the block fills in shortly after it mounts.
   *
   * @param props - The code and its language.
   *
   * @example
   * ```tsx
   * <ctx.ui.Code content={JSON.stringify(config, null, 2)} language="json" />
   * ```
   */
  Code(props: UiCodeProps): JSX.Element
  /**
   * The frame of a settings page of your own (a `SettingsPage` without `page`): the app's page header with the title,
   * then your sections, spaced as the app's pages are. Search that reveals the page itself highlights its header. The
   * settings components take their look from the Settings screen's styles, so render them from a `SettingsPage`.
   *
   * @param props - The page's title, header actions and sections.
   *
   * @example
   * ```tsx
   * ctx.add(SettingsPage, {
   *   id: "acme",
   *   get title() {
   *     return ctx.t("title")
   *   },
   *   render: () => (
   *     <ctx.ui.SettingsLayout title={ctx.t("title")} description={ctx.t("description")}>
   *       <ctx.ui.SettingsSection title={ctx.t("sync")}>{rows()}</ctx.ui.SettingsSection>
   *     </ctx.ui.SettingsLayout>
   *   ),
   * })
   * ```
   */
  SettingsLayout(props: UiSettingsLayoutProps): JSX.Element
  /**
   * A section of settings rows: an optional heading over the app's bordered list. Render it in `SettingsLayout`, or on
   * its own as a section on a host page (`SettingsPage.page`).
   *
   * @param props - The heading and rows.
   *
   * @example
   * ```tsx
   * <ctx.ui.SettingsSection title={ctx.t("sync")}>
   *   <ctx.ui.SettingsRow id="acme-sync" title={ctx.t("sync")} description={ctx.t("sync.description")}>
   *     <ctx.ui.Switch label={ctx.t("sync")} hideLabel checked={sync()} onChange={setSync} />
   *   </ctx.ui.SettingsRow>
   * </ctx.ui.SettingsSection>
   * ```
   */
  SettingsSection(props: UiSettingsSectionProps): JSX.Element
  /**
   * One setting, as the app's own settings rows show it: its title and description, and its control at the end. Render
   * it in a `SettingsSection`, or on its own as rows in a host section (`SettingsPage.section`), where it lines up
   * with the host's rows.
   *
   * @param props - The setting's text, search id and control.
   *
   * @example
   * ```tsx
   * <ctx.ui.SettingsRow id="acme-sync" title={ctx.t("sync")} description={ctx.t("sync.description")}>
   *   <ctx.ui.Switch label={ctx.t("sync")} hideLabel checked={sync()} onChange={setSync} />
   * </ctx.ui.SettingsRow>
   * ```
   */
  SettingsRow(props: UiSettingsRowProps): JSX.Element
}

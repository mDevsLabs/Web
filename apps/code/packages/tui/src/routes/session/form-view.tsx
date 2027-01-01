import { For, Show, type Accessor } from "solid-js"
import { useRenderer } from "@opentui/solid"
import { TextAttributes, type BoxRenderable, type ScrollBoxRenderable, type TextareaRenderable } from "@opentui/core"
import type { FormExternalField, FormField, FormValue } from "@mdevs/mai-client"
import { useTheme } from "../../context/theme"
import { useCursorStyle } from "../../config"
import { formDisplayValue, formLabel, formValidateValue, type FormAnswerField } from "../../util/form"

export type FormDraft = {
  tab: number
  answers: Record<string, FormValue | undefined>
  custom: Record<string, string | undefined>
  externalReady: Record<string, boolean>
  selected: number
  editing: boolean
  error: string
}

// Holds in-progress answers per form across FormPrompt remounts, since the
// session route is keyed by sessionID and unmounts on tab switch. Mirrors
// component/prompt/draft-stash.ts: a draft is consumed on take.
export const formDrafts = new Map<string, FormDraft>()

export function truncateFormLabel(label: string, max: number) {
  return label.length > max ? label.slice(0, max - 1).trimEnd() + "…" : label
}

export function FormTabsBar(props: {
  fields: Accessor<FormField[]>
  tab: Accessor<number>
  confirm: Accessor<boolean>
  tabHover: Accessor<number | "confirm" | null>
  setTabHover: (next: number | "confirm" | null) => void
  onSelectTab: (target?: FormField) => void
}) {
  const theme = useTheme()
  const renderer = useRenderer()
  return (
    <box flexDirection="row" paddingLeft={1}>
      <For each={props.fields()}>
        {(item, index) => {
          const isTab = () => index() === props.tab()
          const color = () =>
            isTab() ? theme.text.base : props.tabHover() === index() ? theme.text.formfield.focused : theme.text.muted
          return (
            <box
              paddingRight={2}
              backgroundColor={theme.background.raised.base}
              onMouseOver={() => props.setTabHover(index())}
              onMouseOut={() => props.setTabHover(null)}
              onMouseUp={() => {
                if (renderer.getSelection()?.getSelectedText()) return
                props.onSelectTab(item)
              }}
            >
              <text fg={color()} attributes={isTab() ? TextAttributes.BOLD : undefined}>
                {truncateFormLabel(formLabel(item), 24)}
              </text>
            </box>
          )
        }}
      </For>
      <box
        backgroundColor={theme.background.raised.base}
        onMouseOver={() => props.setTabHover("confirm")}
        onMouseOut={() => props.setTabHover(null)}
        onMouseUp={() => {
          if (renderer.getSelection()?.getSelectedText()) return
          props.onSelectTab()
        }}
      >
        <text
          fg={
            props.confirm()
              ? theme.text.base
              : props.tabHover() === "confirm"
                ? theme.text.formfield.focused
                : theme.text.muted
          }
          attributes={props.confirm() ? TextAttributes.BOLD : undefined}
        >
          Valider
        </text>
      </box>
    </box>
  )
}

export function FormExternalView(props: {
  external: FormExternalField
  acknowledged: Accessor<boolean>
  ready: Accessor<boolean>
  onOpen: () => void
}) {
  const theme = useTheme()
  const renderer = useRenderer()
  return (
    <box paddingLeft={1} gap={1}>
      <Show when={props.external.title}>
        <text fg={theme.text.base}>{props.external.title}</text>
      </Show>
      <Show when={props.external.description}>
        <text fg={theme.text.muted}>{props.external.description}</text>
      </Show>
      <text
        fg={theme.text.action.primary.base}
        onMouseUp={() => {
          if (renderer.getSelection()?.getSelectedText()) return
          props.onOpen()
        }}
      >
        {props.external.url}
      </text>
      <text fg={props.acknowledged() ? theme.text.feedback.success.base : theme.text.muted}>
        {props.acknowledged()
          ? "✓ Confirmé"
          : props.ready()
            ? "Terminez l’action externe, puis appuyez sur Entrée pour confirmer."
            : "Ouvrez ou copiez l’URL, terminez l’action externe, puis confirmez."}
      </text>
    </box>
  )
}

export function FormAnswerView(props: {
  answerField: Accessor<FormAnswerField>
  textual: Accessor<boolean>
  multi: Accessor<boolean>
  custom: Accessor<boolean>
  other: Accessor<boolean>
  editing: Accessor<boolean>
  selected: Accessor<number>
  input: Accessor<string>
  placeholder: Accessor<string>
  customPicked: Accessor<boolean>
  customChecked: Accessor<boolean>
  rows: Accessor<{ value: FormValue; label: string; description?: string }[]>
  answerFor: (key: string) => FormValue | undefined
  onSelectIndex: (index: number) => void
  onSelectOption: () => void
  onUpdateCustom: (field: FormAnswerField, value: string) => void
  getTextarea: () => TextareaRenderable | undefined
  setTextarea: (target: TextareaRenderable | undefined) => void
  setInputTarget: (target: TextareaRenderable | undefined) => void
}) {
  const theme = useTheme()
  const renderer = useRenderer()
  const cursorStyle = useCursorStyle()
  return (
    <box paddingLeft={1} gap={1}>
      <box>
        <text fg={theme.text.base}>{props.answerField().description ?? formLabel(props.answerField())}</text>
      </box>
      <Show when={props.textual() ? props.answerField().key : undefined} keyed>
        <box paddingLeft={1}>
          <textarea
            cursorStyle={cursorStyle()}
            ref={(val: TextareaRenderable) => {
              props.setTextarea(val)
              val.traits = { status: "ANSWER" }
              queueMicrotask(() => {
                if (val.isDestroyed) return
                val.gotoLineEnd()
                props.setInputTarget(val)
              })
            }}
            initialValue={
              props.input() ||
              formDisplayValue(props.answerField(), props.answerFor(props.answerField().key), "(aucune)")
            }
            placeholder={props.placeholder()}
            placeholderColor={theme.text.muted}
            minHeight={1}
            maxHeight={6}
            textColor={theme.text.base}
            focusedTextColor={theme.text.base}
            cursorColor={theme.text.base}
          />
        </box>
      </Show>
      <Show when={!props.textual()}>
        <box>
          <For each={props.rows()}>
            {(row, i) => {
              const active = () => i() === props.selected()
              const picked = () => {
                const value = props.answerFor(props.answerField().key)
                if (Array.isArray(value)) return value.includes(String(row.value))
                return value === row.value
              }
              return (
                <box
                  onMouseMove={() => props.onSelectIndex(i())}
                  onMouseDown={() => props.onSelectIndex(i())}
                  onMouseUp={() => {
                    if (renderer.getSelection()?.getSelectedText()) return
                    props.onSelectOption()
                  }}
                >
                  <box flexDirection="row">
                    <box backgroundColor={theme.background.raised.base} paddingRight={1}>
                      <text fg={active() ? theme.text.formfield.focused : theme.text.muted}>{`${i() + 1}.`}</text>
                    </box>
                    <box backgroundColor={theme.background.raised.base} flexDirection="row">
                      <Show when={props.multi()}>
                        <text
                          width={4}
                          flexShrink={0}
                          fg={
                            active()
                              ? theme.text.formfield.focused
                              : picked()
                                ? theme.text.formfield.selected
                                : theme.text.muted
                          }
                        >
                          [{picked() ? "✓" : " "}]
                        </text>
                      </Show>
                      <text fg={active() ? theme.text.formfield.focused : theme.text.formfield.base}>{row.label}</text>
                    </box>
                    <Show when={!props.multi()}>
                      <text fg={theme.text.formfield.selected}>{picked() ? " ✓" : ""}</text>
                    </Show>
                  </box>
                  <Show when={row.description}>
                    <box paddingLeft={props.multi() ? 7 : 3}>
                      <text fg={theme.text.muted}>{row.description}</text>
                    </box>
                  </Show>
                </box>
              )
            }}
          </For>
          <Show when={props.custom()}>
            <box
              onMouseMove={() => props.onSelectIndex(props.rows().length)}
              onMouseDown={() => props.onSelectIndex(props.rows().length)}
              onMouseUp={() => {
                if (renderer.getSelection()?.getSelectedText()) return
                props.onSelectOption()
              }}
            >
              <box flexDirection="row">
                <box backgroundColor={theme.background.raised.base} paddingRight={1}>
                  <text fg={props.other() ? theme.text.formfield.focused : theme.text.muted}>
                    {`${props.rows().length + 1}.`}
                  </text>
                </box>
                <box flexDirection="row" flexGrow={1} backgroundColor={theme.background.raised.base}>
                  <Show when={props.multi()}>
                    <text
                      width={4}
                      flexShrink={0}
                      fg={
                        props.other()
                          ? theme.text.formfield.focused
                          : props.customChecked()
                            ? theme.text.formfield.selected
                            : theme.text.muted
                      }
                    >
                      [{props.customChecked() ? "✓" : " "}]
                    </text>
                  </Show>
                  <Show
                    when={props.editing()}
                    fallback={
                      <>
                        <text fg={props.other() ? theme.text.formfield.focused : theme.text.formfield.base}>
                          {props.input() || "Saisir votre propre réponse"}
                        </text>
                        <Show when={!props.multi() && props.customPicked()}>
                          <text fg={theme.text.formfield.selected}>✓</text>
                        </Show>
                      </>
                    }
                  >
                    <textarea
                      flexGrow={1}
                      cursorStyle={cursorStyle()}
                      ref={(val: TextareaRenderable) => {
                        props.setTextarea(val)
                        val.traits = { status: "ANSWER" }
                        queueMicrotask(() => {
                          if (val.isDestroyed) return
                          val.setText(props.input())
                          val.gotoLineEnd()
                          props.setInputTarget(val)
                        })
                      }}
                      initialValue={props.input()}
                      placeholder="Saisir votre propre réponse"
                      placeholderColor={theme.text.muted}
                      minHeight={1}
                      maxHeight={6}
                      textColor={theme.text.formfield.focused}
                      focusedTextColor={theme.text.formfield.focused}
                      cursorColor={theme.text.formfield.focused}
                      onContentChange={(value) => {
                        const current = props.answerField()
                        const target = props.getTextarea()
                        if (!current || !target || target.isDestroyed) return
                        props.onUpdateCustom(current, typeof value === "string" ? value : target.plainText)
                      }}
                    />
                  </Show>
                </box>
              </box>
            </box>
          </Show>
        </box>
      </Show>
    </box>
  )
}

export function FormReviewView(props: {
  fields: Accessor<FormField[]>
  answerFor: (key: string) => FormValue | undefined
  maxHeight: Accessor<number>
  onRef: (scroll: ScrollBoxRenderable) => void
  onContentHeight: (height: number) => void
}) {
  const theme = useTheme()
  return (
    <scrollbox
      maxHeight={props.maxHeight()}
      contentOptions={{ minHeight: 0 }}
      scrollbarOptions={{ visible: false }}
      ref={props.onRef}
    >
      <box
        onSizeChange={function (this: BoxRenderable) {
          props.onContentHeight(this.height)
        }}
      >
        <For each={props.fields()}>
          {(item) => {
            if (item.type === "external") {
              const acknowledged = () => props.answerFor(item.key) === true
              return (
                <box paddingLeft={1}>
                  <text>
                    <span style={{ fg: theme.text.muted }}>{truncateFormLabel(formLabel(item), 40)}:</span>{" "}
                    <span
                      style={{
                        fg: acknowledged() ? theme.text.feedback.success.base : theme.text.feedback.error.base,
                      }}
                    >
                      {acknowledged() ? "Confirmé" : "(confirmation requise)"}
                    </span>
                  </text>
                </box>
              )
            }
            const value = () => formDisplayValue(item, props.answerFor(item.key), "(aucune)")
            const answered = () => props.answerFor(item.key) !== undefined
            const missing = () => !answered() && item.required === true
            const invalid = () => formValidateValue(item, props.answerFor(item.key))
            return (
              <box paddingLeft={1}>
                <text>
                  <span style={{ fg: theme.text.muted }}>{truncateFormLabel(formLabel(item), 40)}:</span>{" "}
                  <span
                    style={{
                      fg:
                        invalid() || missing()
                          ? theme.text.feedback.error.base
                          : answered()
                            ? theme.text.base
                            : theme.text.muted,
                    }}
                  >
                    {invalid() ?? (answered() ? value() : missing() ? "(obligatoire)" : "(sans réponse)")}
                  </span>
                </text>
              </box>
            )
          }}
        </For>
      </box>
    </scrollbox>
  )
}

export function FormFooterBar(props: {
  single: Accessor<boolean>
  confirm: Accessor<boolean>
  textual: Accessor<boolean>
  external: Accessor<boolean>
  editing: Accessor<boolean>
  showScrollHint: Accessor<boolean>
  actionLabel: Accessor<string>
  error: Accessor<string>
  onSubmit: () => void
  onAcknowledgeExternal: () => void
  onCopyExternal: () => void
  onCancel: () => void
}) {
  const theme = useTheme()
  const renderer = useRenderer()
  return (
    <box
      flexDirection="row"
      flexShrink={0}
      gap={1}
      paddingLeft={2}
      paddingRight={3}
      paddingBottom={1}
      justifyContent="space-between"
    >
      <box flexDirection="row" gap={2}>
        <Show when={!props.single()}>
          <text fg={theme.text.base}>
            {"⇆"} <span style={{ fg: theme.text.muted }}>tab</span>
          </text>
        </Show>
        <Show when={!props.confirm() && !props.textual() && !props.external() && !props.editing()}>
          <text fg={theme.text.base}>
            {"↑↓"} <span style={{ fg: theme.text.muted }}>sélectionner</span>
          </text>
        </Show>
        <Show when={props.showScrollHint()}>
          <text fg={theme.text.base}>
            {"↑↓"} <span style={{ fg: theme.text.muted }}>défiler</span>
          </text>
        </Show>
        <text
          fg={theme.text.base}
          onMouseUp={() => {
            if (renderer.getSelection()?.getSelectedText()) return
            if (props.confirm()) props.onSubmit()
            if (props.external()) props.onAcknowledgeExternal()
          }}
        >
          enter <span style={{ fg: theme.text.muted }}>{props.actionLabel()}</span>
        </text>
        <Show when={props.external()}>
          <text fg={theme.text.base} onMouseUp={props.onCopyExternal}>
            c <span style={{ fg: theme.text.muted }}>copier</span>
          </text>
        </Show>
        <text fg={theme.text.base} onMouseUp={props.onCancel}>
          esc <span style={{ fg: theme.text.muted }}>{props.editing() && !props.textual() ? "fermer" : "ignorer"}</span>
        </text>
      </box>
      <Show when={props.error()}>
        <text fg={theme.text.feedback.error.base}>{props.error()}</text>
      </Show>
    </box>
  )
}

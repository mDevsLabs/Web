import { RGBA, TextAttributes, TextareaRenderable } from "@opentui/core"
import { Keymap } from "../context/keymap"
import { useTheme } from "../context/theme"
import { DialogButtons, DialogFooter, DialogHeader, DialogLayout, useDialog, type DialogSize } from "./dialog"
import { Show, createEffect, createSignal, onMount, type JSX } from "solid-js"
import { Spinner } from "../component/spinner"
import { useCursorStyle, useNewDesigns } from "../config"
import { useRenderer } from "@opentui/solid"

export type DialogPromptAction = {
  title: string
  /** Keymap command id, bound while the prompt input is focused and shown in the footer. */
  command: string
  /** Keymap command title, e.g. for help listings. Defaults to `title`. */
  commandTitle?: string
  onTrigger: (prompt: { setValue: (value: string) => void }) => void
}

export type DialogPromptSecondaryButton = {
  label: string
  /** Optional keybinding (e.g. "ctrl+o") active while the prompt is open. */
  bind?: string
  onTrigger: () => void
}

export type DialogPromptProps = {
  title: string
  size?: DialogSize
  /** Muted line below the title, under the "new-designs" experiment. */
  subtitle?: string
  description?: () => JSX.Element
  placeholder?: string
  value?: string
  /** Masque la saisie (ex. mot de passe) tout en conservant la valeur réelle pour la soumission. */
  secret?: boolean
  error?: string
  validate?: (value: string) => string | undefined
  busy?: boolean
  busyText?: string
  actions?: DialogPromptAction[]
  secondaryButton?: DialogPromptSecondaryButton
  onConfirm?: (value: string) => void
  onCancel?: () => void
}

export function DialogPrompt(props: DialogPromptProps) {
  const dialog = useDialog()
  const renderer = useRenderer()
  const theme = useTheme().surface("dialog")
  const cursorStyle = useCursorStyle()
  const newDesigns = useNewDesigns()
  const [textareaTarget, setTextareaTarget] = createSignal<TextareaRenderable>()
  const [textValue, setTextValue] = createSignal(props.value ?? "")
  const [validationError, setValidationError] = createSignal<string | undefined>(props.error)
  const [revealed, setRevealed] = createSignal(false)
  const isMasked = () => Boolean(props.secret) && !revealed()
  let textarea: TextareaRenderable

  createEffect(() => {
    setValidationError(props.error)
  })

  function confirm() {
    if (props.busy) return
    const current = textarea.plainText
    if (props.validate) {
      const err = props.validate(current)
      if (err) {
        setValidationError(err)
        return
      }
    }
    setValidationError(undefined)
    props.onConfirm?.(current)
  }

  const handle = {
    setValue(value: string) {
      textarea.setText(value)
      textarea.gotoLineEnd()
    },
  }

  const extraActions = () =>
    (props.actions ?? []).map((action) => ({
      title: action.title,
      command: action.command,
      disabled: props.busy,
      onTrigger: () => action.onTrigger(handle),
    }))

  Keymap.createLayer(() => ({
    mode: "modal",
    target: textareaTarget,
    enabled: textareaTarget() !== undefined && !props.busy,
    // Dialog form semantics must win over the global managed textarea input layer.
    priority: 1,
    commands: [
      {
        id: "dialog.prompt.submit",
        title: "Valider le formulaire",
        group: "Dialogue",
        run: () => {
          confirm()
        },
      },
      ...(props.secret
        ? [
            {
              bind: "ctrl+r",
              title: revealed() ? "Masquer la saisie" : "Afficher la saisie",
              group: "Dialogue",
              run: () => {
                setRevealed((prev) => !prev)
              },
            },
          ]
        : []),
      ...(props.secondaryButton?.bind
        ? [
            {
              bind: props.secondaryButton.bind,
              title: props.secondaryButton.label,
              group: "Dialogue",
              run: () => {
                if (!props.busy) props.secondaryButton?.onTrigger()
              },
            },
          ]
        : []),
      ...(props.actions ?? []).map((action) => ({
        id: action.command,
        title: action.commandTitle ?? action.title,
        group: "Dialogue",
        run: () => action.onTrigger(handle),
      })),
    ],
  }))

  Keymap.createLayer(() => ({
    mode: "modal",
    enabled: props.onCancel !== undefined,
    priority: 1,
    commands: [
      {
        bind: "escape",
        title: "Retour",
        group: "Dialogue",
        run: () => {
          if (renderer.getSelection()) {
            renderer.clearSelection()
            return
          }
          if (!props.busy) props.onCancel?.()
        },
      },
    ],
  }))

  onMount(() => {
    dialog.setSize(props.size ?? "medium")
    setTimeout(() => {
      if (!textarea || textarea.isDestroyed) return
      if (props.busy) return
      textarea.focus()
    }, 1)
    textarea.gotoLineEnd()
  })

  createEffect(() => {
    if (!textarea || textarea.isDestroyed) return
    const traits = props.busy
      ? {
          suspend: true,
          status: "BUSY",
        }
      : {}
    textarea.traits = traits
    if (props.busy) {
      textarea.blur()
      return
    }
    textarea.focus()
  })

  return (
    <DialogLayout
      header={
        <DialogHeader
          title={props.title}
          description={props.subtitle}
          onClose={() => {
            if (!props.busy) (props.onCancel ?? dialog.clear)()
          }}
        />
      }
      buttons={
        newDesigns() ? (
          <DialogButtons
            buttons={
              props.secondaryButton
                ? [
                    {
                      label: props.secondaryButton.label,
                      run: () => {
                        if (!props.busy) props.secondaryButton?.onTrigger()
                      },
                    },
                    { label: "Valider", run: confirm },
                  ]
                : [{ label: "Valider", run: confirm }]
            }
            active={props.secondaryButton ? 1 : 0}
            hints={[
              ...(props.secondaryButton?.bind
                ? [
                    {
                      title: props.secondaryButton.label,
                      key: props.secondaryButton.bind,
                      disabled: props.busy,
                      onTrigger: () => {
                        if (!props.busy) props.secondaryButton?.onTrigger()
                      },
                    },
                  ]
                : []),
              ...extraActions(),
            ]}
          />
        ) : undefined
      }
      legacyFooter={
        <Show when={!props.busy} fallback={<text fg={theme.text.muted}>traitement…</text>}>
          <DialogFooter
            actions={{
              secondary: [
                { title: "valider", command: "dialog.prompt.submit", onTrigger: confirm },
                ...(props.secondaryButton
                  ? [
                      {
                        title: props.secondaryButton.label,
                        key: props.secondaryButton.bind,
                        disabled: props.busy,
                        onTrigger: () => {
                          if (!props.busy) props.secondaryButton?.onTrigger()
                        },
                      },
                    ]
                  : []),
                ...extraActions(),
              ],
            }}
          />
        </Show>
      }
    >
      <box gap={1}>
        <Show when={!newDesigns() && props.subtitle}>
          {(sub) => (
            <text fg={theme.text.muted} wrapMode="word">
              {sub()}
            </text>
          )}
        </Show>
        {props.description?.()}
        <box position="relative" height={1} overflow="hidden">
          <textarea
            height={1}
            wrapMode="none"
            selectable={!isMasked()}
            ref={(val: TextareaRenderable) => {
              textarea = val
              setTextareaTarget(val)
              setTextValue(val.plainText ?? "")
            }}
            initialValue={props.value}
            placeholder={props.placeholder ?? "Enter text"}
            placeholderColor={theme.text.muted}
            attributes={isMasked() ? TextAttributes.HIDDEN : undefined}
            textColor={
              isMasked()
                ? RGBA.fromInts(0, 0, 0, 0)
                : props.busy
                  ? theme.text.formfield.disabled
                  : theme.text.formfield.base
            }
            focusedTextColor={
              isMasked()
                ? RGBA.fromInts(0, 0, 0, 0)
                : props.busy
                  ? theme.text.formfield.disabled
                  : theme.text.formfield.base
            }
            cursorColor={props.busy ? theme.background.formfield.disabled : theme.text.base}
            cursorStyle={cursorStyle()}
            onContentChange={() => {
              const next = textarea?.plainText ?? ""
              setTextValue(next)
              if (validationError()) setValidationError(undefined)
            }}
          />
          <Show when={isMasked() && textValue().length > 0}>
            <text
              position="absolute"
              top={0}
              left={0}
              height={1}
              wrapMode="none"
              fg={props.busy ? theme.text.formfield.disabled : theme.text.formfield.base}
            >
              {"•".repeat(Array.from(textValue()).length)}
            </text>
          </Show>
        </box>
        <Show when={props.secret}>
          <box flexDirection="row" justifyContent="space-between" gap={1}>
            <text fg={theme.text.muted}>{revealed() ? "Saisie visible" : "Saisie masquée"}</text>
            <box
              onMouseUp={() => {
                if (!props.busy) setRevealed((prev) => !prev)
              }}
            >
              <text fg={theme.text.action.primary.base}>
                {revealed() ? "[Masquer · Ctrl+R]" : "[Afficher · Ctrl+R]"}
              </text>
            </box>
          </box>
        </Show>
        <Show when={validationError()}>
          {(err) => (
            <text fg={theme.text.feedback.error.base} wrapMode="word">
              [!] {err()}
            </text>
          )}
        </Show>
        <Show when={props.busy}>
          <Spinner color={theme.text.muted}>{props.busyText ?? "En cours…"}</Spinner>
        </Show>
      </box>
    </DialogLayout>
  )
}
